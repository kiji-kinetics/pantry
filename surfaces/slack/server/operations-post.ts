import { SLACK_NO_LINK_PREVIEW } from "./messages";
import { isRecord } from "@kiji-kinetics/std";

import { resolveActiveSlackOrganisationCredential } from "@kiji-kinetics/authority/credential-vault/index";
import { resolveActiveSlackDestinationConnection } from "@kiji-kinetics/authority/slack/installation-store";
import { resolveConfiguredSlackInstallationIdentity } from "@kiji-kinetics/connections/slack/installation-identity";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  IntegrationAccountId,
  OrganisationId,
  WorkspaceId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { readOperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";

/**
 * A post of Pantry's own fixed text that no Case writes: an operator notice
 * of WhatsApp, a question of Books for a missing receipt. It goes to the
 * operations channel of the Organisation, or to the app's direct message of
 * one member, with the bot token of the Organisation's Slack account.
 */

type OperationsChannelError =
  /** The Organisation chose no operations channel. */
  | "destination_unselected"
  /** The read of the channel failed now. */
  | "destination_unavailable"
  | "destination_invalid"
  | "destination_credential_unavailable";

/** The bot token and the operations channel of an Organisation. */
export async function resolveOperationsChannel(
  env: Env,
  database: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<
  Result<
    Readonly<{ token: string; workspaceId: string; channelId: string }>,
    OperationsChannelError
  >
> {
  const destination = await readOperationsDestination(database, organisationId);
  if (!destination.ok)
    return {
      ok: false,
      error:
        destination.error === "operations_destination_missing"
          ? "destination_unselected"
          : destination.error === "operations_destination_unavailable"
            ? "destination_unavailable"
            : "destination_invalid",
    };
  const installationIdentity = resolveConfiguredSlackInstallationIdentity({
    deploymentProfile: env.PANTRY_DEPLOYMENT_PROFILE,
    appId: env.SLACK_APP_ID,
  });
  if (!installationIdentity.ok)
    return { ok: false, error: "destination_invalid" };
  const { workspaceId, channelId } = destination.value;
  const connection = await resolveActiveSlackDestinationConnection(env, {
    environment: installationIdentity.value.environment,
    appId: installationIdentity.value.appId,
    organisationId,
    workspaceId,
    channelId,
  });
  if (!connection.ok)
    return { ok: false, error: "destination_credential_unavailable" };
  const token = await organisationBotToken(env, {
    organisationId,
    integrationAccountId: connection.value.integrationAccountId,
    workspaceId,
  });
  return token === null
    ? { ok: false, error: "destination_credential_unavailable" }
    : { ok: true, value: { token, workspaceId, channelId } };
}

/** The bot token of one Slack account of the Organisation, or null. */
export async function organisationBotToken(
  env: Env,
  account: Readonly<{
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
    workspaceId: WorkspaceId;
  }>,
): Promise<string | null> {
  const installationIdentity = resolveConfiguredSlackInstallationIdentity({
    deploymentProfile: env.PANTRY_DEPLOYMENT_PROFILE,
    appId: env.SLACK_APP_ID,
  });
  if (!installationIdentity.ok) return null;
  const token = await resolveActiveSlackOrganisationCredential({
    env,
    keys: env,
    installationIdentity: installationIdentity.value,
    ...account,
  });
  return token.ok && token.value.kind === "bearer" ? token.value.value : null;
}

/**
 * Posts one text message. A user id as the channel posts to the app's
 * direct message with that person (`chat:write`). With `clientMessageId`,
 * Slack keeps one message for a repeated post. The answer is the timestamp
 * of the message, or Slack's reason.
 */
export async function postSlackText(
  input: Readonly<{
    token: string;
    channelId: string;
    text: string;
    clientMessageId?: string;
    fetcher?: typeof fetch;
  }>,
): Promise<Result<string, string>> {
  try {
    const response = await (input.fetcher ?? runtimeFetch)(
      "https://slack.com/api/chat.postMessage",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.token}`,
          "content-type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          channel: input.channelId,
          text: input.text,
          ...(input.clientMessageId === undefined
            ? {}
            : { client_msg_id: input.clientMessageId }),
          ...SLACK_NO_LINK_PREVIEW,
        }),
      },
    );
    if (!response.ok)
      return { ok: false, error: `slack_http_${response.status}` };
    const body: unknown = await response.json();
    if (!isRecord(body)) return { ok: false, error: "slack_response_invalid" };
    if (body.ok === true)
      return { ok: true, value: typeof body.ts === "string" ? body.ts : "" };
    return {
      ok: false,
      error: typeof body.error === "string" ? body.error : "slack_refused",
    };
  } catch {
    return { ok: false, error: "slack_unavailable" };
  }
}
