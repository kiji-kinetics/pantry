import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import { commerceListEntryPatchCommand } from "@kiji-kinetics/area-commerce-contract/server/list-entry-commands";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  parseListEntryReadRequest,
  parseProductionRequestFields,
  productionRequestAttributes,
  type ProductionRequestFields,
} from "@kiji-kinetics/commerce-client";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  PRODUCTION_PLAN_ACCEPT_LIMIT,
  parseInventoryQuantityText,
} from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { isPlanQuantity } from "@kiji-kinetics/production-plan-crdt";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import { quantityText, textWithUnit } from "../quantity-text";
import { PRODUCTION_LIST, itemName, openDesk, type Desk } from "./requests";
import { RECORD_ID } from "./stock-parts";

/**
 * "Accept plan" of the shared production plan of a location (KIT-04), as an
 * operation (FND-12). Each line is a production request that waits, with the
 * quantity that the kitchen will make. The step gives a request that
 * quantity when the plan changed it, then accepts the request. One line can
 * fail while the others pass, so the outcome has a result for each line.
 */

/** A card of more lines than this gives the number of the others. */
const MAX_FACT_LINES = 8;
/** An unrelated write of the shop between the read and the command is tried again. */
const STEP_ATTEMPTS = 3;

const lineSchema = Type.Object(
  {
    requestId: Type.String({ pattern: RECORD_ID }),
    /** `not_reached`: Commerce gave no answer, and nothing was sent for it. */
    result: Type.Union([
      Type.Literal("accepted"),
      Type.Literal("refused"),
      Type.Literal("not_reached"),
    ]),
    reason: Type.Union([
      Type.Literal("request_missing"),
      Type.Literal("request_changed"),
      Type.Literal("quantity_invalid"),
      Type.Null(),
    ]),
    /** True: this step changed the quantity of the request. */
    revised: Type.Boolean(),
  },
  { additionalProperties: false },
);

const outcomeSchema = Type.Object(
  {
    accepted: Type.Integer({ minimum: 0 }),
    refused: Type.Integer({ minimum: 0 }),
    notReached: Type.Integer({ minimum: 0 }),
    lines: Type.Array(lineSchema, { maxItems: PRODUCTION_PLAN_ACCEPT_LIMIT }),
  },
  { additionalProperties: false },
);

type LineResult = Static<typeof lineSchema>;
type Accepted = Static<typeof outcomeSchema>;

