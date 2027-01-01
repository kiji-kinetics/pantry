import { localDate } from "@kiji-kinetics/contract-schema/time-zone";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { ReplacedDayLevels } from "@kiji-kinetics/kitchen-control-api";

export type BakeDayLevel = Readonly<{
  weekday: number;
  levelPieces: number;
  previousPieces: number | null;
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
  marginMinor: number | null;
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

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

export function levelOnDate(
  basePieces: number,
  days: readonly Pick<
    BakeDayLevel,
    "weekday" | "levelPieces" | "previousPieces" | "effectiveFrom"
  >[],
  date: string,
): number {
  const day = days.find((candidate) => candidate.weekday === weekdayOf(date));
  if (day === undefined) return basePieces;
  return date >= day.effectiveFrom
    ? day.levelPieces
    : (day.previousPieces ?? basePieces);
}

export function levelNow(
  basePieces: number,
  days: readonly BakeDayLevel[],
  now: number,
): number {
  const zone = days[0]?.timeZone;
  return zone === undefined
    ? basePieces
    : levelOnDate(basePieces, days, localDate(now, zone));
}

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
  fromPieces: number;
  toPieces: number;
  basePieces: number;
  firstDate: string;
  timeZone: string;
  reason: string;
}>;

type DayRevision = Readonly<{
  inventoryItemId: string;
  weekday: number;
  revision: number;
}>;

const DAYS_ARE_AT = `NOT EXISTS (
  SELECT 1 FROM json_each(?) AS expected
    LEFT JOIN bake_stock_level_day AS day
      ON day.organisation_id = ?
     AND day.inventory_item_id = json_extract(expected.value, '$.inventoryItemId')
     AND day.weekday = json_extract(expected.value, '$.weekday')
   WHERE COALESCE(day.revision, 0) <> json_extract(expected.value, '$.revision'))`;

const STEP_EXISTS = `EXISTS (SELECT 1 FROM bake_plan_step
  WHERE organisation_id = ? AND step_id = ?)`;

function replacedDay(
  current: BakeDayLevel | undefined,
  stepId: string,
): ReplacedDayLevels[number] {
  return {
    stepId,
    revision: (current?.revision ?? 0) + 1,
    before:
      current === undefined
        ? null
        : {
            levelPieces: current.levelPieces,
            previousPieces: current.previousPieces,
            effectiveFrom: current.effectiveFrom,
            timeZone: current.timeZone,
          },
  };
}

function piecesUntil(
  current: BakeDayLevel | undefined,
  input: LevelStepInput,
  now: number,
): number | null {
  return current !== undefined &&
    localDate(now, input.timeZone) < current.effectiveFrom &&
    input.firstDate <= current.effectiveFrom
    ? current.previousPieces
    : input.fromPieces;
}

export async function acceptLevelSteps(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  inputs: readonly LevelStepInput[],
  acceptedBy: string,
  now: number,
): Promise<
  | Readonly<{
      kind: "accepted";
      steps: readonly BakePlanStep[];
      replaced: ReplacedDayLevels | null;
    }>
  | Readonly<{ kind: "stale" }>
> {
  const repeated = await readSteps(
    db,
    organisationId,
    inputs.map(({ stepId }) => stepId),
  );
  if (repeated.length > 0)
    return { kind: "accepted", steps: repeated, replaced: null };
  const levels = await readDayLevels(
    db,
    organisationId,
    inputs.map(({ inventoryItemId }) => inventoryItemId),
  );
  const changes = inputs.map((input) => {
    const days = levels.get(input.inventoryItemId) ?? [];
    return {
      input,
      current: days.find((day) => day.weekday === input.weekday),
      stale:
        levelOnDate(input.basePieces, days, input.firstDate) !==
        input.fromPieces,
    };
  });
  if (changes.some(({ stale }) => stale)) return { kind: "stale" };
  const expected = daysAt(
    organisationId,
    changes.map(({ input, current }) => ({
      inventoryItemId: input.inventoryItemId,
      weekday: input.weekday,
      revision: current?.revision ?? 0,
    })),
  );
  const steps = inputs.map((input): BakePlanStep => ({
    stepId: input.stepId,
    inventoryItemId: input.inventoryItemId,
    productName: input.productName,
    weekday: input.weekday,
    kind: "level",
    fromValue: input.fromPieces,
    toValue: input.toPieces,
    marginMinor: null,
    firstDate: input.firstDate,
    reason: input.reason,
    acceptedBy,
    acceptedAt: now,
  }));
  const written = await db.batch([
    ...steps.map((step) => insertStep(db, organisationId, step, expected)),
    ...changes.map(({ input, current }) =>
      db
        .prepare(
          `INSERT INTO bake_stock_level_day (organisation_id, ${DAY_COLUMNS})
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${STEP_EXISTS}
           ON CONFLICT (organisation_id, inventory_item_id, weekday) DO UPDATE SET
             level_pieces = excluded.level_pieces,
             previous_pieces = excluded.previous_pieces,
             effective_from = excluded.effective_from,
             time_zone = excluded.time_zone,
             revision = excluded.revision,
             set_by = excluded.set_by,
             set_at = excluded.set_at
           WHERE bake_stock_level_day.revision = excluded.revision - 1`,
        )
        .bind(
          organisationId,
          input.inventoryItemId,
          input.weekday,
          input.toPieces,
          piecesUntil(current, input, now),
          input.firstDate,
          input.timeZone,
          (current?.revision ?? 0) + 1,
          acceptedBy,
          now,
          organisationId,
          input.stepId,
        ),
    ),
  ]);
  return written.every(({ meta }) => meta.changes > 0)
    ? {
        kind: "accepted",
        steps,
        replaced: changes.map(({ input, current }) =>
          replacedDay(current, input.stepId),
        ),
      }
    : { kind: "stale" };
}

