import type { BakeLevelChange } from "@kiji-kinetics/kitchen-control-api";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import { readAppliedWorkflowHead } from "../bakery/workflow-revisions";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { localDate } from "@kiji-kinetics/contract-schema/time-zone";
import {
  acceptLevelStep,
  levelOnDate,
  weekdayOf,
  type BakePlanStep,
} from "./plan-records";
import {
  holdsLevel,
  isRobotLevel,
  readBakeStockLevel,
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
        day: NonNullable<BakeLevelChange["day"]>;
        nowPieces: number;
        toPieces: number;
      }>;
  unchanged: boolean;
}>;

export type BakeStockLevelError = Readonly<{
  code: "bake_level_invalid" | "bake_recipe_missing" | "bake_level_stale";
  message: string;
}>;

const bakeText = BAKE_TEXTS.text;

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
        change: { kind: "day", day, nowPieces, toPieces: levelPieces },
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

export async function writeBakeLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  plan: BakeLevelPlan,
  stepId: string,
  setBy: string,
  now: number,
): Promise<Result<BakeStockLevel, BakeLevelRefusal>> {
  const { current, change } = plan;
  if (plan.unchanged && current !== null) return { ok: true, value: current };
  if (change.kind === "day") {
    const set = await setWeekdayLevel(
      db,
      organisationId,
      {
        stepId,
        inventoryItemId: current?.inventoryItemId ?? "",
        weekday: change.day.weekday,
        firstDate: change.day.firstDate,
        timeZone: change.day.timeZone,
        fromPieces: change.day.fromPieces,
        toPieces: change.toPieces,
        reasonText: change.day.reasonText,
      },
      setBy,
      now,
    );
    return set.ok
      ? { ok: true, value: set.value.level }
      : {
          ok: false,
          error: {
            code:
              set.error.code === "bake_level_stale"
                ? "bake_level_day_stale"
                : "bake_level_day_invalid",
          },
        };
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
    : { ok: true, value: written.level };
}

export async function setWeekdayLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  change: Readonly<{
    stepId: string;
    inventoryItemId: string;
    weekday: number;
    firstDate: string;
    timeZone: string;
    fromPieces: number;
    toPieces: number;
    reasonText: string;
  }>,
  setBy: string,
  now: number,
): Promise<
  Result<
    Readonly<{ step: BakePlanStep; level: BakeStockLevel }>,
    BakeStockLevelError
  >
> {
  const current = await readBakeStockLevel(
    db,
    organisationId,
    change.inventoryItemId,
    now,
  );
  if (current === null)
    return {
      ok: false,
      error: {
        code: "bake_level_invalid",
        message: bakeText(
          "The product has no level yet. Set its one level before the level of a weekday.",
        ),
      },
    };
  if (
    weekdayOf(change.firstDate) !== change.weekday ||
    change.firstDate < localDate(now, change.timeZone) ||
    change.toPieces < current.piecesPerGroup
  )
    return {
      ok: false,
      error: {
        code: "bake_level_invalid",
        message: bakeText(
          "The first date must be today or later and on that weekday, and a level holds at least one tray.",
        ),
      },
    };
  const written = await acceptLevelStep(
    db,
    organisationId,
    {
      stepId: change.stepId,
      inventoryItemId: current.inventoryItemId,
      productName: current.productName,
      weekday: change.weekday,
      fromPieces: change.fromPieces,
      toPieces: change.toPieces,
      basePieces: current.baseLevelPieces,
      firstDate: change.firstDate,
      timeZone: change.timeZone,
      marginMinor: null,
      reason: change.reasonText,
    },
    setBy,
    now,
  );
  if (written.kind === "stale")
    return {
      ok: false,
      error: {
        code: "bake_level_stale",
        message: bakeText(
          "The level of {product} on that day is {current} now, not {from}. Read it again.",
          {
            product: current.productName,
            current: written.currentPieces,
            from: change.fromPieces,
          },
        ),
      },
    };
  const level = await readBakeStockLevel(
    db,
    organisationId,
    change.inventoryItemId,
    now,
  );
  return level === null
    ? {
        ok: false,
        error: {
          code: "bake_level_stale",
          message: bakeText("The level was removed."),
        },
      }
    : { ok: true, value: { step: written.step, level } };
}
