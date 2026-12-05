import { localDate } from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/**
 * The records of the bake plan (Plan 106 phase 2): the level of each weekday,
 * the steps that a person accepted and the suggestions that a person
 * dismissed. This module is the one writer of `bake_stock_level_day`,
 * `bake_plan_step` and `bake_plan_dismissal`. The one level of a product stays
 * in `bake_stock_level` (`records.ts`); a weekday without a row keeps it.
 */

export type BakeDayLevel = Readonly<{
  /** 0 is Sunday. */
  weekday: number;
  levelPieces: number;
  /** The level before `effectiveFrom`; null means the one level. */
  previousPieces: number | null;
  /** The first local date of the level, in `timeZone`. */
  effectiveFrom: string;
  timeZone: string;
  revision: number;
  setBy: string;
  setAt: number;
}>;

export type BakePlanStep = Readonly<{
  stepId: string;
  inventoryItemId: string;
  productName: string;
  weekday: number;
  kind: "level" | "price";
  fromValue: number;
  toValue: number;
  /** The margin of one piece when the person accepted the step, if known. */
  marginMinor: number | null;
  /** The first sale date that the step changes. */
  firstDate: string;
  reason: string;
  acceptedBy: string;
  acceptedAt: number;
}>;

export type BakePlanDismissal = Readonly<{
  inventoryItemId: string;
  weekday: number;
  dismissedDate: string;
}>;

type DayRow = Readonly<{
  inventory_item_id: string;
  weekday: number;
  level_pieces: number;
  previous_pieces: number | null;
  effective_from: string;
  time_zone: string;
  revision: number;
  set_by: string;
  set_at: number;
}>;

type StepRow = Readonly<{
  step_id: string;
  inventory_item_id: string;
  product_name: string;
  weekday: number;
  kind: "level" | "price";
  from_value: number;
  to_value: number;
  margin_minor: number | null;
  first_date: string;
  reason: string;
  accepted_by: string;
  accepted_at: number;
}>;

const DAY_COLUMNS = `inventory_item_id, weekday, level_pieces, previous_pieces,
  effective_from, time_zone, revision, set_by, set_at`;
const STEP_COLUMNS = `step_id, inventory_item_id, product_name, weekday, kind,
  from_value, to_value, margin_minor, first_date, reason, accepted_by,
  accepted_at`;

function dayFromRow(row: DayRow): BakeDayLevel {
  return {
    weekday: row.weekday,
    levelPieces: row.level_pieces,
    previousPieces: row.previous_pieces,
    effectiveFrom: row.effective_from,
    timeZone: row.time_zone,
    revision: row.revision,
    setBy: row.set_by,
    setAt: row.set_at,
  };
}

function stepFromRow(row: StepRow): BakePlanStep {
  return {
    stepId: row.step_id,
    inventoryItemId: row.inventory_item_id,
    productName: row.product_name,
    weekday: row.weekday,
    kind: row.kind,
    fromValue: row.from_value,
    toValue: row.to_value,
    marginMinor: row.margin_minor,
    firstDate: row.first_date,
    reason: row.reason,
    acceptedBy: row.accepted_by,
    acceptedAt: row.accepted_at,
  };
}

/** The weekday (0 is Sunday) of a local date `YYYY-MM-DD`. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

/**
 * The level of a product on one local sale date: the weekday's level from its
 * first date, the level before it until then, and the one level on a weekday
 * without a row.
 */
export function levelOnDate(
  basePieces: number,
  days: readonly BakeDayLevel[],
  date: string,
): number {
  const day = days.find((candidate) => candidate.weekday === weekdayOf(date));
  if (day === undefined) return basePieces;
  return date >= day.effectiveFrom
    ? day.levelPieces
    : (day.previousPieces ?? basePieces);
}

