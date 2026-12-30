import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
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
  listDays: number;
  oldDays: number;
  changedAt: number;
}>;

export function chatHistoryRule(
  retention: ChatRetention | null,
): ChatHistoryRule | null {
  return retention === null
    ? null
    : { listDays: retention.listDays, oldDays: retention.oldDays };
}

const CHAT_RETENTION_BOUNDS = Object.freeze({
  minListDays: 1,
  minOldDays: 7,
  maxDays: 3650,
});

type RetentionRow = {
  list_days: unknown;
  old_days: unknown;
  changed_at: unknown;
};

export async function readOrganisationChatRetention(
  databases: Readonly<{
    directory: Pick<GlobalDatabase, "prepare">;
    organisation: Pick<OrganisationDatabase, "prepare">;
  }>,
  organisationId: OrganisationId,
): Promise<ChatRetention | null> {
  const organisation = await databases.organisation
    .prepare(
      "SELECT plan, plan_changed_at FROM organisation WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ plan: unknown; plan_changed_at: unknown }>();
  if (organisation === null || typeof organisation.plan !== "string")
    return null;
  const row = await databases.directory
    .prepare(
      "SELECT list_days, old_days, changed_at FROM plan_chat_retention WHERE plan_id = ?",
    )
    .bind(organisation.plan)
    .first<RetentionRow>();
  if (row === null) return null;
  const retention = parseRetentionRow(row);
  const movedAt = organisation.plan_changed_at;
  return typeof movedAt === "number" && movedAt > retention.changedAt
    ? { ...retention, changedAt: movedAt }
    : retention;
}

export type PlanChatRetention = Readonly<{
  plan: OrganisationPlan;
  retention: ChatRetention | null;
}>;

export async function listPlanChatRetention(
  globalDatabase: Pick<GlobalDatabase, "prepare">,
): Promise<readonly PlanChatRetention[]> {
  const rows = await globalDatabase
    .prepare(
      "SELECT plan_id, list_days, old_days, changed_at FROM plan_chat_retention",
    )
    .all<RetentionRow & { plan_id: unknown }>();
  const byPlan = new Map<unknown, ChatRetention>();
  for (const row of rows.results)
    byPlan.set(row.plan_id, parseRetentionRow(row));
  return organisationPlans().map((plan) => ({
    plan,
    retention: byPlan.get(plan.id) ?? null,
  }));
}

type ChatRetentionChange = Readonly<{
  planId: OrganisationPlanId;
  periods: ChatHistoryRule | null;
}>;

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
    Object.keys(periods).length !== 2 ||
    !withinDays(periods.listDays, CHAT_RETENTION_BOUNDS.minListDays) ||
    !withinDays(periods.oldDays, CHAT_RETENTION_BOUNDS.minOldDays)
  )
    return null;
  return {
    planId: plan.id,
    periods: { listDays: periods.listDays, oldDays: periods.oldDays },
  };
}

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
        `INSERT INTO plan_chat_retention (plan_id, list_days, old_days, changed_at, changed_by_user_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (plan_id) DO UPDATE SET list_days = excluded.list_days,
           old_days = excluded.old_days, changed_at = excluded.changed_at,
           changed_by_user_id = excluded.changed_by_user_id
         WHERE list_days <> excluded.list_days OR old_days <> excluded.old_days`,
      )
      .bind(
        change.planId,
        change.periods.listDays,
        change.periods.oldDays,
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
    !isPositiveInteger(row.changed_at)
  )
    throw new Error("chat_retention_invalid");
  return {
    listDays: row.list_days,
    oldDays: row.old_days,
    changedAt: row.changed_at,
  };
}