export async function withdrawLevelSteps(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  steps: readonly Readonly<{
    step: BakePlanStep;
    replaced: ReplacedDayLevels[number];
  }>[],
  withdrawnBy: string,
  now: number,
): Promise<boolean> {
  const expected = daysAt(
    organisationId,
    steps.map(({ step, replaced }) => ({
      inventoryItemId: step.inventoryItemId,
      weekday: step.weekday,
      revision: replaced.revision,
    })),
  );
  const [withdrawn] = await db.batch([
    db
      .prepare(
        `DELETE FROM bake_plan_step
          WHERE organisation_id = ? AND kind = 'level'
            AND step_id IN (SELECT value FROM json_each(?))
            AND ${DAYS_ARE_AT}`,
      )
      .bind(
        organisationId,
        JSON.stringify(steps.map(({ step }) => step.stepId)),
        ...expected,
      ),
    ...steps.map(({ step, replaced: { before, revision } }) => {
      const key = [
        organisationId,
        step.inventoryItemId,
        step.weekday,
        revision,
        organisationId,
        step.stepId,
      ];
      const atThisStep = `WHERE organisation_id = ? AND inventory_item_id = ?
          AND weekday = ? AND revision = ? AND NOT ${STEP_EXISTS}`;
      return before === null
        ? db
            .prepare(`DELETE FROM bake_stock_level_day ${atThisStep}`)
            .bind(...key)
        : db
            .prepare(
              `UPDATE bake_stock_level_day
                  SET level_pieces = ?, previous_pieces = ?, effective_from = ?,
                      time_zone = ?, revision = revision + 1, set_by = ?,
                      set_at = ?
                ${atThisStep}`,
            )
            .bind(
              before.levelPieces,
              before.previousPieces,
              before.effectiveFrom,
              before.timeZone,
              withdrawnBy,
              now,
              ...key,
            );
    }),
  ]);
  return withdrawn?.meta.changes === steps.length;
}

function daysAt(
  organisationId: OrganisationId,
  days: readonly DayRevision[],
): readonly [string, OrganisationId] {
  return [JSON.stringify(days), organisationId];
}

export async function recordPriceStep(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  step: Omit<BakePlanStep, "kind">,
): Promise<BakePlanStep> {
  const [repeated] = await readSteps(db, organisationId, [step.stepId]);
  if (repeated !== undefined) return repeated;
  const priced: BakePlanStep = { ...step, kind: "price" };
  await insertStep(db, organisationId, priced).run();
  return priced;
}

function insertStep(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  step: BakePlanStep,
  expected = daysAt(organisationId, []),
) {
  return db
    .prepare(
      `INSERT INTO bake_plan_step (organisation_id, ${STEP_COLUMNS})
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${DAYS_ARE_AT}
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
      ...expected,
    );
}

export async function readSteps(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  stepIds: readonly string[],
): Promise<readonly BakePlanStep[]> {
  const rows = await db
    .prepare(
      `SELECT ${STEP_COLUMNS} FROM bake_plan_step
        WHERE organisation_id = ?
          AND step_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(organisationId, JSON.stringify(stepIds))
    .all<StepRow>();
  return rows.results.map(stepFromRow);
}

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
