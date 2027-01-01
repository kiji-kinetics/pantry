import {
  readAgentOperations,
  type AgentOperationInput,
  type AgentOperationsSnapshot,
} from "@kiji-kinetics/agent/data/agent-operations";
import { opaqueSubjectReference } from "@kiji-kinetics/authority/access-control/references";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { listAccessGrants } from "@kiji-kinetics/authority/data/access-grants";
import { readOrganisationCapabilityPolicies } from "@kiji-kinetics/authority/data/capability-policy";
import type { CapabilityMode } from "@kiji-kinetics/contracts";
import {
  MAILBOX_SETUP_REQUIREMENTS,
  type MailboxSetupAgent,
  type MailboxSetupPlan,
  type MailboxSetupRequirementId,
} from "@kiji-kinetics/control-api";
import type { AccessChangeRequest } from "@kiji-kinetics/control-api/portal/access-changes";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  channelAgents,
  chosenChannelAgent,
  type ChannelAgent,
} from "../channel-agent";
import {
  readAgentMailboxBinding,
  readEmailMailboxAccount,
} from "../data/email-mailbox";
import { readGmailModelState } from "./gmail-model-consent";

const MAIL_AGENT = {
  displayName: "Mail assistant",
  role: "mail_assistant",
  purpose: "Reads the mail of a connected mailbox and prepares replies.",
  instructions:
    "You answer the email of this workspace. Read the thread and what the " +
    "workspace knows about its sender. Write a short, plain reply that " +
    "answers what was asked. When you are not sure, or the reply commits " +
    "the business to something, leave the reply for a person to approve.",
} as const;

const MAIL_AREA = {
  name: "Mail",
  purpose: "Mail that agents read and answer.",
} as const;

const REVIEWER_ROLES = ["owner", "admin"] as const;

const MAIL_RIGHTS = [
  { capabilityId: CAPABILITY_KEYS.emailReplyPropose, serves: "reply_drafts" },
  { capabilityId: CAPABILITY_KEYS.contextCaseRead, serves: "agent_context" },
  { capabilityId: CAPABILITY_KEYS.emailMailboxRead, serves: "review" },
] as const;

type MailRight = (typeof MAIL_RIGHTS)[number];

export type MailboxBindingRef = Readonly<{
  mailboxBindingId: string;
  revision: number;
}>;

type MailAgentStep = Readonly<{
  record: "area" | "agent_definition" | "installation";
  operation: AgentOperationInput;
}>;

export type MailboxSetup = Readonly<{
  plan: MailboxSetupPlan;
  agentBefore: string | null;
  agentStep: MailAgentStep | null;
  installationId: string | null;
  binding: MailboxBindingRef | null;
  rightsToAllow: readonly Readonly<{
    capabilityId: MailRight["capabilityId"];
    before: CapabilityMode | null;
  }>[];
  agentReadsContext: boolean;
  rolesWithoutMail: readonly (typeof REVIEWER_ROLES)[number][];
}>;

type MailboxSetupError =
  | "agent_mailbox_not_connected"
  | "mailbox_setup_agent_unavailable"
  | "mailbox_setup_unavailable";

export async function readMailboxSetup(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    integrationAccountId: IntegrationAccountId;
    agent: string | null;
    now: number;
  }>,
): Promise<Result<MailboxSetup, MailboxSetupError>> {
  const { scope, integrationAccountId } = input;
  const { organisationId } = scope;
  const target = { db: scope.database, organisationId, integrationAccountId };
  const [mailbox, bound, shop, policies, grants, model] = await Promise.all([
    readEmailMailboxAccount(target),
    readAgentMailboxBinding(target),
    readAgentOperations(scope.database, organisationId),
    readOrganisationCapabilityPolicies(target),
    listAccessGrants({ ...target, lifecycle: "active" }),
    readGmailModelState(input),
  ]);
  if (!mailbox.ok) return { ok: false, error: "agent_mailbox_not_connected" };
  if (!policies.ok || !grants.ok)
    return { ok: false, error: "mailbox_setup_unavailable" };

  const agents = channelAgents(shop);
  const current = bound.ok
    ? (agents.find(
        ({ installation }) =>
          installation?.installationId ===
          bound.value.currentRevision.installationId,
      ) ?? null)
    : null;
  const agent =
    input.agent === null
      ? (current ?? agents[0] ?? null)
      : chosenChannelAgent(agents, input.agent);
  if (agent === null && input.agent !== null)
    return { ok: false, error: "mailbox_setup_agent_unavailable" };
  const assigned = agent !== null && agent === current;
  const binding =
    bound.ok && assigned
      ? {
          mailboxBindingId: bound.value.binding.mailboxBindingId,
          revision: bound.value.binding.currentRevision,
        }
      : null;

  const rightsToAllow = MAIL_RIGHTS.map(({ capabilityId }) => ({
    capabilityId,
    before:
      policies.value.find((policy) => policy.capabilityId === capabilityId)
        ?.mode ?? null,
  })).filter(({ before }) => before !== "enabled");
  const agentReadsContext =
    binding !== null &&
    grants.value.some((grant) =>
      readsContext(grant, integrationAccountId, binding),
    );
  const rolesWithoutMail = REVIEWER_ROLES.filter(
    (role) =>
      !grants.value.some((grant) =>
        readsMailbox(grant, integrationAccountId, role),
      ),
  );

  const missing = new Set<MailboxSetupRequirementId>(
    MAIL_RIGHTS.filter(({ capabilityId }) =>
      rightsToAllow.some((right) => right.capabilityId === capabilityId),
    ).map(({ serves }) => serves),
  );
  if (!assigned) missing.add("agent");
  if (!agentReadsContext) missing.add("agent_context");
  if (rolesWithoutMail.length > 0) missing.add("review");
  if (model.kind !== "approved") missing.add("model");

  return {
    ok: true,
    value: {
      plan: {
        agent: agentView(agent, assigned),
        requirements: MAILBOX_SETUP_REQUIREMENTS.map((id) => ({
          id,
          state: missing.has(id) ? "missing" : "met",
        })),
        model,
      },
      agentBefore: current?.definition.displayName ?? null,
      agentStep: agentStep(shop, agent),
      installationId: agent?.installation?.installationId ?? null,
      binding,
      rightsToAllow,
      agentReadsContext,
      rolesWithoutMail,
    },
  };
}

