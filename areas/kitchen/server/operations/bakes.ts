import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  bakeLevelChangeSchema,
  KITCHEN_LOCATION_PATTERN,
  replacedBakeLevelSchema,
  replacedDayLevelsSchema,
  type BakeLevelChange,
  type BakePlanWithdrawInput,
  type ReplacedBakeLevel,
} from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import { saveBakeLevel } from "../bakes/deadline-card";
import {
  planBakeLevel,
  type BakeLevelPlan,
  type BakeLevelRefusal,
} from "../bakes/levels";
import { isRobotLevel, type BakeStockLevel } from "../bakes/records";
import {
  bakeWords as words,
  dayLevelFacts,
  piecesText,
  productFact,
} from "./texts";

type LevelRefusal = BakeLevelRefusal["code"] | "bake_level_invalid";

const levelOutcome = Type.Object(
  {
    baseLevelPieces: Type.Integer({ minimum: 1 }),
    levelPiecesToday: Type.Integer({ minimum: 1 }),
    revision: Type.Integer({ minimum: 1 }),
    changed: Type.Boolean(),
    replaced: Type.Union([replacedBakeLevelSchema, Type.Null()]),
    replacedDays: Type.Union([replacedDayLevelsSchema, Type.Null()]),
  },
  { additionalProperties: false },
);

