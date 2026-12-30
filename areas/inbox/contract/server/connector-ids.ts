import type { Result } from "@kiji-kinetics/kernel/result";
import { parseConnectorId, type ConnectorId } from "@kiji-kinetics/kernel/ids";

export function gmailConnectorIdValue(integrationAccountId: string): string {
  return `connector_gmail_${integrationAccountId}`;
}

export function whatsappConnectorIdValue(integrationAccountId: string): string {
  return `connector_whatsapp_${integrationAccountId}`;
}

export function gmailConnectorId(
  integrationAccountId: string,
): Result<
  ConnectorId,
  { readonly code: "invalid_field"; readonly field: string }
> {
  const parsed = parseConnectorId(gmailConnectorIdValue(integrationAccountId));
  return parsed.ok
    ? parsed
    : {
        ok: false,
        error: { code: "invalid_field", field: "integrationAccountId" },
      };
}
