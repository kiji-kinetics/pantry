import type { Env } from "@kiji-kinetics/kernel/env";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { ConnectorEmailRpc } from "../actors/connector/connector-email-actor";
import type { ConnectorWhatsAppRpc } from "../actors/connector/connector-whatsapp-actor";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  findActiveConnectorActorAtScope,
  resolveActiveConnectorActor,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  listEnabledMailboxAccounts,
  type MailboxIngressPolicy,
} from "../data/email-mailbox";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { gmailConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { whatsappConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import {
  newRequestId,
  parseConnectorId,
  type ConnectorId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Variant } from "@kiji-kinetics/type-utils";

export function emailLimitsFromPolicy(
  policy: Variant<MailboxIngressPolicy, "enabled">,
): {
  readonly maxActiveCases: number;
  readonly maxMessagesPerHour: number;
  readonly dailyTokenBudget: number;
  readonly maxMessageBytes: number;
  readonly maxAttachmentBytes: number;
} {
  return {
    maxActiveCases: policy.maxActiveCases,
    maxMessagesPerHour: policy.maxMessagesPerHour,
    dailyTokenBudget: policy.dailyTokenBudget,
    maxMessageBytes: policy.maxMessageBytes,
    maxAttachmentBytes: policy.maxAttachmentBytes,
  };
}

/** The Connector Actor as the Inbox sees it: its placement and its channels. */
export type InboxConnectorActor = PlacedActorRpc &
  ConnectorEmailRpc &
  ConnectorWhatsAppRpc;

export type AgentMailboxConnectorHandle = {
  readonly stub: DurableObjectStub<InboxConnectorActor>;
  readonly identity: {
    readonly organisationId: OrganisationId;
    readonly connectorId: ConnectorId;
  };
};

/** Resolves the active Connector of one mailbox or one WhatsApp number. */
async function activeConnector(
  env: Env,
  organisationId: OrganisationId,
  connectorIdValue: string,
  invalidCode: string,
): Promise<Result<AgentMailboxConnectorHandle, { readonly code: string }>> {
  const connectorId = parseConnectorId(connectorIdValue);
  if (!connectorId.ok) return { ok: false, error: { code: invalidCode } };
  const connector = await resolveActiveConnectorActor<InboxConnectorActor>({
    env: env,
    namespace: env.CONNECTOR,
    organisationId,
    connectorId: connectorId.value,
    now: Date.now(),
  });
  return connector.ok
    ? {
        ok: true,
        value: {
          stub: connector.value,
          identity: { organisationId, connectorId: connectorId.value },
        },
      }
    : { ok: false, error: { code: connector.error.code } };
}

export function agentMailboxConnector(
  env: Env,
  organisationId: OrganisationId,
  integrationAccountId: IntegrationAccountId,
): Promise<Result<AgentMailboxConnectorHandle, { readonly code: string }>> {
  return activeConnector(
    env,
    organisationId,
    gmailConnectorIdValue(integrationAccountId),
    "agent_mailbox_connector_invalid",
  );
}

export function whatsappConnector(
  env: Env,
  organisationId: OrganisationId,
  integrationAccountId: IntegrationAccountId,
): Promise<Result<AgentMailboxConnectorHandle, { readonly code: string }>> {
  return activeConnector(
    env,
    organisationId,
    whatsappConnectorIdValue(integrationAccountId),
    "whatsapp_connector_invalid",
  );
}

/**
 * The active Connector of one mailbox or one WhatsApp number, for a read: it
 * reserves none. Null when there is none, so when no agent ever worked there.
 */
export async function findInboxConnector(
  env: Pick<Env, "CONNECTOR">,
  scope: OrganisationExecutionScope,
  connectorIdValue: string,
): Promise<AgentMailboxConnectorHandle | null> {
  const connectorId = parseConnectorId(connectorIdValue);
  if (!connectorId.ok) return null;
  const stub = await findActiveConnectorActorAtScope<InboxConnectorActor>({
    scope,
    namespace: env.CONNECTOR,
    connectorId: connectorId.value,
  });
  return stub === null
    ? null
    : {
        stub,
        identity: {
          organisationId: scope.organisationId,
          connectorId: connectorId.value,
        },
      };
}

/**
 * Wakes the waiting reply turns of each mailbox whose agent is on, after an
 * owner or admin accepted the terms of the mail model, and changes the card
 * of each wait. A mailbox that cannot be reached runs its turns at their
 * retry times.
 */
export async function wakeMailboxesAfterModelAcceptance(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<void> {
  const accounts = await listEnabledMailboxAccounts({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  await Promise.all(
    accounts.map(async (account) => {
      const connector = await agentMailboxConnector(
        env,
        scope.organisationId,
        account,
      );
      const woken = connector.ok
        ? await connector.value.stub.wakeEmailReplyTurns({
            identity: connector.value.identity,
            now,
          })
        : connector;
      if (!woken.ok)
        traceWarn("inbox.mailbox_wake_failed", {
          requestId: newRequestId(),
          organisationId: scope.organisationId,
          code: woken.error.code,
        });
    }),
  );
}
