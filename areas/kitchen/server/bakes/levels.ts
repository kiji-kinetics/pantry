import type {
  BakeLevelChange,
  ReplacedDayLevels,
} from "@kiji-kinetics/kitchen-control-api";
import { readAppliedWorkflowHead } from "../bakery/workflow-revisions";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { localDate } from "@kiji-kinetics/contract-schema/time-zone";
import {
  acceptLevelSteps,
  levelOnDate,
  weekdayOf,
  type BakePlanStep,
  type LevelStepInput,
} from "./plan-records";
import {
  holdsLevel,
  isRobotLevel,
  readBakeStockLevel,
  readBakeStockLevelsOf,
  writeBakeStockLevel,
  type BakeLevelBaker,
  type BakeStockLevel,
  type BakeStockLevelWrite,
} from "./records";

export type BakeLevelRefusal = Readonly<{
  code:
    | "bake_level_parts_missing"
    | "bake_level_tray_too_large"
    | "bake_level_limit_too_low"
    | "bake_recipe_missing"
    | "bake_level_stale"
    | "bake_level_missing"
    | "bake_level_day_invalid"
    | "bake_level_day_stale";
  detail?: Readonly<Record<string, string | number | readonly string[]>>;
}>;

export type BakeLevelPlan = Readonly<{
  current: BakeStockLevel | null;
  change:
    | Readonly<{ kind: "level"; write: BakeStockLevelWrite }>
    | Readonly<{
        kind: "day";
        inventoryItemId: string;
        day: NonNullable<BakeLevelChange["day"]>;
        nowPieces: number;
        toPieces: number;
      }>;
  unchanged: boolean;
}>;

export async function planBakeLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  change: BakeLevelChange,
  now: number,
): Promise<Result<BakeLevelPlan, BakeLevelRefusal>> {
  const refused = (
    code: BakeLevelRefusal["code"],
    detail?: BakeLevelRefusal["detail"],
  ) => ({
    ok: false as const,
    error: detail === undefined ? { code } : { code, detail },
  });
  const current = await readBakeStockLevel(
    db,
    organisationId,
    change.inventoryItemId,
    now,
  );
  const { day, levelPieces } = change;
  if (day !== null) {
    if (current === null) return refused("bake_level_missing");
    if (
      weekdayOf(day.firstDate) !== day.weekday ||
      day.firstDate < localDate(now, day.timeZone) ||
      levelPieces < current.piecesPerGroup
    )
      return refused("bake_level_day_invalid", {
        piecesPerGroup: current.piecesPerGroup,
      });
    const nowPieces = levelOnDate(
      current.baseLevelPieces,
      current.dayLevels,
      day.firstDate,
    );
    if (nowPieces !== levelPieces && nowPieces !== day.fromPieces)
      return refused("bake_level_day_stale", { levelPieces: nowPieces });
    return {
      ok: true,
      value: {
        current,
        change: {
          kind: "day",
          inventoryItemId: current.inventoryItemId,
          day,
          nowPieces,
          toPieces: levelPieces,
        },
        unchanged: nowPieces === levelPieces,
      },
    };
  }
  const productName = change.productName?.trim() || current?.productName;
  const piecesPerGroup = change.piecesPerGroup ?? current?.piecesPerGroup;
  const byHand = { workflowId: null, kitchenLocation: null };
  const baker: BakeLevelBaker | undefined =
    change.baker === null
      ? current === null
        ? undefined
        : isRobotLevel(current)
          ? {
              workflowId: current.workflowId,
              kitchenLocation: current.kitchenLocation,
            }
          : byHand
      : change.baker.kind === "hand"
        ? byHand
        : {
            workflowId: change.baker.workflowId,
            kitchenLocation: change.baker.kitchenLocation.trim(),
          };
  if (
    productName === undefined ||
    piecesPerGroup === undefined ||
    baker === undefined
  )
    return refused("bake_level_parts_missing", {
      missing: [
        ...(productName === undefined ? ["productName"] : []),
        ...(piecesPerGroup === undefined ? ["piecesPerGroup"] : []),
        ...(baker === undefined ? ["baker"] : []),
      ],
    });
  const write: BakeStockLevelWrite = {
    inventoryItemId: change.inventoryItemId,
    productName,
    levelPieces,
    piecesPerGroup,
    decideByMinute:
      change.decideBy === null
        ? (current?.decideByMinute ?? null)
        : change.decideBy.minute,
    limitPieces:
      change.limit === null
        ? (current?.limitPieces ?? null)
        : change.limit.pieces,
    ...baker,
  };
  const unchanged = current !== null && holdsLevel(current, write);
  const planned = {
    ok: true as const,
    value: { current, change: { kind: "level" as const, write }, unchanged },
  };
  if (unchanged) return planned;
  const expected = change.expectedRevision;
  if (expected !== null && expected !== (current?.revision ?? 0))
    return refused("bake_level_stale", { revision: current?.revision ?? 0 });
  if (piecesPerGroup > levelPieces)
    return refused("bake_level_tray_too_large", { piecesPerGroup });
  if (write.limitPieces !== null && write.limitPieces < levelPieces)
    return refused("bake_level_limit_too_low", {
      limitPieces: write.limitPieces,
    });
  if (
    write.workflowId !== null &&
    (await readAppliedWorkflowHead(db, organisationId, write.workflowId)) ===
      null
  )
    return refused("bake_recipe_missing", { workflowId: write.workflowId });
  return planned;
}