export const bakeLevelSet = defineOperation({
  id: "bake_level.set",
  title: { en: "Set a counter stock level", ja: "店頭の目安を設定" },
  description:
    "Set the counter stock level of one fresh product, as an admin or the owner does on the Bakes page. " +
    "To change a level that exists, give inventoryItemId and levelPieces, and null for each other part: a part that is null keeps its value. Take inventoryItemId from the rows of bake_plan_read, or from inventory_read. " +
    "A new level also needs productName (the name of the stock item), piecesPerGroup (the pieces on one tray or in one mould group) and baker: { kind: 'hand' } for a product that a person bakes, or { kind: 'robots', workflowId, kitchenLocation } with an applied workflow and a kitchen location from bake_read. " +
    "decideBy { minute } is when the level of a sale day must be decided, in minutes from 00:00 of that day, negative on the day before (-480 is 16:00 the day before); { minute: null } removes it. limit { pieces } is the most pieces that the shop can make in one day; { pieces: null } removes it. " +
    "With day, levelPieces is the level of one weekday from day.firstDate, as bake_plan_read suggests it: give weekday (0 is Sunday), firstDate, the timeZone of the plan, fromPieces and reasonText from the suggestion; the one level and the other parts stay. Without a suggestion, day is null. " +
    "expectedRevision is null. It bakes nothing and moves no stock.",
  input: bakeLevelChangeSchema,
  outcome: levelOutcome,
  check: ({ baker }) =>
    baker?.kind === "robots" &&
    !KITCHEN_LOCATION_PATTERN.test(baker.kitchenLocation.trim())
      ? "bake_level_invalid"
      : null,
  refusals: {
    bake_level_invalid: {
      status: 422,
      words: words(
        "A kitchen location has letters, digits, spaces, _ and - only.",
      ),
      agent: "Use a kitchen location from bake_read kitchenLocations.",
    },
    bake_level_parts_missing: {
      status: 422,
      words: words(
        "A new level needs the name of the product, the pieces on one tray and who bakes it.",
      ),
      agent:
        "This product has no level yet. Give each part that the detail names: productName from inventory_read, piecesPerGroup from the person, and baker. Ask the person for what you do not know.",
    },
    bake_level_tray_too_large: {
      status: 422,
      words: words(
        "One tray or mould group cannot hold more pieces than the level.",
      ),
      agent:
        "The detail gives the pieces of one tray. Tell the person, and ask for a level of at least one tray or for the pieces of one tray.",
    },
    bake_level_limit_too_low: {
      status: 422,
      words: words(
        "The limit is the most pieces in one day, so it cannot be below the level.",
      ),
      agent:
        "The detail gives the limit. Tell the person, and ask if the limit rises or goes away too.",
    },
    bake_recipe_missing: {
      status: 422,
      words: words(
        "The recipe workflow has no applied revision. Apply it in Kitchen first.",
      ),
      agent:
        "Use a workflowId with an applied revision from bake_read workflows, or tell the person.",
    },
    bake_level_stale: {
      status: 409,
      words: words(
        "Someone changed this level after you read it. Read it again.",
      ),
      agent: "Read the level again, and tell the person what changed.",
    },
    bake_level_missing: {
      status: 422,
      words: words(
        "The product has no level yet. Set its one level before the level of a weekday.",
      ),
      agent:
        "Call this tool with day null first, with each part of a new level.",
    },
    bake_level_day_invalid: {
      status: 422,
      words: words(
        "The first date must be today or later and on that weekday, and a level holds at least one tray.",
      ),
      agent:
        "Take weekday, firstDate and timeZone from bake_plan_read. The detail gives the pieces of one tray.",
    },
    bake_level_day_stale: {
      status: 409,
      words: words(
        "The level of that day changed after you read it. Read it again.",
      ),
      agent:
        "Call bake_plan_read, and tell the person the level of that day now.",
    },
  },
  subject: ({ inventoryItemId }) => ({
    type: "bake_level",
    id: inventoryItemId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.bakePropose,
    role: "admin",
    readRole: "viewer",
    sharedScreen: "may_decide",
  },
  content: {
    scope: "kitchen:bakes",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 2,
  repeat: "key",
  undo: {
    kind: "one_of",
    ids: ["bake_level.set", "bake_plan_step.withdraw"],
    step: ({ inventoryItemId }, { replaced, replacedDays, revision }) => {
      if (replacedDays)
        return {
          id: "bake_plan_step.withdraw",
          input: {
            inventoryItemId,
            steps: replacedDays,
          } satisfies BakePlanWithdrawInput,
        };
      if (!replaced) return null;
      return {
        id: "bake_level.set",
        input: {
          inventoryItemId,
          levelPieces: replaced.levelPieces,
          productName: null,
          piecesPerGroup: replaced.piecesPerGroup,
          baker: replaced.baker,
          decideBy: { minute: replaced.decideByMinute },
          limit: { pieces: replaced.limitPieces },
          day: null,
          expectedRevision: revision,
        } satisfies BakeLevelChange,
      };
    },
  },
  readBack: "bake_plan_read",
  card: levelCard,
  say: {
    en: ({ changed, baseLevelPieces }, { day, levelPieces }) =>
      !changed
        ? "The level already had these values."
        : day === null
          ? `The counter level is ${String(baseLevelPieces)} pieces now.`
          : `The level of that weekday is ${String(levelPieces)} pieces from ${day.firstDate}.`,
    ja: ({ changed, baseLevelPieces }, { day, levelPieces }) =>
      !changed
        ? "目安はすでにこの内容です。"
        : day === null
          ? `店頭の目安を${String(baseLevelPieces)}個にしました。`
          : `その曜日の目安を、${day.firstDate}から${String(levelPieces)}個にしました。`,
  },
  run: async (
    { env, scope, actor, key, now }: OperationContext<Env>,
    change,
  ): Promise<OperationRun<Static<typeof levelOutcome>, LevelRefusal>> => {
    const planned = await planBakeLevel(
      scope.database,
      scope.organisationId,
      change,
      now,
    );
    if (!planned.ok) return { kind: "refused", ...planned.error };
    const saved = await saveBakeLevel(
      env,
      scope.database,
      scope.organisationId,
      planned.value,
      `step_${(await sha256Hex(key)).slice(0, 32)}`,
      actor.member.userId,
      now,
    );
    if (!saved.ok) return { kind: "refused", ...saved.error };
    const { level, replacedDays } = saved.value;
    return {
      kind: "done",
      outcome: {
        baseLevelPieces: level.baseLevelPieces,
        levelPiecesToday: level.levelPieces,
        revision: level.revision,
        changed: !planned.value.unchanged,
        replaced: replacedLevel(planned.value),
        replacedDays,
      },
    };
  },
});

function replacedLevel({
  current,
  change,
  unchanged,
}: BakeLevelPlan): ReplacedBakeLevel | null {
  if (
    unchanged ||
    current === null ||
    change.kind === "day" ||
    current.productName !== change.write.productName
  )
    return null;
  const sameBaker =
    current.workflowId === change.write.workflowId &&
    current.kitchenLocation === change.write.kitchenLocation;
  return {
    levelPieces: current.baseLevelPieces,
    piecesPerGroup: current.piecesPerGroup,
    baker: sameBaker
      ? null
      : isRobotLevel(current)
        ? {
            kind: "robots",
            workflowId: current.workflowId,
            kitchenLocation: current.kitchenLocation,
          }
        : { kind: "hand" },
    decideByMinute: current.decideByMinute,
    limitPieces: current.limitPieces,
  };
}

async function levelCard(
  { scope, now }: OperationCardContext<Env>,
  change: BakeLevelChange,
): Promise<OperationCard<LevelRefusal>> {
  const planned = await planBakeLevel(
    scope.database,
    scope.organisationId,
    change,
    now,
  );
  return planned.ok
    ? { kind: "card", facts: levelFacts(planned.value) }
    : { kind: "refused", ...planned.error };
}

function levelFacts({
  current,
  change,
}: BakeLevelPlan): readonly OperationFact[] {
  if (change.kind === "day") {
    const { day, nowPieces, toPieces } = change;
    const name = current?.productName ?? null;
    return [
      productFact(name, name),
      ...dayLevelFacts(day, nowPieces, toPieces),
    ];
  }
  const { write } = change;
  const part = (
    label: Words,
    before: OperationFact["before"],
    after: OperationFact["after"],
    written = false,
  ): readonly OperationFact[] =>
    JSON.stringify(before) === JSON.stringify(after)
      ? []
      : [
          {
            label,
            before,
            after,
            ...(written ? { written: true as const } : {}),
          },
        ];
  return [
    productFact(write.productName, current?.productName ?? null),
    {
      label: { en: "Counter level", ja: "店頭の目安" },
      before: current === null ? null : piecesText(current.baseLevelPieces),
      after: piecesText(write.levelPieces),
    },
    ...part(
      { en: "Pieces on one tray", ja: "1トレイの個数" },
      current === null ? null : piecesText(current.piecesPerGroup),
      piecesText(write.piecesPerGroup),
    ),
    ...part(
      { en: "Baked by", ja: "焼く担当" },
      current === null ? null : bakerText(current),
      bakerText(write),
      true,
    ),
    ...part(
      { en: "Decide by", ja: "決定の締め切り" },
      deadlineText(current?.decideByMinute ?? null),
      deadlineText(write.decideByMinute),
    ),
    ...part(
      { en: "Most pieces in one day", ja: "1日の上限" },
      current === null || current.limitPieces === null
        ? null
        : piecesText(current.limitPieces),
      write.limitPieces === null ? null : piecesText(write.limitPieces),
    ),
  ];
}

function bakerText({
  workflowId,
  kitchenLocation,
}: Pick<BakeStockLevel, "workflowId" | "kitchenLocation">): NonNullable<
  OperationFact["before"]
> {
  return workflowId === null
    ? { en: "a person, by hand", ja: "人（手作業）" }
    : `${workflowId} · ${kitchenLocation ?? ""}`;
}

function deadlineText(minute: number | null): OperationFact["before"] {
  if (minute === null) return null;
  const ofDay = ((minute % 1440) + 1440) % 1440;
  const clock = `${String(Math.floor(ofDay / 60)).padStart(2, "0")}:${String(ofDay % 60).padStart(2, "0")}`;
  return minute < 0
    ? { en: `${clock} on the day before`, ja: `前日の${clock}` }
    : { en: `${clock} on the sale day`, ja: `当日の${clock}` };
}
