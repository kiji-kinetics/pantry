import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  parseProductionRequestFields,
  type ProductionRequestFields,
} from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { isPlanQuantity } from "@kiji-kinetics/production-plan-crdt";
import {
  draftChangeCall,
  draftChangeDone,
  draftChangeOutcome,
  type DraftChangeOutcome,
} from "@kiji-kinetics/operations/draft-change";
import { Type } from "typebox";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import type { ProductionPlanChange } from "../actors/production-plan";
import { quantityText, textWithUnit } from "../quantity-text";
import {
  PRODUCTION_LIST,
  entryOf,
  itemName,
  openDesk,
  type Desk,
} from "./requests";
import { RECORD_ID } from "./stock-parts";

/**
 * The shared production plan of a location (KIT-04), as operations (FND-12):
 * the draft quantities of a list of production requests, and the undo of one
 * such change. Both run in the room that people edit (FND-10), and each
 * change that writes has a record that its undo reads. The plan holds draft
 * quantities only: a person accepts it on the page.
 */

/** One call holds at most this many quantities. */
const PLAN_CHANGES_LIMIT = 20;
/** A card of more changes than this gives the number of the others. */
const MAX_FACT_CHANGES = 8;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceProductionPlanEdit,
  // The page lets an operator write a quantity into the plan.
  role: "operator",
  readRole: "viewer",
} as const;

// The quantities go into a plan that each member reads.
const CONTENT = {
  scope: "kitchen:production-plan",
  reaches: "organisation",
  readers: "every_member",
} as const;

const ACCESS_ENDED = {
  status: 409,
  words: {
    en: "You can no longer change the production plan.",
    ja: "製造計画を変更できなくなりました。",
  },
} as const;

const LABELS = {
  planned: { en: "Planned quantity", ja: "計画数量" },
  more: { en: "More changes", ja: "ほかの変更" },
  change: { en: "Change", ja: "変更" },
} as const satisfies Readonly<Record<string, Words>>;

type EditInput = Readonly<{
  locationId: string;
  edits: readonly Readonly<{ requestId: string; quantity: string }>[];
}>;

type Changed = DraftChangeOutcome;

const changedSchema = draftChangeOutcome(DRAFT_EDIT_ID_PATTERN);

