/**
 * How long a Portal chat with no message stays (Plan 112). Kiji staff set
 * it for each plan through the operator route; it is data in the global
 * database (`plan_chat_retention`), not code, so a change needs no release.
 * A plan with no row keeps each chat.
 */
import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api";
import type { ChatHistoryRule } from "@kiji-kinetics/control-api/portal/chat";
import { isPositiveInteger, isRecord } from "@kiji-kinetics/std";
import {
  organisationPlans,
  parseOrganisationPlan,
  type OrganisationPlan,
  type OrganisationPlanId,
} from "./plans";

export type ChatRetention = Readonly<{
  /** Days with no message before a chat leaves the chat list. */
  listDays: number;
  /** Days as an old chat, with its date, before it is hidden or deleted. */
  oldDays: number;
  /**
   * Days that a chat stays hidden before the delete (Plan 112 phase 5), or
   * null when the rule deletes the chat at the end of its old days.
   */
  hiddenDays: number | null;
  /**
   * The last change of the rule, or the last move of the Organisation to
   * this plan when it is later (Plan 112 phase 4). A change gives each chat
   * at least `oldDays` of notice, so no chat goes in the first `oldDays`
   * after a change.
   */
  changedAt: number;
}>;

/**
 * The periods of a rule, as the chat list, Settings › Billing, the agent and
 * the operator route show them; null when the plan keeps each chat.
 */
export function chatHistoryRule(
  retention: ChatRetention | null,
): ChatHistoryRule | null {
  if (retention === null) return null;
  const periods = { listDays: retention.listDays, oldDays: retention.oldDays };
  return retention.hiddenDays === null
    ? periods
    : { ...periods, hiddenDays: retention.hiddenDays };
}

/** The bounds of a setting: one week of notice at least, ten years at most. */
const CHAT_RETENTION_BOUNDS = Object.freeze({
  minListDays: 1,
  minOldDays: 7,
  minHiddenDays: 1,
  maxDays: 3650,
});

function isPeriodKey(key: string): boolean {
  return key === "listDays" || key === "oldDays" || key === "hiddenDays";
}

type RetentionRow = {
  list_days: unknown;
  old_days: unknown;
  hidden_days: unknown;
  changed_at: unknown;
};

/** The rule of the plan of one Organisation, or null when it keeps each chat. */
export async function readOrganisationChatRetention(
  globalDatabase: Pick<GlobalDatabase, "prepare">,
  organisationId: OrganisationId,
): Promise<ChatRetention | null> {
  const row = await globalDatabase
    .prepare(
      `SELECT r.list_days, r.old_days, r.hidden_days,
         MAX(r.changed_at, COALESCE(o.plan_changed_at, 0)) AS changed_at
       FROM organisation o JOIN plan_chat_retention r ON r.plan_id = o.plan
       WHERE o.organisation_id = ?`,
    )
    .bind(organisationId)
    .first<RetentionRow>();
  return row === null ? null : parseRetentionRow(row);
}

export type PlanChatRetention = Readonly<{
  plan: OrganisationPlan;
  retention: ChatRetention | null;
}>;

/** The rule of each plan of the catalog. */
export async function listPlanChatRetention(
  globalDatabase: Pick<GlobalDatabase, "prepare">,
): Promise<readonly PlanChatRetention[]> {
  const rows = await globalDatabase
    .prepare(
      "SELECT plan_id, list_days, old_days, hidden_days, changed_at FROM plan_chat_retention",
    )
    .all<RetentionRow & { plan_id: unknown }>();
  const byPlan = new Map<unknown, ChatRetention>();
  for (const row of rows.results) byPlan.set(row.plan_id, parseRetentionRow(row));
  return organisationPlans().map((plan) => ({
    plan,
    retention: byPlan.get(plan.id) ?? null,
  }));
}

type ChatRetentionChange = Readonly<{
  planId: OrganisationPlanId;
  /** Null keeps each chat of the plan. */
  periods: Readonly<{
    listDays: number;
    oldDays: number;
    hiddenDays: number | null;
  }> | null;
}>;

/** A change from the operator route, or null for a request out of bounds. */
export function parseChatRetentionChange(
  raw: unknown,
): ChatRetentionChange | null {
  if (!isRecord(raw) || Object.keys(raw).length !== 2) return null;
  const plan = parseOrganisationPlan(raw.planId);
  if (plan === null || !("periods" in raw)) return null;
  if (raw.periods === null) return { planId: plan.id, periods: null };
  const periods = raw.periods;
  if (
    !isRecord(periods) ||
    !Object.keys(periods).every(isPeriodKey) ||
    !withinDays(periods.listDays, CHAT_RETENTION_BOUNDS.minListDays) ||
    !withinDays(periods.oldDays, CHAT_RETENTION_BOUNDS.minOldDays)
  )
    return null;
  const hiddenDays = periods.hiddenDays ?? null;
  if (
    hiddenDays !== null &&
    !withinDays(hiddenDays, CHAT_RETENTION_BOUNDS.minHiddenDays)
  )
    return null;
  return {
    planId: plan.id,
    periods: {
      listDays: periods.listDays,
      oldDays: periods.oldDays,
      hiddenDays,
    },
  };
}

/**
 * Applies one change. A request that names the stored periods writes
 * nothing, so it does not start a new notice period.
 */
export async function changePlanChatRetention(
  globalDatabase: Pick<GlobalDatabase, "prepare">,
  input: Readonly<{
    change: ChatRetentionChange;
    userId: UserId;
    now: number;
  }>,
): Promise<PlanChatRetention> {
  const { change } = input;
  if (change.periods === null)
    await globalDatabase
      .prepare("DELETE FROM plan_chat_retention WHERE plan_id = ?")
      .bind(change.planId)
      .run();
  else
    await globalDatabase
      .prepare(
        `INSERT INTO plan_chat_retention (plan_id, list_days, old_days, hidden_days, changed_at, changed_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (plan_id) DO UPDATE SET list_days = excluded.list_days,
           old_days = excluded.old_days, hidden_days = excluded.hidden_days,
           changed_at = excluded.changed_at,
           changed_by_user_id = excluded.changed_by_user_id
         WHERE list_days <> excluded.list_days OR old_days <> excluded.old_days
           OR hidden_days IS NOT excluded.hidden_days`,
      )
      .bind(
        change.planId,
        change.periods.listDays,
        change.periods.oldDays,
        change.periods.hiddenDays,
        input.now,
        input.userId,
      )
      .run();
  const current = (await listPlanChatRetention(globalDatabase)).find(
    (entry) => entry.plan.id === change.planId,
  );
  if (current === undefined) throw new Error("chat_retention_plan_unknown");
  return current;
}

function withinDays(raw: unknown, min: number): raw is number {
  return (
    isPositiveInteger(raw) && raw >= min && raw <= CHAT_RETENTION_BOUNDS.maxDays
  );
}

function parseRetentionRow(row: RetentionRow): ChatRetention {
  if (
    !isPositiveInteger(row.list_days) ||
    !isPositiveInteger(row.old_days) ||
    (row.hidden_days !== null && !isPositiveInteger(row.hidden_days)) ||
    !isPositiveInteger(row.changed_at)
  )
    throw new Error("chat_retention_invalid");
  return {
    listDays: row.list_days,
    oldDays: row.old_days,
    hiddenDays: row.hidden_days,
    changedAt: row.changed_at,
  };
}
