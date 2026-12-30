import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { EmailWatchReconciliationRun } from "@kiji-kinetics/area-organisation-contract/server/organisation-services";

export function prepareEmailWatchReconciliationRun(
  db: OrganisationDatabase,
  input: EmailWatchReconciliationRun,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO onboarding_reconciliation_run (
       reconciliation_run_id, organisation_id, environment, subject_kind,
       lifecycle, repair_count, reason_code, started_at, completed_at
     ) VALUES (?, ?, ?, 'email_watches', ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.reconciliationRunId,
      input.organisationId,
      input.environment,
      input.lifecycle,
      input.repairCount,
      input.reasonCode,
      input.now,
      input.now,
    );
}
