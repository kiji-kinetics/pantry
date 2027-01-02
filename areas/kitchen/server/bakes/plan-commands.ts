import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  BakePlan,
  BakePlanAcceptInput,
  BakePlanDismissInput,
  BakePlanPriceStepInput,
  BakePlanWithdrawInput,
  ReplacedDayLevels,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { localDate } from "@kiji-kinetics/contract-schema/time-zone";
import { bakePlanOf } from "./bake-plan";
import { readOvenProfiles } from "./oven-time";
import { setWeekdayLevels } from "./levels";
import {
  dismissSuggestion,
  levelOnDate,
  listPlanDismissals,
  listPlanSteps,
  readSteps,
  recordPriceStep,
  weekdayOf,
  withdrawLevelSteps,
  type BakePlanStep,
} from "./plan-records";
import {
  listBakeStockLevels,
  readBakeStockLevel,
  readBakeStockLevelsOf,
} from "./records";
import { readSellOutFacts, type SellOutBoardError } from "./sell-outs";

const STEP_WINDOW_MS = 16 * 7 * 86_400_000;
const PLAN_WINDOW_DAYS = 56;

export async function readBakePlan(
  input: BakePlanReadInput,
): Promise<Result<BakePlan, SellOutBoardError>> {
  const read = await readBakePlanFacts(input);
  return read.ok ? { ok: true, value: read.value.plan } : read;
}

type BakePlanReadInput = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  actor: string;
  timeZone: string;
  now: number;
}>;

export async function readBakePlanFacts(
  input: BakePlanReadInput,
): Promise<
  Result<
    Readonly<{ plan: BakePlan; lastSaleDate: string | null }>,
    SellOutBoardError
  >
> {
  const { scope, now } = input;
  const facts = await readSellOutFacts({
    ...input,
    days: PLAN_WINDOW_DAYS,
    productCurves: true,
  });
  if (!facts.ok) return facts;
  const { client, merchantId, report, money } = facts.value;
  const db = scope.database;
  const [levels, orders, snapshot, hours, steps, dismissals, ovens] =
    await Promise.all([
      listBakeStockLevels(db, scope.organisationId, now),
      client.readPickupQueue(merchantId),
      client.readStockSnapshot(merchantId),
      shopHours.use().readAt(db, scope.organisationId, now),
      listPlanSteps(db, scope.organisationId, now - STEP_WINDOW_MS),
      listPlanDismissals(db, scope.organisationId),
      readOvenProfiles(input.env, db, scope.organisationId),
    ]);
  const plan = bakePlanOf({
    now,
    timeZone: input.timeZone,
    merchantId,
    report,
    levels,
    orders: orders.ok ? orders.value : null,
    money,
    snapshot: snapshot.ok ? snapshot.value : null,
    hours,
    steps,
    dismissals,
    ovens,
  });
  const sold = report.days
    .filter((day) => day.soldPieces > 0)
    .map((day) => day.localDate)
    .toSorted();
  return { ok: true, value: { plan, lastSaleDate: sold.at(-1) ?? null } };
}

export type BakePlanWriteError = Readonly<{
  code: "bake_plan_invalid" | "bake_level_missing" | "bake_plan_stale";
  message: string;
}>;

const bakeText = BAKE_TEXTS.text;

function invalid(message: string): Result<never, BakePlanWriteError> {
  return { ok: false, error: { code: "bake_plan_invalid", message } };
}

export function planStepId(idempotencyKey: string, suffix = ""): string {
  return `step_${idempotencyKey.replace(/[^A-Za-z0-9_-]/gu, "").slice(0, 52)}${suffix}`;
}

type BakePlanRefusal = Result<never, Pick<BakePlanWriteError, "code">>;

function refusedPlan(code: BakePlanWriteError["code"]): BakePlanRefusal {
  return { ok: false, error: { code } };
}

export async function acceptBakePlanStep(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    request: BakePlanAcceptInput;
    stepId: string;
    acceptedBy: string;
    now: number;
  }>,
): Promise<
  | Readonly<{
      ok: true;
      value: Readonly<{ steps: number; replaced: ReplacedDayLevels | null }>;
    }>
  | BakePlanRefusal
> {
  const { scope, request, stepId } = input;
  const { lower, ...raised } = request;
  const set = await setWeekdayLevels(
    scope.database,
    scope.organisationId,
    [
      { ...raised, stepId },
      ...(lower === null
        ? []
        : [
            {
              ...raised,
              ...lower,
              stepId: `${stepId}_lower`,
              reasonText: `Gives oven time: ${request.reasonText}`.slice(
                0,
                500,
              ),
            },
          ]),
    ],
    input.acceptedBy,
    input.now,
  );
  if (set.ok)
    return {
      ok: true,
      value: {
        steps: set.value.steps.length,
        replaced: set.value.replaced,
      },
    };
  switch (set.error.code) {
    case "bake_level_missing":
      return refusedPlan("bake_level_missing");
    case "bake_level_day_invalid":
      return refusedPlan("bake_plan_invalid");
    case "bake_level_day_stale":
      return refusedPlan("bake_plan_stale");
  }
}

