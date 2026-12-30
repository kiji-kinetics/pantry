import type { ProviderWorkReads } from "@kiji-kinetics/actor-runtime/data/provider-work-reads";

export const PROVIDER_WORK_READS: ProviderWorkReads = {
  pendingOperation: (db, organisationId) =>
    db
      .prepare(
        `SELECT attempt_id AS operationId FROM provider_connection_attempt
    WHERE organisation_id = ? AND lifecycle IN ('callback_received', 'provisioning')
    UNION ALL SELECT cleanup_id AS operationId FROM provider_account_cleanup
    WHERE organisation_id = ? AND lifecycle = 'running_provider_cleanup' LIMIT 1`,
      )
      .bind(organisationId, organisationId)
      .first<{ operationId: string }>(),
  unresolved: async (db, organisationId) =>
    (await db
      .prepare(
        `SELECT 1 FROM provider_account_cleanup
    WHERE organisation_id = ? AND lifecycle NOT IN ('completed', 'manual_action_required')
    UNION ALL SELECT 1 FROM provider_connection_attempt
    WHERE organisation_id = ? AND lifecycle IN ('callback_received', 'provisioning') LIMIT 1`,
      )
      .bind(organisationId, organisationId)
      .first()) !== null,
};

export const PROVIDER_WORK_FREEZE_HOLDS = [
  `EXISTS (SELECT 1 FROM provider_connection_attempt attempt
    WHERE attempt.organisation_id = organisation_placement.organisation_id
      AND attempt.lifecycle IN ('callback_received', 'provisioning'))`,
  `EXISTS (SELECT 1 FROM provider_account_cleanup cleanup
    WHERE cleanup.organisation_id = organisation_placement.organisation_id
      AND cleanup.lifecycle = 'running_provider_cleanup')`,
] as const;
