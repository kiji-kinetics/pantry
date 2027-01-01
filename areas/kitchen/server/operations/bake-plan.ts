import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  bakePlanAcceptSchema,
  bakePlanDismissSchema,
  bakePlanWithdrawSchema,
  replacedDayLevelsSchema,
  type BakePlanAcceptInput,
  type BakePlanDismissInput,
  type BakePlanWithdrawInput,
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
import { localDate } from "@kiji-kinetics/contract-schema/time-zone";
import { heardAmountOf } from "@kiji-kinetics/control-api/speech/slots";
import { NOT_HEARD, oneNamed } from "@kiji-kinetics/operations/spoken";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import {
  acceptBakePlanStep,
  dismissBakePlanSuggestion,
  planStepWithdrawal,
  withdrawBakePlanSteps,
  type BakePlanWriteError,
} from "../bakes/plan-commands";
import { listBakeStockLevels, readBakeStockLevel } from "../bakes/records";
import { RECORD_ID } from "./stock-parts";
import {
  bakeWords as words,
  dayLevelFacts,
  piecesText,
  productFact,
  weekdayLevelFact,
  weekdayWords,
} from "./texts";

const DATE = "^\\d{4}-\\d{2}-\\d{2}$";

const PLAN_AUTHORITY = {
  capability: CAPABILITY_KEYS.bakePropose,
  role: "admin",
  readRole: "viewer",
  sharedScreen: "may_decide",
} as const;

type PlanRefusal = BakePlanWriteError["code"];

const READ_PLAN = "Call bake_plan_read, and use the suggestion that it shows.";

const PLAN_REFUSALS = {
  bake_plan_invalid: {
    status: 422,
    words: words(
      "The first date must be today or later and on that weekday, and a level holds at least one tray.",
    ),
    agent: `${READ_PLAN} The product needs its one level first.`,
  },
  bake_level_missing: {
    status: 404,
    words: words("This product has no level."),
    agent: "Use an inventoryItemId from the rows of bake_plan_read.",
  },
  bake_plan_stale: {
    status: 409,
    words: words(
      "The level of that day changed after you read it. Read it again.",
    ),
    agent: READ_PLAN,
  },
} as const;

async function productName(
  { scope, now }: OperationCardContext<Env>,
  inventoryItemId: string,
): Promise<string | null> {
  const level = await readBakeStockLevel(
    scope.database,
    scope.organisationId,
    inventoryItemId,
    now,
  );
  return level?.productName ?? null;
}

async function acceptCard(
  context: OperationCardContext<Env>,
  input: BakePlanAcceptInput,
): Promise<OperationCard<PlanRefusal>> {
  const [name, lowerName] = await Promise.all([
    productName(context, input.inventoryItemId),
    input.lower === null
      ? null
      : productName(context, input.lower.inventoryItemId),
  ]);
  if (name === null || (input.lower !== null && lowerName === null))
    return refused("bake_level_missing");
  return {
    kind: "card",
    facts: [
      productFact(name),
      ...dayLevelFacts(input, input.fromPieces, input.toPieces),
      ...(input.lower === null || lowerName === null
        ? []
        : [
            {
              label: {
                en: "Gives oven time on that day",
                ja: "その日にオーブンの時間を譲る商品",
              },
              before: null,
              after: lowerName,
              written: true as const,
            },
            {
              label: {
                en: "Level of the product that gives oven time",
                ja: "オーブンの時間を譲る商品の目安",
              },
              before: piecesText(input.lower.fromPieces),
              after: piecesText(input.lower.toPieces),
            },
          ]),
    ],
  };
}

const acceptOutcome = Type.Object(
  {
    steps: Type.Integer({ minimum: 1, maximum: 2 }),
    firstDate: Type.String({ pattern: DATE }),
    toPieces: Type.Integer({ minimum: 1 }),
    replacedDays: Type.Union([replacedDayLevelsSchema, Type.Null()]),
  },
  { additionalProperties: false },
);