type WrittenBakeLevel = Readonly<{
  level: BakeStockLevel;
  replacedDays: ReplacedDayLevels | null;
}>;

export async function writeBakeLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  plan: BakeLevelPlan,
  stepId: string,
  setBy: string,
  now: number,
): Promise<Result<WrittenBakeLevel, BakeLevelRefusal>> {
  const { current, change } = plan;
  if (plan.unchanged && current !== null)
    return { ok: true, value: { level: current, replacedDays: null } };
  if (change.kind === "day") {
    const { inventoryItemId } = change;
    const set = await setWeekdayLevels(
      db,
      organisationId,
      [{ ...change.day, stepId, inventoryItemId, toPieces: change.toPieces }],
      setBy,
      now,
    );
    if (!set.ok) return set;
    const level = await readBakeStockLevel(
      db,
      organisationId,
      inventoryItemId,
      now,
    );
    return level === null
      ? { ok: false, error: { code: "bake_level_missing" } }
      : { ok: true, value: { level, replacedDays: set.value.replaced } };
  }
  const written = await writeBakeStockLevel(
    db,
    organisationId,
    change.write,
    current?.revision ?? null,
    setBy,
    now,
  );
  return written.kind === "stale"
    ? {
        ok: false,
        error: {
          code: "bake_level_stale",
          detail: { revision: written.current?.revision ?? 0 },
        },
      }
    : { ok: true, value: { level: written.level, replacedDays: null } };
}

type WeekdayLevelRefusal = Readonly<{
  code: Extract<
    BakeLevelRefusal["code"],
    "bake_level_missing" | "bake_level_day_invalid" | "bake_level_day_stale"
  >;
}>;

export async function setWeekdayLevels(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  changes: readonly Readonly<{
    stepId: string;
    inventoryItemId: string;
    weekday: number;
    firstDate: string;
    timeZone: string;
    fromPieces: number;
    toPieces: number;
    reasonText: string;
  }>[],
  setBy: string,
  now: number,
): Promise<
  Result<
    Readonly<{
      steps: readonly BakePlanStep[];
      replaced: ReplacedDayLevels | null;
    }>,
    WeekdayLevelRefusal
  >
> {
  const refused = (code: WeekdayLevelRefusal["code"]) => ({
    ok: false as const,
    error: { code },
  });
  const levels = await readBakeStockLevelsOf(
    db,
    organisationId,
    changes.map(({ inventoryItemId }) => inventoryItemId),
    now,
  );
  const inputs: LevelStepInput[] = [];
  for (const { toPieces, reasonText, ...change } of changes) {
    const current = levels.find(
      ({ inventoryItemId }) => inventoryItemId === change.inventoryItemId,
    );
    if (current === undefined) return refused("bake_level_missing");
    if (
      weekdayOf(change.firstDate) !== change.weekday ||
      change.firstDate < localDate(now, change.timeZone) ||
      toPieces < current.piecesPerGroup
    )
      return refused("bake_level_day_invalid");
    inputs.push({
      ...change,
      toPieces,
      productName: current.productName,
      basePieces: current.baseLevelPieces,
      reason: reasonText,
    });
  }
  const written = await acceptLevelSteps(
    db,
    organisationId,
    inputs,
    setBy,
    now,
  );
  return written.kind === "stale"
    ? refused("bake_level_day_stale")
    : { ok: true, value: written };
}