/** The level of a product now, on the local date of its weekday row. */
export function levelNow(
  basePieces: number,
  days: readonly BakeDayLevel[],
  now: number,
): number {
  // Each row keeps the time zone that its weekday means; a product has rows
  // of one shop, so the first row's zone names today.
  const zone = days[0]?.timeZone;
  return zone === undefined
    ? basePieces
    : levelOnDate(basePieces, days, localDate(now, zone));
}

/** The weekday levels of the named products, or of every product (null). */
export async function readDayLevels(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  inventoryItemIds: readonly string[] | null,
): Promise<ReadonlyMap<string, readonly BakeDayLevel[]>> {
  const ids =
    inventoryItemIds === null
      ? null
      : [...new Set(inventoryItemIds)].slice(0, 90);
  if (ids !== null && ids.length === 0) return new Map();
  const rows = await db
    .prepare(
      `SELECT ${DAY_COLUMNS} FROM bake_stock_level_day
        WHERE organisation_id = ?${
          ids === null
            ? ""
            : ` AND inventory_item_id IN (${ids.map(() => "?").join(", ")})`
        }
        ORDER BY inventory_item_id, weekday`,
    )
    .bind(organisationId, ...(ids ?? []))
    .all<DayRow>();
  const byItem = new Map<string, BakeDayLevel[]>();
  for (const row of rows.results)
    byItem.set(row.inventory_item_id, [
      ...(byItem.get(row.inventory_item_id) ?? []),
      dayFromRow(row),
    ]);
  return byItem;
}

export type LevelStepInput = Readonly<{
  stepId: string;
  inventoryItemId: string;
  productName: string;
  weekday: number;
  /** The level that the person saw for the first date; a change since refuses. */
  fromPieces: number;
  toPieces: number;
  basePieces: number;
  firstDate: string;
  timeZone: string;
  marginMinor: number | null;
  reason: string;
}>;

/**
 * Accepts one level step: the weekday's level becomes `toPieces` from
 * `firstDate`, and the step keeps its receipt. The level that applies on the
 * first date must still be `fromPieces`; otherwise nothing is written. The
 * same step id again writes nothing and answers as before.
 */
export async function acceptLevelStep(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: LevelStepInput,
  acceptedBy: string,
  now: number,
): Promise<
  | Readonly<{ kind: "accepted" | "repeated"; step: BakePlanStep }>
  | Readonly<{ kind: "stale"; currentPieces: number }>
