import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  readAgentMailboxBinding,
  readEmailMailboxAccount,
  readMailboxIngressPolicy,
  type MailboxIngressPolicy,
} from "../data/email-mailbox";
import type { EmailRuntimeStatus } from "../actors/connector/email";
import type { EmailMailboxAccount } from "@kiji-kinetics/area-inbox-contract/server/connection-parts";
import { gmailConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import {
  resolveIntegrationAccount,
  type IntegrationAccount,
} from "@kiji-kinetics/connections/data/integration-account";
import type { MailboxSetupModel } from "@kiji-kinetics/control-api";
import { readGmailModelState } from "./gmail-model-consent";
import { findInboxConnector } from "./agent-mailbox-connector";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";

/** One connected mailbox: its account, its policy and its agent. */
export type AgentMailboxState = Readonly<{
  mailbox: EmailMailboxAccount;
  account: IntegrationAccount;
  binding: Readonly<{
    mailboxBindingId: string;
    currentRevision: number;
    installationId: string;
    responsePolicy: "cue_routed";
  }> | null;
  policy: MailboxIngressPolicy;
  runtime: AgentMailboxRuntime;
  model: MailboxSetupModel;
}>;

/**
 * The live processing of a mailbox. `none`: no agent ever worked there.
 * `unreachable`: the Connector did not answer, and the mailbox still shows.
 */
type AgentMailboxRuntime =
  | Readonly<{ kind: "read"; status: EmailRuntimeStatus }>
  | Readonly<{ kind: "none" | "unreachable" }>;

/** The state of one mailbox. The Inbox page and the agent's read use it. */
export async function readAgentMailboxState(
  env: Env,
  scope: OrganisationExecutionScope,
  integrationAccountId: IntegrationAccountId,
): Promise<AgentMailboxState | null> {
  const target = {
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
  };
  // The three records are read by the same key and decide nothing together.
  const [mailbox, account, binding] = await Promise.all([
    readEmailMailboxAccount(target),
    resolveIntegrationAccount(target),
    readAgentMailboxBinding(target),
  ]);
  if (!mailbox.ok || !account.ok) return null;
  // The Connector is addressed only for a mailbox that is connected.
  const [policy, runtime, model] = await Promise.all([
    readMailboxIngressPolicy({
      ...target,
      connectedAt: account.value.createdAt,
    }),
    readAgentMailboxRuntime(env, scope, integrationAccountId),
    readGmailModelState({ env, scope, now: Date.now() }),
  ]);
  return {
    mailbox: mailbox.value,
    account: account.value,
    binding: binding.ok
      ? {
          mailboxBindingId: binding.value.binding.mailboxBindingId,
          currentRevision: binding.value.binding.currentRevision,
          installationId: binding.value.currentRevision.installationId,
          responsePolicy: binding.value.currentRevision.responsePolicy,
        }
      : null,
    policy,
    runtime,
    model,
  };
}

/**
 * The message at which the agent paused, when it paused because that message
 * or an attachment of it is too large. A resume can skip only this message.
 */
export function pausedMailboxMessageId({
  processing,
}: Pick<EmailRuntimeStatus, "processing">): string | null {
  if (processing.kind !== "paused") return null;
  const { reason } = processing;
  // The Connector skips a message only for these reasons.
  return reason.kind === "message_too_large" ||
    reason.kind === "attachment_too_large" ||
    reason.kind === "attachment_total_too_large"
    ? reason.providerMessageId
    : null;
}

/** The mailbox as the control API gives it. */
export function agentMailboxWire({
  mailbox,
  account,
  binding,
  policy,
  runtime,
  model,
}: AgentMailboxState): Record<string, unknown> {
  return {
    integration_account_id: account.integrationAccountId,
    environment: mailbox.environment,
    observed_address: mailbox.observedAddress,
    address_observed_at: mailbox.addressObservedAt,
    connection_lifecycle: account.lifecycle.kind,
    binding:
      binding === null
        ? null
        : {
            mailbox_binding_id: binding.mailboxBindingId,
            current_revision: binding.currentRevision,
            installation_id: binding.installationId,
            response_policy: binding.responsePolicy,
          },
    policy,
    runtime: runtime.kind === "read" ? runtimeProjection(runtime.status) : null,
    model: modelProjection(model),
  };
}

/**
 * Whether new mail may go to the workspace's model. New mail waits while an
 * acceptance is needed or Kiji has not reviewed the model.
 */
function modelProjection(model: MailboxSetupModel): Record<string, unknown> {
  switch (model.kind) {
    case "approved":
    case "consent_needed":
      return { kind: model.kind, name: model.review.name };
    case "not_reviewed":
      return { kind: model.kind, name: model.name };
    case "unavailable":
      return { kind: model.kind };
  }
}

async function readAgentMailboxRuntime(
  env: Env,
  scope: OrganisationExecutionScope,
  integrationAccountId: IntegrationAccountId,
): Promise<AgentMailboxRuntime> {
  const connector = await findInboxConnector(
    env,
    scope,
    gmailConnectorIdValue(integrationAccountId),
  );
  if (connector === null) return { kind: "none" };
  const inspected = await connector.stub.inspectEmailRuntime();
  if (!inspected.ok) return { kind: "unreachable" };
  return inspected.value === null
    ? { kind: "none" }
    : { kind: "read", status: inspected.value };
}

function runtimeProjection(
  runtime: EmailRuntimeStatus,
): Record<string, unknown> {
  return {
    policy_version: runtime.policyVersion,
    processing: runtime.processing,
    accepted_history_id: runtime.acceptedHistoryId,
    watch_expires_at: runtime.watchExpiresAt,
    last_evaluation_started_at: runtime.lastEvaluationStartedAt,
    disabled_at: runtime.disabledAt,
    usage: {
      active_cases: runtime.usage.activeCases,
      admitted_last_hour: runtime.usage.admittedLastHour,
      tokens_reserved: runtime.usage.tokens.reserved,
      tokens_consumed: runtime.usage.tokens.consumed,
      next_evaluation_at: runtime.usage.nextEvaluationAt,
    },
  };
}