export async function missingMailboxAccess(
  {
    rightsToAllow,
    agentReadsContext,
    rolesWithoutMail,
  }: Pick<
    MailboxSetup,
    "rightsToAllow" | "agentReadsContext" | "rolesWithoutMail"
  >,
  { organisationId }: Pick<OrganisationExecutionScope, "organisationId">,
  integrationAccountId: IntegrationAccountId,
  { mailboxBindingId, revision }: MailboxBindingRef,
): Promise<readonly AccessChangeRequest[]> {
  const requests: AccessChangeRequest[] = rightsToAllow.map(
    ({ capabilityId }) => ({ kind: "mode", capabilityId, mode: "enabled" }),
  );
  if (!agentReadsContext)
    requests.push({
      kind: "grant",
      capabilityId: CAPABILITY_KEYS.contextCaseRead,
      holder: {
        subjectRefId: await opaqueSubjectReference(organisationId, {
          kind: "agent_mailbox",
          firstId: integrationAccountId,
          secondId: mailboxBindingId,
          revision,
        }),
        revision,
      },
    });
  for (const role of rolesWithoutMail)
    requests.push({
      kind: "grant",
      capabilityId: CAPABILITY_KEYS.emailMailboxRead,
      holder: { role },
      target: {
        kind: "provider_resource",
        integrationRef: `integration:${integrationAccountId}`,
        resourceRef: `provider_resource:${EMAIL_MAILBOX_RESOURCE_SCOPE}`,
      },
    });
  return requests;
}

function readsContext(
  { subject, target }: AccessGrant,
  integrationAccountId: IntegrationAccountId,
  binding: MailboxBindingRef,
): boolean {
  return (
    subject.kind === "agent_mailbox" &&
    subject.integrationAccountId === integrationAccountId &&
    subject.mailboxBindingId === binding.mailboxBindingId &&
    subject.bindingRevision === binding.revision &&
    target.kind === "platform_capability" &&
    target.capabilityId === CAPABILITY_KEYS.contextCaseRead &&
    target.capabilityVersion === 1
  );
}

function readsMailbox(
  { subject, target }: AccessGrant,
  integrationAccountId: IntegrationAccountId,
  role: string,
): boolean {
  return (
    subject.kind === "organisation_role" &&
    subject.role === role &&
    target.kind === "provider_resource" &&
    target.capabilityId === CAPABILITY_KEYS.emailMailboxRead &&
    target.capabilityVersion === 1 &&
    target.integrationAccountId === integrationAccountId &&
    target.resourceScope === EMAIL_MAILBOX_RESOURCE_SCOPE
  );
}

function agentView(
  agent: ChannelAgent | null,
  assigned: boolean,
): MailboxSetupAgent {
  if (agent === null)
    return { agentId: null, name: MAIL_AGENT.displayName, state: "absent" };
  const { definition, installation } = agent;
  return installation === null
    ? {
        agentId: definition.agentDefinitionId,
        name: definition.displayName,
        state: "inactive",
      }
    : {
        agentId: installation.installationId,
        name: definition.displayName,
        state: assigned ? "assigned" : "ready",
      };
}

function agentStep(
  { areas }: AgentOperationsSnapshot,
  agent: ChannelAgent | null,
): MailAgentStep | null {
  if (agent === null)
    return {
      record: "agent_definition",
      operation: {
        kind: "create_agent_definition",
        ...MAIL_AGENT,
        requestedCapabilities: [],
        skillRefs: [],
      },
    };
  if (agent.installation !== null) return null;
  const area = areas.find(({ lifecycle }) => lifecycle === "active");
  if (area === undefined)
    return { record: "area", operation: { kind: "create_area", ...MAIL_AREA } };
  const { agentDefinitionId, currentRevision, purpose } = agent.definition;
  return {
    record: "installation",
    operation: {
      kind: "install_agent",
      agentDefinitionId,
      definitionRevision: currentRevision.revision,
      areaId: area.areaId,
      responsibility: purpose,
      scopeIds: [],
      policyRevision: 1,
      grantedCapabilities: [],
    },
  };
}
