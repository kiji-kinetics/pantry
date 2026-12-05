// The deadline card (Plan 106 D11). A product whose dough is made the day
// before has a decide-by time (D8). A line on the Bakes page reaches the
// owner only if the owner opens the page in time, so Pantry also posts the
// suggestion of tomorrow in the operations channel, 2 hours before the
// deadline and inside the shop hours of that day. One alarm of the
// Organisation's BakePlanActor runs it; an Organisation with no decide-by
// time, no shop hours or no sale in the last 7 days has no alarm. The card is
// a notice with an "Open Bakes" link: a person accepts on the Bakes page, or
// asks Sous Chef in the card's thread. No agent turn takes part.
import { deliverOperationsCard } from "@kiji-kinetics/actor-runtime/actors/operations-channel";
import {
  localDate,
  localMidnight,
  shiftDate,
} from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import {
  shopHoursOn,
  type ShopHours,
} from "@kiji-kinetics/contract-schema/shop-hours";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { BakePlan } from "@kiji-kinetics/kitchen-control-api";
import { readOperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { BakeStockLevelInput } from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { setBakeStockLevel } from "./levels";
import { readBakePlan, readBakePlanFacts } from "./plan-commands";
import { listBakeStockLevels } from "./records";

/** The card goes 2 hours before the deadline. */
const LEAD_MS = 2 * 60 * 60_000;
/** The last card of a day goes 15 minutes before the shop closes. */
const BEFORE_CLOSE_MS = 15 * 60_000;
/** An alarm that runs a little early or late still sends its card. */
const SLACK_MS = 5 * 60_000;
/** A shop with no sale in this many days gets no card. */
const QUIET_DAYS = 7;

/** The call of the Organisation's deadline Actor that this module makes. */
export interface BakePlanAlarmRpc {
  arm(input: Readonly<{ organisationId: string }>): Promise<void>;
}

/** The delivery ids of the card, which the Slack delivery gives a button. */
const BAKE_PLAN_CARD_PREFIX = "bake_plan_notice_";

/**
 * When the card of a sale date goes out: 2 hours before its deadline, on the
 * day before the sale date, moved into that day's open hours. Null when the
 * shop is closed that day or the time has passed.
 */
function cardTimeOf(
  hours: ShopHours,
  saleDate: string,
  decideByMinute: number,
): number | null {
  const zone = hours.timeZone;
  const deadline = localMidnight(saleDate, zone) + decideByMinute * 60_000;
  const day = shiftDate(saleDate, -1);
  const open = shopHoursOn(hours, day);
  if (open.closed) return null;
  const opens = localMidnight(day, zone) + open.opensAtMinute * 60_000;
  const closes =
    localMidnight(day, zone) + open.closesAtMinute * 60_000 - BEFORE_CLOSE_MS;
  const at = Math.min(Math.max(deadline - LEAD_MS, opens), closes);
  return at < opens || at >= deadline ? null : at;
}

/** The next card time after `after` among the levels with a deadline. */
export function nextCardTime(
  hours: ShopHours,
  decideByMinutes: readonly number[],
  after: number,
): number | null {
  const today = localDate(after, hours.timeZone);
  let next: number | null = null;
  for (const minute of new Set(decideByMinutes))
    for (let offset = 0; offset <= 8; offset += 1) {
      const at = cardTimeOf(hours, shiftDate(today, offset), minute);
      if (at !== null && at > after && (next === null || at < next)) next = at;
    }
  return next;
}

/** The text of one card: the deadline, then one line for each product. */
function deadlineCardText(plan: BakePlan, rows: BakePlan["rows"]): string {
  const first = rows[0]?.decideBy;
  const head =
    first === null || first === undefined
      ? "Bake plan."
      : `Decide by ${first.time} on ${first.date} for the bake plan of ${plan.date}.`;
  const lines = rows.flatMap((row) => {
    const suggestion = row.suggestion;
    if (suggestion === null) return [];
    return suggestion.kind === "level"
      ? [`${row.productName}: ${suggestion.reasonText}`]
      : [
          `${row.productName}: price ${suggestion.action.fromMinor} → ${suggestion.action.toMinor} ${suggestion.action.currency}. ${suggestion.reasonText}`,
        ];
  });
  return [
    head,
    ...lines,
    "Accept or keep each one on the Bakes page, or ask Sous Chef in this thread.",
  ]
    .join("\n")
    .slice(0, 2_900);
}

/**
 * The alarm's work: post the cards that are due now, and give the next card
 * time, or null when the alarm must stop. A run that finds nothing to say
 * writes nothing.
 */
export async function runDeadlineCards(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<number | null> {
  const hours = await shopHours
    .use()
    .readAt(scope.database, scope.organisationId, now);
  if (hours === null) return null;
  const levels = await listBakeStockLevels(
    scope.database,
    scope.organisationId,
    now,
  );
  const minutes = levels.flatMap((level) =>
    level.decideByMinute === null ? [] : [level.decideByMinute],
  );
  if (minutes.length === 0) return null;
  const tomorrow = shiftDate(localDate(now, hours.timeZone), 1);
  const due = [...new Set(minutes)].filter((minute) => {
    const at = cardTimeOf(hours, tomorrow, minute);
    return at !== null && at <= now + SLACK_MS;
  });
  if (due.length > 0) {
    const read = await readBakePlanFacts({
      env,
      scope,
      actor: "platform",
      timeZone: hours.timeZone,
      now,
    });
    if (!read.ok) return nextCardTime(hours, minutes, now + SLACK_MS);
    const { plan, lastSaleDate } = read.value;
    if (
      lastSaleDate === null ||
      lastSaleDate < shiftDate(localDate(now, hours.timeZone), -QUIET_DAYS)
    )
      return null;
    const destination = await readOperationsDestination(
      scope.database,
      scope.organisationId,
    );
    for (const minute of due) {
      const rows = plan.rows.filter(
        (row) =>
          row.suggestion !== null &&
          row.decideBy !== null &&
          !row.decideBy.passed &&
          levels.find((level) => level.inventoryItemId === row.inventoryItemId)
            ?.decideByMinute === minute,
      );
      if (rows.length === 0 || !destination.ok) continue;
      const deliveryId = `${BAKE_PLAN_CARD_PREFIX}${plan.date}_${minute}`;
      await deliverOperationsCard(
        env,
        scope,
        destination.value,
        {
          deliveryId,
          bindingId: `bake_plan_binding_${scope.organisationId}`,
          caseId: `bake_plan_case_${plan.date}_${minute}`,
          caseRevision: 1,
          text: deadlineCardText(plan, rows),
          idempotencyKey: `bake_plan:${deliveryId}`,
          trace: "kitchen.bake_plan_deadline",
        },
        now,
      );
    }
  }
  return nextCardTime(hours, minutes, now + SLACK_MS);
}

/**
 * Arms the Organisation's deadline alarm after a level with a deadline is
 * saved or the bake plan is read. The Actor writes only when the alarm time
 * changes.
 */
async function armDeadlineCards(
  env: Env,
  organisationId: string,
): Promise<void> {
  const namespace = env.BAKE_PLAN;
  if (namespace === undefined) return;
  await namespace
    .get(namespace.idFromName(organisationId))
    .arm({ organisationId });
}

/** The bake plan for the Bakes page; a plan with a deadline arms the card. */
export async function readBakePlanForPage(
  input: Parameters<typeof readBakePlan>[0],
): ReturnType<typeof readBakePlan> {
  const plan = await readBakePlan(input);
  if (plan.ok && plan.value.rows.some((row) => row.decideBy !== null))
    await armDeadlineCards(input.env, input.scope.organisationId);
  return plan;
}

/** A person saves a level; a level with a deadline arms the card. */
export async function saveBakeStockLevel(
  env: Env,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: BakeStockLevelInput,
  setBy: string,
  now: number,
): ReturnType<typeof setBakeStockLevel> {
  const set = await setBakeStockLevel(db, organisationId, input, setBy, now);
  if (set.ok && set.value.level.decideByMinute !== null)
    await armDeadlineCards(env, organisationId);
  return set;
}