> {
  const repeated = await readStep(db, organisationId, input.stepId);
  if (repeated !== null) return { kind: "repeated", step: repeated };
  const days =
    (await readDayLevels(db, organisationId, [input.inventoryItemId])).get(
      input.inventoryItemId,
    ) ?? [];
  const currentPieces = levelOnDate(input.basePieces, days, input.firstDate);
  if (currentPieces !== input.fromPieces)
    return { kind: "stale", currentPieces };
  const current = days.find((day) => day.weekday === input.weekday);
  const step: BakePlanStep = {
    stepId: input.stepId,
    inventoryItemId: input.inventoryItemId,
    productName: input.productName,
    weekday: input.weekday,
    kind: "level",
    fromValue: input.fromPieces,
    toValue: input.toPieces,
    marginMinor: input.marginMinor,
    firstDate: input.firstDate,
    reason: input.reason,
    acceptedBy,
    acceptedAt: now,
  };
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO bake_stock_level_day (organisation_id, ${DAY_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (organisation_id, inventory_item_id, weekday) DO UPDATE SET
           level_pieces = excluded.level_pieces,
           previous_pieces = excluded.previous_pieces,
           effective_from = excluded.effective_from,
           time_zone = excluded.time_zone,
           revision = excluded.revision,
           set_by = excluded.set_by,
           set_at = excluded.set_at
         WHERE bake_stock_level_day.revision = ?`,
      )
      .bind(
        organisationId,
        input.inventoryItemId,
        input.weekday,
        input.toPieces,
        input.fromPieces,
        input.firstDate,
        input.timeZone,
        (current?.revision ?? 0) + 1,
        acceptedBy,
        now,
        current?.revision ?? 0,
      ),
    insertStep(db, organisationId, step),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    // Another person changed the weekday between the read and the write:
    // take the step back, so that its receipt names no level.
    await db
      .prepare(
        `DELETE FROM bake_plan_step WHERE organisation_id = ? AND step_id = ?`,
      )
      .bind(organisationId, input.stepId)
      .run();
    return {
      kind: "stale",
      currentPieces: levelOnDate(
        input.basePieces,
        (await readDayLevels(db, organisationId, [input.inventoryItemId])).get(
          input.inventoryItemId,
        ) ?? [],
        input.firstDate,
      ),
    };
  }
  return { kind: "accepted", step };
}

/** Keeps the receipt of a price step (D12) that a person proposed. */
export async function recordPriceStep(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  step: Omit<BakePlanStep, "kind">,
): Promise<BakePlanStep> {
  const repeated = await readStep(db, organisationId, step.stepId);
  if (repeated !== null) return repeated;
  const priced: BakePlanStep = { ...step, kind: "price" };
  await insertStep(db, organisationId, priced).run();
  return priced;
}

function insertStep(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  step: BakePlanStep,
) {
  return db
    .prepare(
      `INSERT INTO bake_plan_step (organisation_id, ${STEP_COLUMNS})
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, step_id) DO NOTHING`,
    )
    .bind(
      organisationId,
      step.stepId,
      step.inventoryItemId,
      step.productName,
      step.weekday,
      step.kind,
      step.fromValue,
      step.toValue,
      step.marginMinor,
      step.firstDate,
      step.reason,
      step.acceptedBy,
      step.acceptedAt,
    );
}

async function readStep(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  stepId: string,
): Promise<BakePlanStep | null> {
  const row = await db
    .prepare(
      `SELECT ${STEP_COLUMNS} FROM bake_plan_step
        WHERE organisation_id = ? AND step_id = ?`,
    )
    .bind(organisationId, stepId)
    .first<StepRow>();
  return row === null ? null : stepFromRow(row);
}

/** The steps accepted since an instant, oldest first. */
export async function listPlanSteps(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  since: number,
): Promise<readonly BakePlanStep[]> {
  const rows = await db
    .prepare(
      `SELECT ${STEP_COLUMNS} FROM bake_plan_step
        WHERE organisation_id = ? AND accepted_at >= ?
        ORDER BY accepted_at, step_id
        LIMIT 500`,
    )
    .bind(organisationId, since)
    .all<StepRow>();
  return rows.results.map(stepFromRow);
}

export async function listPlanDismissals(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<readonly BakePlanDismissal[]> {
  const rows = await db
    .prepare(
      `SELECT inventory_item_id, weekday, dismissed_date FROM bake_plan_dismissal
        WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .all<{
      inventory_item_id: string;
      weekday: number;
      dismissed_date: string;
    }>();
  return rows.results.map((row) => ({
    inventoryItemId: row.inventory_item_id,
    weekday: row.weekday,
    dismissedDate: row.dismissed_date,
  }));
}

/**
 * A person dismisses the suggestion for one product and weekday. It comes
 * back after 28 days. A second dismissal on the same date writes nothing.
 */
export async function dismissSuggestion(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: Readonly<{
    inventoryItemId: string;
    weekday: number;
    dismissedDate: string;
  }>,
  dismissedBy: string,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO bake_plan_dismissal (organisation_id, inventory_item_id,
         weekday, dismissed_date, dismissed_by, dismissed_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, inventory_item_id, weekday) DO UPDATE SET
         dismissed_date = excluded.dismissed_date,
         dismissed_by = excluded.dismissed_by,
         dismissed_at = excluded.dismissed_at
       WHERE bake_plan_dismissal.dismissed_date <> excluded.dismissed_date`,
    )
    .bind(
      organisationId,
      input.inventoryItemId,
      input.weekday,
      input.dismissedDate,
      dismissedBy,
      now,
    )
    .run();
}