type WithdrawnStep = Readonly<{
  step: BakePlanStep;
  replaced: ReplacedDayLevels[number];
  backPieces: number;
}>;

export async function planStepWithdrawal(
  scope: OrganisationExecutionScope,
  given: BakePlanWithdrawInput,
  now: number,
): Promise<
  | Readonly<{
      ok: true;
      value: readonly [WithdrawnStep, ...(readonly WithdrawnStep[])];
    }>
  | BakePlanRefusal
> {
  const { database, organisationId } = scope;
  const accepted = await readSteps(
    database,
    organisationId,
    given.steps.map(({ stepId }) => stepId),
  );
  const levels = await readBakeStockLevelsOf(
    database,
    organisationId,
    accepted.map(({ inventoryItemId }) => inventoryItemId),
    now,
  );
  const steps: WithdrawnStep[] = [];
  for (const replaced of given.steps) {
    const step = accepted.find(({ stepId }) => stepId === replaced.stepId);
    if (step === undefined) return refusedPlan("bake_plan_stale");
    const level = levels.find(
      ({ inventoryItemId }) => inventoryItemId === step.inventoryItemId,
    );
    if (level === undefined) return refusedPlan("bake_level_missing");
    const { before } = replaced;
    const day = level.dayLevels.find(({ weekday }) => weekday === step.weekday);
    const back = before === null ? [] : [{ ...before, weekday: step.weekday }];
    const backPieces = levelOnDate(level.baseLevelPieces, back, step.firstDate);
    if (
      step.kind !== "level" ||
      day?.revision !== replaced.revision ||
      (before !== null &&
        (backPieces !== step.fromValue ||
          before.levelPieces < level.piecesPerGroup ||
          weekdayOf(before.effectiveFrom) !== step.weekday))
    )
      return refusedPlan("bake_plan_stale");
    steps.push({ step, replaced, backPieces });
  }
  const [first, ...others] = steps;
  return first?.step.inventoryItemId === given.inventoryItemId
    ? { ok: true, value: [first, ...others] }
    : refusedPlan("bake_plan_stale");
}

export async function withdrawBakePlanSteps(
  scope: OrganisationExecutionScope,
  given: BakePlanWithdrawInput,
  withdrawnBy: string,
  now: number,
): ReturnType<typeof planStepWithdrawal> {
  const planned = await planStepWithdrawal(scope, given, now);
  if (!planned.ok) return planned;
  const withdrawn = await withdrawLevelSteps(
    scope.database,
    scope.organisationId,
    planned.value,
    withdrawnBy,
    now,
  );
  return withdrawn ? planned : refusedPlan("bake_plan_stale");
}

export async function dismissBakePlanSuggestion(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    request: BakePlanDismissInput;
    dismissedBy: string;
    now: number;
  }>,
): Promise<Result<Readonly<{ until: string }>, BakePlanWriteError>> {
  const { scope, request, now } = input;
  const level = await readBakeStockLevel(
    scope.database,
    scope.organisationId,
    request.inventoryItemId,
    now,
  );
  if (level === null)
    return {
      ok: false,
      error: {
        code: "bake_level_missing",
        message: bakeText("This product has no level."),
      },
    };
  const dismissedDate = localDate(now, request.timeZone);
  await dismissSuggestion(
    scope.database,
    scope.organisationId,
    { ...request, dismissedDate },
    input.dismissedBy,
    now,
  );
  const until = new Date(`${dismissedDate}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + 28);
  return { ok: true, value: { until: until.toISOString().slice(0, 10) } };
}

export async function recordBakePlanPriceStep(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    request: BakePlanPriceStepInput;
    stepId: string;
    acceptedBy: string;
    now: number;
  }>,
): Promise<Result<BakePlanStep, BakePlanWriteError>> {
  const { scope, request, now } = input;
  if (weekdayOf(request.firstDate) !== request.weekday)
    return invalid(bakeText("The first date is not on that weekday."));
  if (request.toMinor <= request.fromMinor)
    return invalid(bakeText("A price step raises the price."));
  const level = await readBakeStockLevel(
    scope.database,
    scope.organisationId,
    request.inventoryItemId,
    now,
  );
  if (level === null)
    return {
      ok: false,
      error: {
        code: "bake_level_missing",
        message: bakeText("This product has no level."),
      },
    };
  const step = await recordPriceStep(scope.database, scope.organisationId, {
    stepId: input.stepId,
    inventoryItemId: request.inventoryItemId,
    productName: level.productName,
    weekday: request.weekday,
    fromValue: request.fromMinor,
    toValue: request.toMinor,
    marginMinor: null,
    firstDate: request.firstDate,
    reason: request.reasonText,
    acceptedBy: input.acceptedBy,
    acceptedAt: now,
  });
  return { ok: true, value: step };
}