export const bakePlanAccept = defineOperation({
  id: "bake_plan.accept",
  title: { en: "Accept a suggested level", ja: "目安の提案を受け入れる" },
  description:
    "Accept one suggested level of the bake plan, as an admin or the owner does on the Bakes page: the level of that weekday changes from firstDate, and the plan keeps the step for its paid-off line. " +
    "Take each value from the suggestion of one row of bake_plan_read: inventoryItemId, weekday (0 is Sunday), fromPieces, toPieces, firstDate, the timeZone of the plan and reasonText. " +
    "When the suggestion names a second product that gives its oven time on that day, give it as lower { inventoryItemId, fromPieces, toPieces }; else lower is null. It bakes nothing and moves no stock. To set a level with no suggestion, use bake_level_set.",
  input: bakePlanAcceptSchema,
  outcome: acceptOutcome,
  refusals: PLAN_REFUSALS,
  subject: ({ inventoryItemId }) => ({
    type: "bake_level",
    id: inventoryItemId,
  }),
  authority: PLAN_AUTHORITY,
  content: {
    scope: "kitchen:bakes",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 2,
  repeat: "key",
  undo: {
    kind: "operation",
    id: "bake_plan_step.withdraw",
    input: ({ inventoryItemId }, { replacedDays }) =>
      replacedDays
        ? ({
            inventoryItemId,
            steps: replacedDays,
          } satisfies BakePlanWithdrawInput)
        : null,
  },
  readBack: "bake_plan_read",
  card: acceptCard,
  say: {
    en: ({ toPieces, firstDate }) =>
      `The level of that weekday is ${String(toPieces)} pieces from ${firstDate}.`,
    ja: ({ toPieces, firstDate }) =>
      `その曜日の目安を、${firstDate}から${String(toPieces)}個にしました。`,
  },
  run: async (
    { scope, actor, key, now }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof acceptOutcome>, PlanRefusal>> => {
    const accepted = await acceptBakePlanStep({
      scope,
      request: input,
      stepId: `step_${(await sha256Hex(key)).slice(0, 32)}`,
      acceptedBy: actor.member.userId,
      now,
    });
    return accepted.ok
      ? {
          kind: "done",
          outcome: {
            steps: accepted.value.steps,
            firstDate: input.firstDate,
            toPieces: input.toPieces,
            replacedDays: accepted.value.replaced,
          },
        }
      : refused(accepted.error.code);
  },
});

const withdrawOutcome = Type.Object(
  {
    firstDate: Type.String({ pattern: DATE }),
    levelPieces: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);

export const bakePlanStepWithdraw = defineOperation({
  id: "bake_plan_step.withdraw",
  title: { en: "Put a weekday level back", ja: "曜日の目安を元に戻す" },
  description:
    "Take back one change of a weekday level, as a person does with Undo: the level of that weekday is as it was before, and the step leaves the bake plan and its paid-off line. " +
    "It is the undo of bake_plan_accept, and of bake_level_set with day. Take inventoryItemId and steps from the undo of that answer, and change no value. " +
    "It is refused when somebody changed the level of that weekday after the step. It bakes nothing and moves no stock.",
  input: bakePlanWithdrawSchema,
  outcome: withdrawOutcome,
  refusals: PLAN_REFUSALS,
  subject: ({ inventoryItemId }) => ({
    type: "bake_level",
    id: inventoryItemId,
  }),
  authority: PLAN_AUTHORITY,
  content: {
    scope: "kitchen:bakes",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "bake_plan_read",
  card: async (
    { scope, now }: OperationCardContext<Env>,
    input: BakePlanWithdrawInput,
  ): Promise<OperationCard<PlanRefusal>> => {
    const planned = await planStepWithdrawal(scope, input, now);
    return planned.ok
      ? {
          kind: "card",
          facts: planned.value.flatMap(({ step, backPieces }) => [
            productFact(step.productName),
            weekdayLevelFact(step, step.toValue, backPieces),
          ]),
        }
      : refused(planned.error.code);
  },
  say: {
    en: ({ levelPieces }) =>
      `The level of that weekday is ${String(levelPieces)} pieces again.`,
    ja: ({ levelPieces }) =>
      `その曜日の目安を${String(levelPieces)}個に戻しました。`,
  },
  run: async (
    { scope, actor, now }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof withdrawOutcome>, PlanRefusal>> => {
    const withdrawn = await withdrawBakePlanSteps(
      scope,
      input,
      actor.member.userId,
      now,
    );
    if (!withdrawn.ok) return refused(withdrawn.error.code);
    const [{ step, backPieces }] = withdrawn.value;
    return {
      kind: "done",
      outcome: { firstDate: step.firstDate, levelPieces: backPieces },
    };
  },
});

const dismissOutcome = Type.Object(
  { until: Type.String({ pattern: DATE }) },
  { additionalProperties: false },
);

function awayUntil(now: number, timeZone: string): string {
  const until = new Date(`${localDate(now, timeZone)}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + 28);
  return until.toISOString().slice(0, 10);
}

export const bakePlanDismiss = defineOperation({
  id: "bake_plan.dismiss",
  title: { en: "Keep the level of today", ja: "今の目安を維持" },
  description:
    "Keep the level that a product has, and put the suggestion of the bake plan for that weekday away, as an admin or the owner does with Keep on the Bakes page. The suggestion comes back after 4 more weeks of sales. " +
    "Give inventoryItemId and weekday (0 is Sunday) from the row of bake_plan_read, and the timeZone of the plan. No level changes.",
  input: bakePlanDismissSchema,
  outcome: dismissOutcome,
  refusals: { bake_level_missing: PLAN_REFUSALS.bake_level_missing },
  subject: ({ inventoryItemId }) => ({
    type: "bake_level",
    id: inventoryItemId,
  }),
  authority: PLAN_AUTHORITY,
  content: {
    scope: "kitchen:bakes",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "bake_plan_read",
  card: async (
    context: OperationCardContext<Env>,
    input: BakePlanDismissInput,
  ): Promise<OperationCard<"bake_level_missing">> => {
    const name = await productName(context, input.inventoryItemId);
    if (name === null) return refused("bake_level_missing");
    const weekday = weekdayWords(input.weekday);
    const until = awayUntil(context.now, input.timeZone);
    return {
      kind: "card",
      facts: [
        productFact(name),
        {
          label: {
            en: `Suggestion for ${weekday.en}`,
            ja: `${weekday.ja}の提案`,
          },
          before: null,
          after: {
            en: `Stays away until ${until}`,
            ja: `${until}まで表示しません`,
          },
        },
      ],
    };
  },
  say: {
    en: ({ until }) =>
      `The level stays, and the suggestion is away until ${until}.`,
    ja: ({ until }) => `目安はそのままです。提案は${until}まで表示しません。`,
  },
  run: async (
    { scope, actor, now }: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Static<typeof dismissOutcome>, "bake_level_missing">
  > => {
    const dismissed = await dismissBakePlanSuggestion({
      scope,
      request: input,
      dismissedBy: actor.member.userId,
      now,
    });
    if (dismissed.ok)
      return { kind: "done", outcome: { until: dismissed.value.until } };
    if (dismissed.error.code === "bake_level_missing")
      return refused("bake_level_missing");
    throw new Error("A dismissal of a suggestion has another refusal");
  },
});

const handInput = Type.Object(
  {
    inventoryItemId: Type.String({ pattern: RECORD_ID }),
    plannedPieces: Type.Integer({ minimum: 1, maximum: 10_000 }),
    goodPieces: Type.Integer({ minimum: 0, maximum: 10_000 }),
  },
  { additionalProperties: false },
);

type HandInput = Static<typeof handInput>;

const handOutcome = Type.Object(
  {
    recordId: Type.String({ pattern: "^hand_[a-f0-9]{24}$" }),
    plannedPieces: Type.Integer({ minimum: 1 }),
    goodPieces: Type.Integer({ minimum: 0 }),
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type HandRefusal =
  | "bake_level_missing"
  | "bake_proposal_active"
  | "bake_stock_refused"
  | "bake_hand_record_recent"
  | "bake_hand_record_unsettled"
  | "bake_hand_record_taken";

const READ_BAKES = "Call bake_read, and tell the person what it shows.";

export const handBakeRecord = defineOperation({
  id: "hand_bake.record",
  title: { en: "Record a bake made by hand", ja: "手作業の焼成を記録" },
  words: {
    en: "I baked, we baked, baked by hand, out of the oven, made a batch",
    ja: "焼きました、焼き上がりました、手で焼いた、オーブンから出しました、仕込みました",
  },
  description:
    "Record one bake that a person made by hand, as staff do on the Bakes page: the counter stock rises by goodPieces, one time. Use an inventoryItemId from bake_read levels. " +
    "Give plannedPieces, the pieces that they put in the oven, and goodPieces, the pieces that reached the counter: the difference is waste. Do not guess a count: ask the person. " +
    "A product with an open or approved bake proposal has no hand bake until a person decides the proposal. A person corrects or undoes a bake on the Bakes page; you cannot.",
  input: handInput,
  outcome: handOutcome,
  refusals: {
    bake_level_missing: {
      status: 404,
      words: words(
        "This product has no stock level. An admin sets one on the Bakes page.",
      ),
      agent: "Use an inventoryItemId from bake_read levels.",
    },
    bake_proposal_active: {
      status: 409,
      words: {
        en: "This product has a bake proposal. Decide the proposal first.",
        ja: "この商品には焼成の提案があります。先に提案を決定してください。",
      },
      agent:
        "A person decides the proposal on the Bakes page or on its Slack card. Tell the person.",
    },
    bake_stock_refused: {
      status: 409,
      words: {
        en: "The counter stock did not take this bake, and nothing was recorded. The counter stock of the product must be counted first.",
        ja: "店頭の在庫がこの焼成を受け付けず、何も記録していません。先に商品の店頭在庫を数えてください。",
      },
      agent: READ_BAKES,
    },
    bake_hand_record_recent: {
      status: 409,
      words: {
        en: "A bake of this product was recorded less than a minute ago, so this one was not recorded. If this is another bake, record it in a minute.",
        ja: "この商品の焼成は1分以内に記録済みのため、今回は記録していません。別の焼成の場合は、1分後に記録してください。",
      },
      agent: `${READ_BAKES} handRecords shows the bake of a moment ago. Ask the person if this is a second bake.`,
    },
    bake_hand_record_unsettled: {
      status: 409,
      words: {
        en: "Pantry does not know yet if another bake of this product was saved. Finish that one first.",
        ja: "この商品の別の焼成が保存されたか、まだ分かりません。先にそちらを完了してください。",
      },
      agent:
        "A person finishes that bake on the Bakes page. Tell the person; do not call again.",
    },
    bake_hand_record_taken: {
      status: 409,
      words: words("Another bake has this record. Nothing changed."),
      agent: READ_BAKES,
    },
  },
  subject: ({ inventoryItemId }, outcome) => ({
    type: outcome === null ? "bake_level" : "hand_bake",
    id: outcome?.recordId ?? inventoryItemId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.bakePropose,
    role: "operator",
    readRole: "viewer",
  },
  content: {
    scope: "kitchen:bakes",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "bake_read",
  card: async (
    context: OperationCardContext<Env>,
    input: HandInput,
  ): Promise<OperationCard<HandRefusal>> => {
    const name = await productName(context, input.inventoryItemId);
    if (name === null) return refused("bake_level_missing");
    const count = (label: Words, pieces: number): OperationFact => ({
      label,
      before: null,
      after: piecesText(pieces),
    });
    return {
      kind: "card",
      facts: [
        productFact(name),
        count(
          { en: "Put in the oven", ja: "オーブンに入れた数" },
          input.plannedPieces,
        ),
        count(
          { en: "Reached the counter", ja: "店頭に出した数" },
          input.goodPieces,
        ),
        ...(input.goodPieces > input.plannedPieces
          ? []
          : [
              count(
                { en: "Waste", ja: "廃棄" },
                input.plannedPieces - input.goodPieces,
              ),
            ]),
      ],
    };
  },
  say: {
    en: ({ goodPieces, changed }) =>
      changed
        ? `The bake is recorded: ${String(goodPieces)} pieces reached the counter.`
        : "This bake was recorded already.",
    ja: ({ goodPieces, changed }) =>
      changed
        ? `焼成を記録しました。${String(goodPieces)}個を店頭に出しました。`
        : "この焼成はすでに記録済みです。",
  },
  spoken: {
    forms: {
      en: [
        "(we|i) [have ]baked {baked}",
        "baked {baked}",
        "{baked} (are|is|came) out of the oven",
      ],
      ja: [
        "{baked}[が|を](焼けました|焼けた|焼きました|焼き上がりました|焼き上がり)",
      ],
    },
    read: async ({ scope, now }, { baked = "" }) => {
      const heard = heardAmountOf(baked);
      const pieces = heard?.quantity.amount ?? 0;
      if (
        heard === null ||
        !Number.isInteger(pieces) ||
        pieces < 1 ||
        (heard.quantity.unit ?? "each") !== "each"
      )
        return NOT_HEARD;
      const levels = await listBakeStockLevels(
        scope.database,
        scope.organisationId,
        now,
      );
      return (
        oneNamed(
          levels,
          ({ productName: name }) => name,
          heard.name,
          ({ inventoryItemId }) => ({
            inventoryItemId,
            plannedPieces: pieces,
            goodPieces: pieces,
          }),
        ) ?? NOT_HEARD
      );
    },
  },
  run: async (
    { env, scope, actor, key }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof handOutcome>, HandRefusal>> => {
    const organisation =
      await requireActiveOrganisationActor<KitchenOrganisationActor>({
        env,
        organisationId: scope.organisationId,
        now: Date.now(),
      });
    const done = await organisation.runBakeCommand({
      organisationId: scope.organisationId,
      command: {
        kind: "hand_record",
        recordId: `hand_${(await sha256Hex(key)).slice(0, 24)}`,
        inventoryItemId: input.inventoryItemId,
        productName: null,
        plannedPieces: input.plannedPieces,
        goodPieces: input.goodPieces,
        person: { userId: actor.member.userId, role: actor.member.role },
      },
    });
    if (done.ok) {
      if (done.value.kind !== "hand_bake")
        throw new Error("A hand bake returned another outcome");
      const { record, changed } = done.value;
      return {
        kind: "done",
        outcome: {
          recordId: record.recordId,
          plannedPieces: record.plannedPieces,
          goodPieces: record.goodPieces,
          changed,
        },
      };
    }
    if (!("message" in done.error)) return { kind: "unavailable" };
    switch (done.error.code) {
      case "bake_level_missing":
      case "bake_proposal_active":
      case "bake_stock_refused":
      case "bake_hand_record_recent":
      case "bake_hand_record_unsettled":
      case "bake_hand_record_taken":
        return refused(done.error.code);
      default:
        throw new Error("The stock did not confirm the bake");
    }
  },
});