const inputSchema = Type.Object(
  {
    locationId: Type.String({ pattern: RECORD_ID }),
    lines: Type.Array(
      Type.Object(
        {
          requestId: Type.String({ pattern: RECORD_ID }),
          quantity: Type.String({
            pattern: "^(0|[1-9][0-9]{0,8})(\\.[0-9]{1,6})?$",
          }),
          /**
           * The revision of the request that a page showed. Null: the caller
           * saw no revision, and the card shows the request of now.
           */
          requestRevision: orNull(Type.Integer({ minimum: 1 })),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: PRODUCTION_PLAN_ACCEPT_LIMIT },
    ),
  },
  { additionalProperties: false },
);

type AcceptInput = Static<typeof inputSchema>;
type PlanLine = AcceptInput["lines"][number];

const LABELS = {
  accepted: { en: "Accepted quantity", ja: "受付数量" },
  more: { en: "More requests", ja: "ほかの依頼" },
  gone: { en: "Requests that no longer wait", ja: "受付待ちでない依頼" },
} as const satisfies Readonly<Record<string, Words>>;

const REFUSALS = {
  plan_accept_invalid: {
    status: 422,
    words: {
      en: "That list of the production plan is not valid. A quantity is more than zero, and a request is in the list one time.",
      ja: "製造計画の内容が正しくありません。数量は0より大きく、同じ依頼は一度だけ指定します。",
    },
    agent:
      "Correct the list and send it again: nothing of it was accepted. production_plan_read gives the requests and their quantities.",
  },
  plan_nothing_waits: {
    status: 409,
    words: {
      en: "No request of that list waits for acceptance at this location. Nothing changed.",
      ja: "この場所で受付待ちの依頼がリストにありません。変更していません。",
    },
    agent:
      "Call production_plan_read and use the requests that it shows. Do not call the tool again with the same list.",
  },
} as const;

type Refusal = keyof typeof REFUSALS;

type Found = Readonly<{
  kind: "found";
  merchantRevision: number;
  listRevision: number;
  revision: number;
  itemId: string;
  fields: ProductionRequestFields | null;
}>;

type ReadEntry =
  Found | Readonly<{ kind: "missing" }> | Readonly<{ kind: "no_answer" }>;

async function readEntry(
  { plane }: Desk,
  requestId: string,
): Promise<ReadEntry> {
  const read = await plane.client.readListEntry(
    parseListEntryReadRequest({
      merchantId: plane.merchantId,
      listId: PRODUCTION_LIST,
      entryId: requestId,
    }),
  );
  if (!read.ok) return { kind: "no_answer" };
  if (read.value.kind === "missing") return { kind: "missing" };
  let fields: ProductionRequestFields | null;
  try {
    fields = parseProductionRequestFields(read.value.entry.attributeValues);
  } catch {
    fields = null;
  }
  return {
    kind: "found",
    merchantRevision: Number(read.value.merchantRevision),
    listRevision: Number(read.value.listRevision),
    revision: Number(read.value.entry.revision),
    itemId: String(read.value.entry.entityRef.entityId),
    fields,
  };
}

function sameQuantity(left: Quantity, right: Quantity): boolean {
  return (
    left.unit === right.unit &&
    BigInt(left.amount) * 10n ** BigInt(6 - left.scale) ===
      BigInt(right.amount) * 10n ** BigInt(6 - right.scale)
  );
}

/** The quantity of a line in the unit of its request. Null: not a quantity of it. */
function plannedQuantity(
  text: string,
  unit: Quantity["unit"],
): Quantity | null {
  if (unit === "each" && text.includes(".")) return null;
  try {
    const planned = parseInventoryQuantityText(text, unit);
    return BigInt(planned.amount) * 10n ** BigInt(6 - planned.scale) >
      BigInt(Number.MAX_SAFE_INTEGER)
      ? null
      : planned;
  } catch {
    return null;
  }
}

type Step = Readonly<{
  requestId: string;
  step: "revise" | "accept";
  fields: ProductionRequestFields;
  first: Found;
}>;

/**
 * One command for one request. Its id comes from the key of the call, so the
 * same call again gets the receipt of the first run. Null: another write
 * moved the request first. An engine that gives no answer possibly made the
 * change: the error tells the gate that the end is not known.
 */
async function send(
  context: OperationContext<Env>,
  desk: Desk,
  nonce: string,
  input: Step,
): Promise<number | null> {
  let read: ReadEntry = input.first;
  for (let attempt = 0; attempt < STEP_ATTEMPTS; attempt++) {
    if (
      read.kind !== "found" ||
      read.revision !== input.first.revision ||
      read.fields?.status !== "requested"
    )
      return null;
    const result = await desk.plane.client.command(
      commerceListEntryPatchCommand({
        organisationId: String(context.scope.organisationId),
        merchantId: desk.plane.merchantId,
        principalId: String(context.actor.member.personId),
        commandId: `production_plan:${nonce}:${input.requestId}:${input.step}`,
        merchantRevision: read.merchantRevision,
        listRevision: read.listRevision,
        listId: PRODUCTION_LIST,
        entryId: input.requestId,
        entryRevision: input.first.revision,
        attributeValues: productionRequestAttributes(input.fields),
      }),
    );
    if (!result.ok)
      throw new Error("Commerce did not confirm the production request");
    if (result.value.status === "accepted") {
      const { target } = result.value.receipt;
      return target.kind === "commerce_list_entry"
        ? Number(target.revision)
        : null;
    }
    if (result.value.error.code !== "revision_conflict") return null;
    read = await readEntry(desk, input.requestId);
  }
  return null;
}

/** Gives the request its planned quantity when that differs, then accepts it. */
async function acceptLine(
  context: OperationContext<Env>,
  desk: Desk,
  nonce: string,
  locationId: string,
  line: PlanLine,
): Promise<LineResult> {
  const end = (
    result: LineResult["result"],
    reason: LineResult["reason"],
    revised: boolean,
  ): LineResult => ({ requestId: line.requestId, result, reason, revised });
  const current = await readEntry(desk, line.requestId);
  if (current.kind === "no_answer") return end("not_reached", null, false);
  if (current.kind === "missing")
    return end("refused", "request_missing", false);
  const { fields } = current;
  if (fields === null || fields.locationId !== locationId)
    return end("refused", "request_changed", false);
  const planned = plannedQuantity(line.quantity, fields.quantity.unit);
  if (planned === null) return end("refused", "quantity_invalid", false);
  // A second run of the call finds the request as its first run left it.
  if (fields.status === "accepted" && sameQuantity(planned, fields.quantity))
    return end("accepted", null, false);
  if (fields.status !== "requested")
    return end("refused", "request_changed", false);
  const asPlanned = sameQuantity(planned, fields.quantity);
  // Another writer changed the request after the page read it. A request
  // that has the planned quantity already is what the person asked for.
  if (
    !asPlanned &&
    line.requestRevision !== null &&
    line.requestRevision !== current.revision
  )
    return end("refused", "request_changed", false);
  let first = current;
  let revised = false;
  if (!asPlanned) {
    const revision = await send(context, desk, nonce, {
      requestId: line.requestId,
      step: "revise",
      fields: { ...fields, quantity: planned },
      first,
    });
    if (revision === null) return end("refused", "request_changed", false);
    revised = true;
    const next = await readEntry(desk, line.requestId);
    if (next.kind !== "found" || next.revision !== revision)
      return end("refused", "request_changed", revised);
    first = next;
  }
  const accepted = await send(context, desk, nonce, {
    requestId: line.requestId,
    step: "accept",
    fields: { ...fields, quantity: planned, status: "accepted" },
    first,
  });
  return accepted === null
    ? end("refused", "request_changed", revised)
    : end("accepted", null, revised);
}

/**
 * Accepted lines and lines of requests that are gone leave the plan, so the
 * open pages stop showing them. A failure leaves them: the page shows only
 * the requests that wait.
 */
async function clearSettled(
  context: OperationContext<Env>,
  locationId: string,
  lines: readonly LineResult[],
): Promise<void> {
  const requestIds = lines
    .filter(
      ({ result, reason }) =>
        result === "accepted" || reason === "request_missing",
    )
    .map(({ requestId }) => requestId);
  if (requestIds.length === 0) return;
  try {
    const organisation =
      await requireActiveOrganisationActor<KitchenOrganisationActor>({
        env: context.env,
        organisationId: context.scope.organisationId,
        now: Date.now(),
      });
    const cleared = await organisation.clearProductionPlanLines({
      organisationId: context.scope.organisationId,
      locationId,
      requestIds,
      userId: context.actor.member.userId,
      through: context.actor.through,
    });
    if (cleared.ok) return;
  } catch {
    // Reported below.
  }
  traceWarn("inventory.production_plan_clear_deferred", {
    requestId: newRequestId(),
    organisation_id: context.scope.organisationId,
  });
}

function count(lines: readonly LineResult[], result: LineResult["result"]) {
  return lines.filter((line) => line.result === result).length;
}

export const productionPlanAccept = defineOperation({
  id: "production_plan.accept",
  title: { en: "Accept the production plan", ja: "製造計画を受け付ける" },
  description:
    "Accept production requests of one location with their planned quantities, as Accept plan does on the Production requests page. " +
    `Give locationId and lines, a list of 1 to ${String(PRODUCTION_PLAN_ACCEPT_LIMIT)}: each has a requestId and its quantity from production_plan_read, and requestRevision null. A request is in the list one time. A request that counts pieces takes a whole number. ` +
    "Each request gets its quantity and the status accepted: the kitchen then plans its day from it. No step takes an acceptance back. It bakes nothing and changes no stock. " +
    "The result has one line for each request: accepted, refused with a reason (request_missing, request_changed, quantity_invalid), or not_reached when Commerce gave no answer. Tell the person each request that is not accepted.",
  input: inputSchema,
  outcome: outcomeSchema,
  check: ({ lines }) =>
    lines.some(({ quantity }) => !isPlanQuantity(quantity)) ||
    new Set(lines.map(({ requestId }) => requestId)).size !== lines.length
      ? "plan_accept_invalid"
      : null,
  refusals: REFUSALS,
  subject: ({ locationId }) => ({ type: "production_plan", id: locationId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceStockRequestChange,
    // The page lets an operator accept the plan.
    role: "operator",
    readRole: "viewer",
  },
  // Ids and quantities: the input holds no text.
  content: {
    scope: "kitchen:production-plan",
    reaches: "organisation",
    readers: "asker",
  },
  // The kitchen plans its day from an accepted request, and no step takes it back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "production_requests_read",
  card: async (
    context: OperationCardContext<Env>,
    { locationId, lines },
  ): Promise<OperationCard<Refusal>> => {
    const desk = await openDesk(context);
    if (desk === null) throw new Error("Commerce gave no production request");
    const read = await Promise.all(
      lines.map(({ requestId }) => readEntry(desk, requestId)),
    );
    if (read.some(({ kind }) => kind === "no_answer"))
      throw new Error("Commerce gave no production request");
    const waiting = lines.flatMap((line, index) => {
      const entry = read[index];
      return entry?.kind === "found" &&
        entry.fields?.status === "requested" &&
        entry.fields.locationId === locationId
        ? [{ line, entry, fields: entry.fields }]
        : [];
    });
    if (waiting.length === 0) return refused("plan_nothing_waits");
    const facts: OperationFact[] = waiting
      .slice(0, MAX_FACT_LINES)
      .map(({ line, entry, fields }) => {
        // The name of the item is text of a person: it is in the value.
        const name = `${itemName(desk, entry.itemId)} (${fields.neededBy.slice(0, 10)})`;
        const { unit } = fields.quantity;
        return {
          label: LABELS.accepted,
          before: `${name} · ${textWithUnit(quantityText(fields.quantity), unit)}`,
          after: `${name} · ${textWithUnit(line.quantity, unit)}`,
          written: true,
        };
      });
    if (waiting.length > MAX_FACT_LINES)
      facts.push({
        label: LABELS.more,
        before: null,
        after: String(waiting.length - MAX_FACT_LINES),
      });
    if (waiting.length < lines.length)
      facts.push({
        label: LABELS.gone,
        before: null,
        after: String(lines.length - waiting.length),
      });
    return { kind: "card", facts };
  },
  say: {
    en: ({ accepted, refused: no, notReached }) =>
      [
        `${String(accepted)} production ${accepted === 1 ? "request is" : "requests are"} accepted.`,
        ...(no > 0 ? [`${String(no)} not accepted: look at the plan.`] : []),
        ...(notReached > 0
          ? [`${String(notReached)} not reached: try them again.`]
          : []),
      ].join(" "),
    ja: ({ accepted, refused: no, notReached }) =>
      [
        `製造依頼を${String(accepted)}件受け付けました。`,
        ...(no > 0
          ? [`${String(no)}件は受け付けていません。計画を確認してください。`]
          : []),
        ...(notReached > 0
          ? [
              `${String(notReached)}件は処理できませんでした。もう一度お試しください。`,
            ]
          : []),
      ].join(""),
  },
  run: async (
    context: OperationContext<Env>,
    { locationId, lines },
  ): Promise<OperationRun<Accepted, Refusal>> => {
    const desk = await openDesk(context);
    if (desk === null) return { kind: "unavailable" };
    const nonce = (await sha256Hex(context.key)).slice(0, 32);
    const results: LineResult[] = [];
    let reachable = true;
    for (const line of lines) {
      const result: LineResult = reachable
        ? await acceptLine(context, desk, nonce, locationId, line)
        : {
            requestId: line.requestId,
            result: "not_reached",
            reason: null,
            revised: false,
          };
      if (result.result === "not_reached") reachable = false;
      results.push(result);
    }
    const accepted = count(results, "accepted");
    const notReached = count(results, "not_reached");
    // Commerce gave no answer for the first request: nothing was sent.
    if (notReached === results.length) return { kind: "unavailable" };
    if (accepted > 0 || results.some(({ revised }) => revised))
      await queueCommerceFeed(context.env, {
        organisationId: context.scope.organisationId,
        integrationAccountId: desk.plane.integrationAccountId,
      });
    await clearSettled(context, locationId, results);
    return {
      kind: "done",
      outcome: {
        accepted,
        refused: count(results, "refused"),
        notReached,
        lines: results,
      },
    };
  },
});
