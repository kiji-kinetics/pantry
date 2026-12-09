// The bake plan's reads and writes (Plan 106 phase 2). The Bakes page, the
// agent's tools and the deadline card call these functions; each checks its
// input and returns a Result. The rule itself is `bake-plan.ts`.
import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  BakePlan,
  BakePlanAcceptInput,
  BakePlanDismissInput,
  BakePlanPriceStepInput,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { localDate } from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import { bakePlanOf } from "./bake-plan";
import { readOvenProfiles } from "./oven-time";
import { setWeekdayLevel } from "./levels";
import {
  dismissSuggestion,
  listPlanDismissals,
  listPlanSteps,
  recordPriceStep,
  weekdayOf,
  type BakePlanStep,
} from "./plan-records";
import { readBakeStockLevel, listBakeStockLevels } from "./records";
import { readSellOutFacts, type SellOutBoardError } from "./sell-outs";

/** The steps that the paid-off line reads: the last 16 weeks. */
const STEP_WINDOW_MS = 16 * 7 * 86_400_000;
/** The rule reads the last 4 same weekdays; the product curve, the last 8. */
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

/**
 * The bake plan with the last local date on which the café sold anything,
 * which the deadline card reads to stop for a quiet shop (D11).
 */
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
  const [levels, snapshot, hours, steps, dismissals, ovens] = await Promise.all(
    [
      listBakeStockLevels(db, scope.organisationId, now),
      client.readStockSnapshot(merchantId),
      shopHours.use().readAt(db, scope.organisationId, now),
      listPlanSteps(db, scope.organisationId, now - STEP_WINDOW_MS),
      listPlanDismissals(db, scope.organisationId),
      readOvenProfiles(input.env, db, scope.organisationId),
    ],
  );
  const plan = bakePlanOf({
    now,
    timeZone: input.timeZone,
    merchantId,
    report,
    levels,
    money,
    // Without the snapshot the plan has no shelf life and no price step.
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

// Each refusal of a plan write has its Japanese in `BAKE_TEXTS` (Plan 101).
const bakeText = BAKE_TEXTS.text;

function invalid(message: string): Result<never, BakePlanWriteError> {
  return { ok: false, error: { code: "bake_plan_invalid", message } };
}

/** A step id from the request's idempotency key, so that a repeat writes once. */
export function planStepId(idempotencyKey: string, suffix = ""): string {
  return `step_${idempotencyKey.replace(/[^A-Za-z0-9_-]/gu, "").slice(0, 52)}${suffix}`;
}

/**
 * A person accepts a suggested level: the weekday's level changes from the
 * first date, and the step keeps its receipt. With `lower`, a second product
 * on the same oven gives oven time (D10) in the same answer.
 */
export async function acceptBakePlanStep(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    request: BakePlanAcceptInput;
    stepId: string;
    acceptedBy: string;
    now: number;
  }>,
): Promise<Result<readonly BakePlanStep[], BakePlanWriteError>> {
  const { scope, request, now } = input;
  const changes = [
    { ...request, suffix: "", reasonText: request.reasonText },
    ...(request.lower == null
      ? []
      : [
          {
            ...request,
            ...request.lower,
            suffix: "_lower",
            reasonText: `Gives oven time: ${request.reasonText}`.slice(0, 500),
          },
        ]),
  ];
  const accepted: BakePlanStep[] = [];
  for (const change of changes) {
    const set = await setWeekdayLevel(
      scope.database,
      scope.organisationId,
      {
        stepId: `${input.stepId}${change.suffix}`,
        inventoryItemId: change.inventoryItemId,
        weekday: request.weekday,
        firstDate: request.firstDate,
        timeZone: request.timeZone,
        fromPieces: change.fromPieces,
        toPieces: change.toPieces,
        reasonText: change.reasonText,
      },
      input.acceptedBy,
      now,
    );
    if (!set.ok)
      return {
        ok: false,
        error: {
          code:
            set.error.code === "bake_level_stale"
              ? "bake_plan_stale"
              : "bake_plan_invalid",
          message: set.error.message,
        },
      };
    accepted.push(set.value.step);
  }
  return { ok: true, value: accepted };
}

/** A person dismisses a suggestion; it comes back after 4 more weeks. */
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

/**
 * Keeps the receipt of a price step (D12) after the person opened the
 * Commerce price action; the owner or an admin approves that action on its
 * card. The paid-off line counts the step once the new price holds.
 */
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
