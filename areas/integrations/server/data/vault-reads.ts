import type { IntegrationCredentialReads } from "@kiji-kinetics/authority/credential-vault/integration-reads";

// The reads of the Integrations records that the Vault makes before it gives
// a secret or raises an alert (Refactor 17). The Worker registers them
// (`worker-ports.ts`). Each one is one D1 read and writes nothing.

export const INTEGRATION_CREDENTIAL_READS: IntegrationCredentialReads = {
  async accountRemovalCleanupHoldsHandle(db, cleanup) {
    const active = await db
      .prepare(
        `SELECT cleanup.cleanup_id AS cleanupId
       FROM provider_account_cleanup AS cleanup
       WHERE cleanup.cleanup_id = ?
         AND cleanup.organisation_id = ?
         AND cleanup.integration_account_id = ?
         AND cleanup.provider = ?
         AND cleanup.environment = ?
         AND cleanup.provider_account_id = ?
         AND cleanup.provider_connection_id = ?
         AND cleanup.lifecycle IN (
           'pending_provider_cleanup', 'running_provider_cleanup', 'retry_scheduled'
         )
         AND EXISTS (
           SELECT 1
           FROM json_each(cleanup.credential_handles)
           WHERE json_each.value = ?
         )
       LIMIT 1`,
      )
      .bind(
        cleanup.cleanupId,
        cleanup.organisationId,
        cleanup.integrationAccountId,
        cleanup.provider,
        cleanup.environment,
        cleanup.providerAccountId,
        cleanup.providerConnectionId,
        cleanup.handle,
      )
      .first<{ readonly cleanupId: unknown }>();
    return active?.cleanupId === cleanup.cleanupId;
  },
};
