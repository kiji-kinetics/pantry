import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type { IntegrationsCommandResult } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { SelectInferenceCommand, OrganisationCodexConnection, OrganisationInferenceSelection } from "@kiji-kinetics/control-api/portal/settings";
import {
  codexConnectionPath,
  inferencePath,
} from "@kiji-kinetics/control/portal/control-paths";
import {
  parseOrganisationCodexConnectionResponse,
  parseOrganisationInferenceSelectionResponse,
} from "@kiji-kinetics/control-api/portal/codex";

export function codexAuthorizationResult(raw: unknown): IntegrationsCommandResult {
  const connection = parseOrganisationCodexConnectionResponse(raw);
  if (connection.kind !== "authorizing") {
    throw new Error("OpenAI authorization did not return a pending sign-in.");
  }
  return {
    kind: "authorization",
    authorizationUrl: connection.attempt.verificationUrl,
  };
}

export function isOrganisationApiKeyInferenceCommand(
  command: SelectInferenceCommand,
): command is Extract<SelectInferenceCommand, { readonly apiKey: string }> {
  return (
    command.selection.kind === "organisation_openai_api_key" ||
    command.selection.kind === "organisation_anthropic_api_key" ||
    command.selection.kind === "organisation_google_api_key"
  );
}

export async function fetchOrganisationCodexConnection(
  organisationId: string,
): Promise<OrganisationCodexConnection> {
  return parseOrganisationCodexConnectionResponse(
    await controlRead(codexConnectionPath(organisationId)),
  );
}

export async function fetchCodexUsagePercent(
  organisationId: string,
): Promise<number | null> {
  const connection = await fetchOrganisationCodexConnection(organisationId);
  if (connection.kind !== "connected" && connection.kind !== "action_required")
    return null;
  if (connection.allowance.kind !== "available") return null;
  return Math.round(
    Math.max(0, Math.min(100, connection.allowance.usedPercent)),
  );
}

export async function fetchOrganisationInferenceSelection(
  organisationId: string,
): Promise<OrganisationInferenceSelection> {
  return parseOrganisationInferenceSelectionResponse(
    await controlRead(inferencePath(organisationId)),
  );
}
