import type { BakeStockLevelInput } from "@kiji-kinetics/kitchen-control-api";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import { readAppliedWorkflowHead } from "../bakery/workflow-revisions";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { localDate } from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import { acceptLevelStep, weekdayOf, type BakePlanStep } from "./plan-records";
import {
  readBakeStockLevel,
  writeBakeStockLevel,
  type BakeStockLevel,
} from "./records";

/**
 * Sets the stock level of one fresh product (Plan 24 S1, decision D2): one
 * level for the whole day. The caller checks that the person is an admin or
 * the owner; an agent proposes a level as a configuration draft that such a
 * person confirms. The recipe workflow of a robot level needs an applied
 * revision, so that every proposal names one. A hand level names no workflow
 * and no kitchen.
 */

export type BakeStockLevelError = Readonly<{
  code: "bake_level_invalid" | "bake_recipe_missing" | "bake_level_stale";
  message: string;
}>;

// Each refusal of a level has its Japanese in `BAKE_TEXTS` (Plan 101).
const bakeText = BAKE_TEXTS.text;

export async function setBakeStockLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: BakeStockLevelInput,
  setBy: string,
  now: number,
): Promise<
  Result<
    Readonly<{ kind: "written" | "unchanged"; level: BakeStockLevel }>,
    BakeStockLevelError
  >
> {
  if (input.day !== undefined)
    return setDayLevel(db, organisationId, input, input.day, setBy, now);
  if (input.piecesPerGroup > input.levelPieces)
    return {
      ok: false,
      error: {
        code: "bake_level_invalid",
        message: bakeText(
          "One tray or mould group cannot hold more pieces than the level.",
        ),
      },
    };
  if (
    input.limitPieces !== undefined &&
    input.limitPieces !== null &&
    input.limitPieces < input.levelPieces
  )
    return {
      ok: false,
      error: {
        code: "bake_level_invalid",
        message: bakeText(
          "The limit is the most pieces in one day, so it cannot be below the level.",
        ),
      },
    };
  if (
    input.workflowId !== null &&
    (await readAppliedWorkflowHead(db, organisationId, input.workflowId)) ===
      null
  )
    return {
      ok: false,
      error: {
        code: "bake_recipe_missing",
        message: bakeText(
          "The recipe workflow {workflowId} has no applied revision. Apply it in Kitchen first.",
          { workflowId: input.workflowId },
        ),
      },
    };
  const written = await writeBakeStockLevel(
    db,
    organisationId,
    {
      inventoryItemId: input.inventoryItemId,
      productName: input.productName.trim(),
      levelPieces: input.levelPieces,
      piecesPerGroup: input.piecesPerGroup,
      ...(input.decideByMinute === undefined
        ? {}
        : { decideByMinute: input.decideByMinute }),
      ...(input.limitPieces === undefined
        ? {}
        : { limitPieces: input.limitPieces }),
      ...(input.workflowId === null
        ? { workflowId: null, kitchenLocation: null }
        : {
            workflowId: input.workflowId,
            kitchenLocation: input.kitchenLocation.trim(),
          }),
    },
    input.expectedRevision,
    setBy,
    now,
  );
  return written.kind === "stale"
    ? {
        ok: false,
        error: {
          code: "bake_level_stale",
          message: bakeText(
            "Someone changed this level after you read it. Read it again.",
          ),
        },
      }
    : { ok: true, value: written };
}

/**
 * Plan 106 phase 2: the level of one weekday from a first date, as a person
 * accepts it on the Bakes page or confirms the agent's proposal. The product
 * needs its one level first. The step keeps the receipt that the paid-off
 * line reads.
 */
export async function setWeekdayLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  change: Readonly<{
    stepId: string;
    inventoryItemId: string;
    weekday: number;
    firstDate: string;
    timeZone: string;
    /** The level of that day that the person saw. */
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

async function setDayLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: BakeStockLevelInput,
  day: NonNullable<BakeStockLevelInput["day"]>,
  setBy: string,
  now: number,
): Promise<
  Result<
    Readonly<{ kind: "written" | "unchanged"; level: BakeStockLevel }>,
    BakeStockLevelError
  >
> {
  const set = await setWeekdayLevel(
    db,
    organisationId,
    {
      stepId: `step_${crypto.randomUUID().replaceAll("-", "")}`,
      inventoryItemId: input.inventoryItemId,
      weekday: day.weekday,
      firstDate: day.firstDate,
      timeZone: day.timeZone,
      fromPieces: day.fromPieces,
      toPieces: input.levelPieces,
      reasonText: day.reasonText,
    },
    setBy,
    now,
  );
  return set.ok
    ? { ok: true, value: { kind: "written", level: set.value.level } }
    : set;
}