const EDIT_REFUSALS = {
  plan_edit_invalid: {
    status: 422,
    words: {
      en: "That change of the production plan is not valid. A quantity is more than zero, and a request is in the list one time.",
      ja: "製造計画の変更内容が正しくありません。数量は0より大きく、同じ依頼は一度だけ指定します。",
    },
    agent:
      "index names the change, from 0. Correct it and send the whole list again: nothing of it was made.",
  },
  plan_request_not_waiting: {
    status: 409,
    words: {
      en: "That production request does not wait for acceptance at this location, so the plan has no line for it.",
      ja: "その製造依頼はこの場所で受付待ちではないため、計画に行がありません。",
    },
    agent:
      "index names the change, from 0. Call production_plan_read and use a requestId from it: nothing of the list was made.",
  },
  plan_quantity_whole: {
    status: 422,
    words: {
      en: "That production request counts whole pieces. Give a whole number.",
      ja: "その製造依頼は個数で数えます。整数で指定してください。",
    },
    agent:
      "index names the change, from 0. Give a whole number and send the whole list again: nothing of it was made.",
  },
  plan_full: {
    status: 422,
    words: {
      en: "The production plan is full: a location has at most 200 lines.",
      ja: "製造計画がいっぱいです。1つの場所の計画は200行までです。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  plan_access_ended: ACCESS_ENDED,
} as const;

type EditRefusal = keyof typeof EDIT_REFUSALS;
type UndoRefusal =
  "plan_edit_missing" | "plan_undo_blocked" | "plan_access_ended";

/** One change of the list, with the request of now. */
type PlannedLine = Readonly<{
  requestId: string;
  quantity: string;
  item: string;
  unit: ProductionRequestFields["quantity"]["unit"];
  /** The quantity that the request asks for: the plan has it with no line. */
  requested: string;
  /** The moment when the kitchen needs it. */
  neededBy: string;
}>;

/** The name of a line on a card: its item, and its day when two lines share the item. */
function lineName(line: PlannedLine, withDay: boolean): string {
  return withDay ? `${line.item} (${line.neededBy.slice(0, 10)})` : line.item;
}

/**
 * The requests of the list as the shop has them now. Null: Commerce gave no
 * answer. A request that left "requested" has no line in the plan.
 */
async function planLines(
  desk: Desk,
  input: EditInput,
): Promise<readonly PlannedLine[] | OperationRefused<EditRefusal> | null> {
  const seen = new Set<string>();
  for (const [index, edit] of input.edits.entries()) {
    if (!isPlanQuantity(edit.quantity) || seen.has(edit.requestId))
      return refused("plan_edit_invalid", { index });
    seen.add(edit.requestId);
  }
  const entries = await Promise.all(
    input.edits.map(({ requestId }) =>
      entryOf(desk, PRODUCTION_LIST, requestId),
    ),
  );
  const lines: PlannedLine[] = [];
  for (const [index, edit] of input.edits.entries()) {
    const read = entries[index];
    if (read === null || read === undefined) return null;
    if (read === "missing")
      return refused("plan_request_not_waiting", { index });
    let fields: ProductionRequestFields;
    try {
      fields = parseProductionRequestFields(read.entry.attributeValues);
    } catch {
      return refused("plan_request_not_waiting", { index });
    }
    if (fields.status !== "requested" || fields.locationId !== input.locationId)
      return refused("plan_request_not_waiting", {
        index,
        status: fields.status,
      });
    if (fields.quantity.unit === "each" && edit.quantity.includes("."))
      return refused("plan_quantity_whole", { index });
    lines.push({
      requestId: edit.requestId,
      quantity: edit.quantity,
      item: itemName(desk, String(read.entry.entityRef.entityId)),
      unit: fields.quantity.unit,
      requested: quantityText(fields.quantity),
      neededBy: fields.neededBy,
    });
  }
  return lines;
}

async function planActor({ env, scope }: OperationCardContext<Env>) {
  return requireActiveOrganisationActor<KitchenOrganisationActor>({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

async function changePlan(
  context: OperationContext<Env>,
  locationId: string,
  change: ProductionPlanChange["change"],
) {
  const organisation = await planActor(context);
  return organisation.changeProductionPlan({
    ...(await draftChangeCall(context, resolveCollaborationAgent)),
    locationId,
    change,
  });
}

/** A failure of the room that is no refusal of the change itself. */
function notChanged(
  code: string,
): OperationRefused<"plan_access_ended"> | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "access_revoked":
      return refused("plan_access_ended");
    // The change is in the plan, and the room gave no answer for it.
    case "stored_access_ended":
      throw new Error("The production plan did not confirm the change");
    // The room refused before a write.
    default:
      return { kind: "unavailable" };
  }
}

export const productionPlanEdit = defineOperation({
  id: "production_plan.edit",
  title: { en: "Change the production plan", ja: "製造計画を変更" },
  description:
    "Set planned quantities in one location's shared production plan, in the room that people edit. Open pages of the plan show the changes at once. " +
    `Give locationId and edits, a list of 1 to ${String(PLAN_CHANGES_LIMIT)} changes: each has a requestId from production_plan_read and its quantity. Give all changes of one request of the person in one call: either each quantity is set, or none. ` +
    "A quantity is a positive decimal in the unit of its request; a request that counts pieces takes a whole number. A request is in the list one time. " +
    "This changes the shared draft only: it accepts no request, bakes nothing and changes no stock. The requests still wait for the kitchen after it. To accept them with the planned quantities, call production_plan_accept: the person answers its card. " +
    "The result names the edit. To take the whole call back, call production_plan_edit_undo with it: each later change of a person stays. changed false: the plan had these quantities already, and nothing was written.",
  input: Type.Object(
    {
      locationId: Type.String({ pattern: RECORD_ID }),
      edits: Type.Array(
        Type.Object(
          {
            requestId: Type.String({ pattern: RECORD_ID }),
            quantity: Type.String({
              pattern: "^(0|[1-9][0-9]{0,8})(\\.[0-9]{1,6})?$",
            }),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: PLAN_CHANGES_LIMIT },
      ),
    },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: EDIT_REFUSALS,
  subject: ({ locationId }) => ({ type: "production_plan", id: locationId }),
  authority: AUTHORITY,
  content: CONTENT,
  // A draft: a person accepts the plan, and the undo gives each line back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "production_plan.edit_undo",
    input: ({ locationId }, { edit }) => ({ locationId, edit }),
  },
  readBack: "production_plan_read",
  next: "The plan is a draft, and its requests still wait for the kitchen. When the person wants the production prepared, call production_plan_accept with these requests and quantities: the person answers its card. If the person only wanted to see a plan, say that the requests are not accepted yet.",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<EditRefusal>> => {
    const desk = await openDesk(context);
    const lines = desk === null ? null : await planLines(desk, input);
    if (lines === null) throw new Error("Commerce gave no production request");
    if ("kind" in lines) return lines;
    const organisation = await planActor(context);
    const plan = await organisation.readProductionPlan({
      organisationId: context.scope.organisationId,
      locationId: input.locationId,
    });
    if (!plan.ok) throw new Error("The production plan could not be read");
    const planned = new Map(
      plan.value.lines.map((line) => [line.requestId, line.quantity]),
    );
    const shown = lines.slice(0, MAX_FACT_CHANGES);
    // Two requests of one item: the day that each is needed tells them apart.
    const items = lines.map(({ item }) => item);
    return {
      kind: "card",
      facts: [
        ...shown.map((line): OperationFact => {
          // The name of the item is text of a person: it is in the value.
          const name = lineName(
            line,
            items.indexOf(line.item) !== items.lastIndexOf(line.item),
          );
          const before = planned.get(line.requestId) ?? line.requested;
          return {
            label: LABELS.planned,
            before: `${name} · ${textWithUnit(before, line.unit)}`,
            after: `${name} · ${textWithUnit(line.quantity, line.unit)}`,
            written: true,
          };
        }),
        ...(lines.length > shown.length
          ? [
              {
                label: LABELS.more,
                before: null,
                after: String(lines.length - shown.length),
              },
            ]
          : []),
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The production plan has the new quantities."
        : "The production plan had these quantities already.",
    ja: ({ changed }) =>
      changed
        ? "製造計画の数量を変更しました。"
        : "製造計画はすでにこの数量です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Changed, EditRefusal>> => {
    const desk = await openDesk(context);
    if (desk === null) return { kind: "unavailable" };
    const lines = await planLines(desk, input);
    if (lines === null) return { kind: "unavailable" };
    if ("kind" in lines) return lines;
    const changed = await changePlan(context, input.locationId, {
      kind: "edit",
      lines: lines.map(({ requestId, quantity }) => ({ requestId, quantity })),
    });
    if (changed.ok) return draftChangeDone(changed.value);
    switch (changed.error.code) {
      case "quantity_invalid":
      case "invalid_document_shape":
        return refused("plan_edit_invalid");
      case "collection_limit":
      case "state_too_large":
      case "update_too_large":
        return refused("plan_full");
      default:
        return notChanged(changed.error.code);
    }
  },
});

export const productionPlanEditUndo = defineOperation({
  id: "production_plan.edit_undo",
  title: {
    en: "Take back a change of the production plan",
    ja: "製造計画の変更を元に戻す",
  },
  description:
    "Take back one change that production_plan_edit or production_plan_edit_undo made in a location's shared production plan. Give locationId and edit, the id from the result of that call. " +
    "Each line gets the quantity that it had before the change. Each later change of a person stays: where a person changed the same line after the change, or accepted its request, the line stays as it is. " +
    "The result names a new edit: production_plan_edit_undo with that id makes the first change again. A change stays for 7 days, and a plan keeps its 20 newest changes. Only when the person asks.",
  input: Type.Object(
    {
      locationId: Type.String({ pattern: RECORD_ID }),
      edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: {
    plan_edit_missing: {
      status: 404,
      words: {
        en: "The production plan has no such change to take back. A change stays for 7 days, and a plan keeps its 20 newest changes.",
        ja: "元に戻せる変更が製造計画にありません。変更は7日間、最新の20件まで残ります。",
      },
      agent:
        "Call production_plan_read and set the quantities that the person wants with production_plan_edit.",
    },
    plan_undo_blocked: {
      status: 409,
      words: {
        en: "People changed the production plan after this change, so it cannot be taken back as it was.",
        ja: "この変更のあとに製造計画が変更されたため、そのまま元に戻すことができません。",
      },
      agent:
        "Call production_plan_read and set the quantities that the person wants with production_plan_edit.",
    },
    plan_access_ended: ACCESS_ENDED,
  },
  subject: ({ locationId }) => ({ type: "production_plan", id: locationId }),
  authority: AUTHORITY,
  // Two ids. The undo writes only what the plan held before.
  content: { ...CONTENT, readers: "asker" },
  level: 1,
  repeat: "value",
  // The undo of an undo makes the first change again.
  undo: {
    kind: "operation",
    id: "production_plan.edit_undo",
    input: ({ locationId }, { edit }) => ({ locationId, edit }),
  },
  readBack: "production_plan_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: LABELS.change,
          before: null,
          after: {
            en: "Take back one change of the production plan",
            ja: "製造計画の変更を1件元に戻す",
          },
        },
      ],
    }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The change of the production plan is taken back."
        : "Nothing of that change was left to take back.",
    ja: ({ changed }) =>
      changed
        ? "製造計画の変更を元に戻しました。"
        : "元に戻す内容は残っていませんでした。",
  },
  run: async (
    context: OperationContext<Env>,
    { locationId, edit },
  ): Promise<OperationRun<Changed, UndoRefusal>> => {
    const changed = await changePlan(context, locationId, {
      kind: "undo",
      editId: edit,
    });
    if (changed.ok) return draftChangeDone(changed.value);
    switch (changed.error.code) {
      case "edit_missing":
        return refused("plan_edit_missing");
      // The plan of today with the change taken back breaks a rule.
      case "invalid_document_shape":
      case "collection_limit":
      case "state_too_large":
      case "update_too_large":
      case "invalid_update":
        return refused("plan_undo_blocked");
      default:
        return notChanged(changed.error.code);
    }
  },
});
