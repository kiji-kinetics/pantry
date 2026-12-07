import type { CredentialAccountRecord, CredentialInventory } from "@kiji-kinetics/control-api/portal/credential-inventory";

/**
 * The providers that take a supplied replacement secret. Refactor 19 removed
 * the last ones (Shopify, Airtable and Notion), so no account offers it.
 */
const SUPPLIED_SECRET_PROVIDERS: readonly string[] = [];

/** Supplying a replacement secret is only offered for API-key connections. */
export function credentialRotationSupported(
  record: CredentialAccountRecord,
): boolean {
  return (
    SUPPLIED_SECRET_PROVIDERS.includes(record.provider) &&
    record.connection.authMode === "api_key"
  );
}

export function findCredentialAccountRecord(
  inventory: CredentialInventory | null | undefined,
  integrationAccountId: string,
): CredentialAccountRecord | null {
  if (inventory === null || inventory === undefined) return null;
  return (
    inventory.accounts.find(
      matchesCredentialAccount.bind(null, integrationAccountId),
    ) ?? null
  );
}

function matchesCredentialAccount(
  integrationAccountId: string,
  record: CredentialAccountRecord,
): boolean {
  return record.integrationAccountId === integrationAccountId;
}
