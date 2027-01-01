import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  OrganisationAccess,
  OrganisationAdmissionAction,
  OrganisationUserAuthority,
} from "@kiji-kinetics/tenancy/organisation-access/access";
import type {
  ConnectorId,
  PrincipalId,
  RequestAuthority,
} from "@kiji-kinetics/contracts";

import {
  inboxSubjectReads,
  workflowSubjectReads,
} from "../access-control/subject-reads";
import {
  parseConnectorId,
  parseIntegrationAccountId,
  parsePersonId,
  parseOrganisationId,
  type ConnectorId as LocalConnectorId,
  type IntegrationAccountId,
  type PersonId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  assertNever,
  hasExactKeys,
  isPositiveInteger,
  isRecord,
} from "@kiji-kinetics/std";

type RawRecord = Record<string, unknown>;

type RequestAuthorityBoundaryError =
  | { readonly code: "invalid_input"; readonly field: string }
  | { readonly code: "missing_field"; readonly field: string }
  | { readonly code: "invalid_field"; readonly field: string };

type RequestAuthorityProjection = {
  readonly requestAuthority: RequestAuthority;
};

export type LiveRequestAuthorityValidationError =
  | { readonly code: "request_authority_inactive"; readonly detail: string }
  | { readonly code: "request_authority_unavailable"; readonly detail: string };

type SlackAuthorityInput = {
  readonly organisationId: OrganisationId;
  readonly requesterPersonId: PrincipalId;
  readonly membershipRevision: number;
  readonly role: string;
  readonly connectorId: ConnectorId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly conversationId: string;
};

type WorkflowAuthorityInput = {
  readonly organisationId: OrganisationId;
  readonly workflowId: string;
  readonly workflowRevision: number;
};

type ControlAuthorityInput = {
  readonly organisationId: OrganisationId;
  readonly requesterPersonId: PrincipalId;
  readonly userId: string;
  readonly membershipRevision: number;
  readonly role: string;
};

type AgentMailboxAuthorityInput = {
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly mailboxBindingId: string;
  readonly bindingRevision: number;
  readonly mailboxPolicyVersion: number;
};

type WhatsAppSupportAuthorityInput = {
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly supportBindingId: string;
  readonly bindingRevision: number;
  readonly ingressPolicyVersion: number;
};

export function parseStoredRequestAuthority(
  raw: unknown,
): Result<RequestAuthorityProjection, RequestAuthorityBoundaryError> {
  const record = readRecord(raw, "requestAuthority");
  if (!record.ok) return record;
  const kind = readNonEmptyString(record.value.kind, "requestAuthority.kind");
  if (!kind.ok) return kind;
  switch (kind.value) {
    case "direct_conversation":
      return parseStoredConversationAuthority(
        record.value,
        "direct_conversation",
      );
    case "shared_conversation":
      return parseStoredConversationAuthority(
        record.value,
        "shared_conversation",
      );
    case "workflow":
      return parseStoredWorkflowAuthority(record.value);
    case "agent_mailbox":
      return parseStoredAgentMailboxAuthority(record.value);
    case "whatsapp_support":
      return parseStoredWhatsAppSupportAuthority(record.value);
    case "control":
      return parseStoredControlAuthority(record.value);
    default:
      return {
        ok: false,
        error: { code: "invalid_field", field: "requestAuthority.kind" },
      };
  }
}

function parseStoredConversationAuthority(
  record: RawRecord,
  kind: "direct_conversation" | "shared_conversation",
): Result<RequestAuthorityProjection, RequestAuthorityBoundaryError> {
  const organisationId = readOrganisationId(
    record.organisationId,
    "requestAuthority.organisationId",
  );
  const requesterPersonId = readPersonId(
    record.requesterPersonId,
    "requestAuthority.requesterPersonId",
  );
  const membershipRevision = readPositiveRevision(
    record.membershipRevision,
    "requestAuthority.membershipRevision",
  );
  const role = readNonEmptyString(record.role, "requestAuthority.role");
  const connectorId = readConnectorId(
    record.connectorId,
    "requestAuthority.connectorId",
  );
  const integrationAccountId = readIntegrationAccountId(
    record.integrationAccountId,
    "requestAuthority.integrationAccountId",
  );
  const conversationId = readNonEmptyString(
    record.conversationId,
    "requestAuthority.conversationId",
  );
  if (!organisationId.ok) return organisationId;
  if (!requesterPersonId.ok) return requesterPersonId;
  if (!membershipRevision.ok) return membershipRevision;
  if (!role.ok) return role;
  if (!connectorId.ok) return connectorId;
  if (!integrationAccountId.ok) return integrationAccountId;
  if (!conversationId.ok) return conversationId;
  const input: SlackAuthorityInput = {
    organisationId: organisationId.value,
    requesterPersonId: requesterPersonId.value,
    membershipRevision: membershipRevision.value,
    role: role.value,
    connectorId: connectorId.value,
    integrationAccountId: integrationAccountId.value,
    conversationId: conversationId.value,
  };
  return {
    ok: true,
    value:
      kind === "direct_conversation"
        ? buildDirectSlackAuthority(input)
        : buildSharedSlackAuthority(input),
  };
}

function parseStoredWorkflowAuthority(
  record: RawRecord,
): Result<RequestAuthorityProjection, RequestAuthorityBoundaryError> {
  if (
    !hasExactKeys(record, [
      "kind",
      "organisationId",
      "workflowId",
      "workflowRevision",
    ])
  ) {
    return {
      ok: false,
      error: { code: "invalid_field", field: "requestAuthority" },
    };
  }
  const organisationId = readOrganisationId(
    record.organisationId,
    "requestAuthority.organisationId",
  );
  const workflowId = readNonEmptyString(
    record.workflowId,
    "requestAuthority.workflowId",
  );
  const workflowRevision = readPositiveRevision(
    record.workflowRevision,
    "requestAuthority.workflowRevision",
  );
  if (!organisationId.ok) return organisationId;
  if (!workflowId.ok) return workflowId;
  if (!workflowRevision.ok) return workflowRevision;
  return {
    ok: true,
    value: buildWorkflowAuthority({
      organisationId: organisationId.value,
      workflowId: workflowId.value,
      workflowRevision: workflowRevision.value,
    }),
  };
}

function parseStoredAgentMailboxAuthority(
  record: RawRecord,
): Result<RequestAuthorityProjection, RequestAuthorityBoundaryError> {
  if (
    !hasExactKeys(record, [
      "kind",
      "organisationId",
      "integrationAccountId",
      "mailboxBindingId",
      "bindingRevision",
      "mailboxPolicyVersion",
    ])
  ) {
    return {
      ok: false,
      error: { code: "invalid_field", field: "requestAuthority" },
    };
  }
  const organisationId = readOrganisationId(
    record.organisationId,
    "requestAuthority.organisationId",
  );
  const integrationAccountId = readIntegrationAccountId(
    record.integrationAccountId,
    "requestAuthority.integrationAccountId",
  );
  const mailboxBindingId = readNonEmptyString(
    record.mailboxBindingId,
    "requestAuthority.mailboxBindingId",
  );
  const bindingRevision = readPositiveRevision(
    record.bindingRevision,
    "requestAuthority.bindingRevision",
  );
  const mailboxPolicyVersion = readPositiveRevision(
    record.mailboxPolicyVersion,
    "requestAuthority.mailboxPolicyVersion",
  );
  if (!organisationId.ok) return organisationId;
  if (!integrationAccountId.ok) return integrationAccountId;
  if (!mailboxBindingId.ok) return mailboxBindingId;
  if (!bindingRevision.ok) return bindingRevision;
  if (!mailboxPolicyVersion.ok) return mailboxPolicyVersion;
  return {
    ok: true,
    value: buildAgentMailboxAuthority({
      organisationId: organisationId.value,
      integrationAccountId: integrationAccountId.value,
      mailboxBindingId: mailboxBindingId.value,
      bindingRevision: bindingRevision.value,
      mailboxPolicyVersion: mailboxPolicyVersion.value,
    }),
  };
}

function parseStoredWhatsAppSupportAuthority(
  record: RawRecord,
): Result<RequestAuthorityProjection, RequestAuthorityBoundaryError> {
  if (
    !hasExactKeys(record, [
      "kind",
      "organisationId",
      "integrationAccountId",
      "supportBindingId",
      "bindingRevision",
      "ingressPolicyVersion",
    ])
  ) {
    return {
      ok: false,
      error: { code: "invalid_field", field: "requestAuthority" },
    };
  }
  const organisationId = readOrganisationId(
    record.organisationId,
    "requestAuthority.organisationId",
  );
  const integrationAccountId = readIntegrationAccountId(
    record.integrationAccountId,
    "requestAuthority.integrationAccountId",
  );
  const supportBindingId = readNonEmptyString(
    record.supportBindingId,
    "requestAuthority.supportBindingId",
  );
  const bindingRevision = readPositiveRevision(
    record.bindingRevision,
    "requestAuthority.bindingRevision",
  );
  const ingressPolicyVersion = readPositiveRevision(
    record.ingressPolicyVersion,
    "requestAuthority.ingressPolicyVersion",
  );
  if (!organisationId.ok) return organisationId;
  if (!integrationAccountId.ok) return integrationAccountId;
  if (!supportBindingId.ok) return supportBindingId;
  if (!bindingRevision.ok) return bindingRevision;
  if (!ingressPolicyVersion.ok) return ingressPolicyVersion;
  return {
    ok: true,
    value: buildWhatsAppSupportAuthority({
      organisationId: organisationId.value,
      integrationAccountId: integrationAccountId.value,
      supportBindingId: supportBindingId.value,
      bindingRevision: bindingRevision.value,
      ingressPolicyVersion: ingressPolicyVersion.value,
    }),
  };
}

function parseStoredControlAuthority(
  record: RawRecord,
): Result<RequestAuthorityProjection, RequestAuthorityBoundaryError> {
  const organisationId = readOrganisationId(
    record.organisationId,
    "requestAuthority.organisationId",
  );
  const requesterPersonId = readPersonId(
    record.requesterPersonId,
    "requestAuthority.requesterPersonId",
  );
  const userId = readScopedIdentifier(record.userId, "requestAuthority.userId");
  const membershipRevision = readPositiveRevision(
    record.membershipRevision,
    "requestAuthority.membershipRevision",
  );
  const role = readNonEmptyString(record.role, "requestAuthority.role");
  if (!organisationId.ok) return organisationId;
  if (!requesterPersonId.ok) return requesterPersonId;
  if (!userId.ok) return userId;
  if (!membershipRevision.ok) return membershipRevision;
  if (!role.ok) return role;
  return {
    ok: true,
    value: buildControlAuthority({
      organisationId: organisationId.value,
      requesterPersonId: requesterPersonId.value,
      userId: userId.value,
      membershipRevision: membershipRevision.value,
      role: role.value,
    }),
  };
}

export function buildDirectSlackAuthority(
  input: SlackAuthorityInput,
): RequestAuthorityProjection {
  const requestAuthority: RequestAuthority = {
    kind: "direct_conversation",
    organisationId: input.organisationId,
    requesterPersonId: input.requesterPersonId,
    membershipRevision: input.membershipRevision,
    role: input.role,
    connectorId: input.connectorId,
    integrationAccountId: input.integrationAccountId,
    conversationId: input.conversationId,
  };

  return { requestAuthority };
}

export function buildSharedSlackAuthority(
  input: SlackAuthorityInput,
): RequestAuthorityProjection {
  const requestAuthority: RequestAuthority = {
    kind: "shared_conversation",
    organisationId: input.organisationId,
    requesterPersonId: input.requesterPersonId,
    membershipRevision: input.membershipRevision,
    role: input.role,
    connectorId: input.connectorId,
    integrationAccountId: input.integrationAccountId,
    conversationId: input.conversationId,
  };

  return { requestAuthority };
}

export function buildWorkflowAuthority(
  input: WorkflowAuthorityInput,
): Readonly<{ requestAuthority: Variant<RequestAuthority, "workflow"> }> {
  const requestAuthority: Variant<RequestAuthority, "workflow"> = {
    kind: "workflow",
    organisationId: input.organisationId,
    workflowId: input.workflowId,
    workflowRevision: input.workflowRevision,
  };
  return { requestAuthority };
}

export function buildControlAuthority(input: ControlAuthorityInput): Readonly<{
  readonly requestAuthority: Variant<RequestAuthority, "control">;
}> {
  const requestAuthority: Variant<RequestAuthority, "control"> = {
    kind: "control",
    organisationId: input.organisationId,
    requesterPersonId: input.requesterPersonId,
    userId: input.userId,
    membershipRevision: input.membershipRevision,
    role: input.role,
  };
  return { requestAuthority };
}

export function buildAgentMailboxAuthority(
  input: AgentMailboxAuthorityInput,
): Readonly<{ requestAuthority: Variant<RequestAuthority, "agent_mailbox"> }> {
  const requestAuthority: Variant<RequestAuthority, "agent_mailbox"> = {
    kind: "agent_mailbox",
    organisationId: input.organisationId,
    integrationAccountId: input.integrationAccountId,
    mailboxBindingId: input.mailboxBindingId,
    bindingRevision: input.bindingRevision,
    mailboxPolicyVersion: input.mailboxPolicyVersion,
  };
  return { requestAuthority };
}

export function buildWhatsAppSupportAuthority(
  input: WhatsAppSupportAuthorityInput,
): RequestAuthorityProjection {
  const requestAuthority: RequestAuthority = {
    kind: "whatsapp_support",
    organisationId: input.organisationId,
    integrationAccountId: input.integrationAccountId,
    supportBindingId: input.supportBindingId,
    bindingRevision: input.bindingRevision,
    ingressPolicyVersion: input.ingressPolicyVersion,
  };
  return { requestAuthority };
}

export async function validateLiveRequestAuthority(
  input: Readonly<{
    readonly db: OrganisationDatabase;
    readonly authority: RequestAuthority;
    readonly accountAccess: OrganisationAccess;
    readonly userAuthority: OrganisationUserAuthority;
    readonly action: OrganisationAdmissionAction;
  }>,
): Promise<Result<null, LiveRequestAuthorityValidationError>> {
  const [account, native] = await Promise.all([
    input.accountAccess.checkAuthority({
      authority: input.authority,
      userAuthority: input.userAuthority,
      action: input.action,
    }),
    validateNativeRequestAuthority(input),
  ]);
  if (!account.ok) {
    return {
      ok: false,
      error: {
        code:
          account.error.code === "authority_unavailable"
            ? "request_authority_unavailable"
            : "request_authority_inactive",
        detail: account.error.code,
      },
    };
  }
  return native;
}

export async function validateLiveAutomationAuthority(
  input: Readonly<{
    db: OrganisationDatabase;
    authority: Variant<
      RequestAuthority,
      "workflow" | "agent_mailbox" | "whatsapp_support"
    >;
    accountAccess: OrganisationAccess;
    action: OrganisationAdmissionAction;
  }>,
): Promise<Result<null, LiveRequestAuthorityValidationError>> {
  const [account, native] = await Promise.all([
    input.accountAccess.checkAutomation({
      authority: input.authority,
      action: input.action,
    }),
    validateNativeRequestAuthority(input),
  ]);
  if (!account.ok) {
    return {
      ok: false,
      error: {
        code:
          account.error.code === "authority_unavailable"
            ? "request_authority_unavailable"
            : "request_authority_inactive",
        detail: account.error.code,
      },
    };
  }
  return native;
}

export async function validateNativeRequestAuthority(
  input: Readonly<{
    readonly db: OrganisationDatabase;
    readonly authority: RequestAuthority;
  }>,
): Promise<Result<null, LiveRequestAuthorityValidationError>> {
  try {
    const active = await liveRequestAuthorityIsActive(
      input.db,
      input.authority,
    );
    return active
      ? { ok: true, value: null }
      : {
          ok: false,
          error: {
            code: "request_authority_inactive",
            detail: input.authority.kind,
          },
        };
  } catch {
    return {
      ok: false,
      error: {
        code: "request_authority_unavailable",
        detail: input.authority.kind,
      },
    };
  }
}

export async function refreshSlackRequestAuthority(
  db: OrganisationDatabase,
  authority: Variant<
    RequestAuthority,
    "direct_conversation" | "shared_conversation"
  >,
): Promise<Variant<
  RequestAuthority,
  "direct_conversation" | "shared_conversation"
> | null> {
  const row = await db
    .prepare(
      `SELECT membership.role AS role,
              onboarding.configuration_version AS revision
       FROM integration_account AS account
       JOIN organisation_onboarding AS onboarding
         ON onboarding.organisation_id = account.organisation_id
        AND onboarding.environment = account.environment
       JOIN service_role_grant AS membership
         ON membership.organisation_id = account.organisation_id
        AND membership.person_id = ?
       WHERE account.organisation_id = ?
         AND account.integration_account_id = ?
         AND membership.status = 'active'
       LIMIT 1`,
    )
    .bind(
      authority.requesterPersonId,
      authority.organisationId,
      authority.integrationAccountId,
    )
    .first<{ readonly role: unknown; readonly revision: unknown }>();
  if (
    row === null ||
    typeof row.role !== "string" ||
    !isPositiveInteger(row.revision)
  )
    return null;
  const refreshed = {
    ...authority,
    role: row.role,
    membershipRevision: row.revision,
  };
  return (await liveSlackAuthorityIsActive(db, refreshed)) ? refreshed : null;
}

async function liveRequestAuthorityIsActive(
  db: OrganisationDatabase,
  authority: RequestAuthority,
): Promise<boolean> {
  switch (authority.kind) {
    case "direct_conversation":
    case "shared_conversation":
      return liveSlackAuthorityIsActive(db, authority);
    case "control":
      return liveControlAuthorityIsActive(db, authority);
    case "workflow":
      return liveWorkflowAuthorityIsActive(db, authority);
    case "agent_mailbox":
      return inboxSubjectReads.use().agentMailboxAuthorityIsLive(db, authority);
    case "whatsapp_support":
      return inboxSubjectReads
        .use()
        .whatsAppSupportAuthorityIsLive(db, authority);
    default:
      return assertNever(authority, "unhandled request authority branch");
  }
}

async function liveSlackAuthorityIsActive(
  db: OrganisationDatabase,
  authority: Variant<
    RequestAuthority,
    "direct_conversation" | "shared_conversation"
  >,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS present
       FROM organisation AS organisation
       JOIN integration_account AS account
         ON account.organisation_id = organisation.organisation_id
        AND account.integration_account_id = ?
       JOIN provider_connection AS connection
         ON connection.provider_connection_id = account.provider_connection_id
        AND connection.organisation_id = account.organisation_id
        AND connection.provider = account.provider
        AND connection.environment = account.environment
       JOIN provider_credential_generation AS generation
         ON generation.provider_connection_id = connection.provider_connection_id
        AND generation.credential_generation = connection.credential_generation
        AND generation.organisation_id = connection.organisation_id
        AND generation.provider = connection.provider
        AND generation.environment = connection.environment
        AND generation.credential_ref = connection.credential_ref
       JOIN organisation_onboarding AS onboarding
         ON onboarding.organisation_id = account.organisation_id
        AND onboarding.environment = account.environment
       JOIN service_role_grant AS membership
         ON membership.organisation_id = organisation.organisation_id
        AND membership.person_id = ?
       WHERE organisation.organisation_id = ?
         AND organisation.status = 'active'
         AND account.provider = 'slack'
         AND account.lifecycle = 'active'
         AND connection.lifecycle = 'active'
         AND generation.lifecycle = 'active'
         AND membership.status = 'active'
         AND membership.role = ?
         AND onboarding.configuration_version = ?
         AND ? = 'connector_slack_' || account.integration_account_id
       LIMIT 1`,
    )
    .bind(
      authority.integrationAccountId,
      authority.requesterPersonId,
      authority.organisationId,
      authority.role,
      authority.membershipRevision,
      authority.connectorId,
    )
    .first<{ readonly present: 1 }>();
  return row?.present === 1;
}

async function liveControlAuthorityIsActive(
  db: OrganisationDatabase,
  authority: Variant<RequestAuthority, "control">,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS present
       FROM organisation AS organisation
       JOIN service_role_grant AS membership
         ON membership.organisation_id = organisation.organisation_id
       JOIN organisation_onboarding AS onboarding
         ON onboarding.organisation_id = organisation.organisation_id
       WHERE organisation.organisation_id = ?
         AND organisation.status = 'active'
         AND membership.user_id = ?
         AND membership.person_id = ?
         AND membership.status = 'active'
         AND membership.role = ?
         AND onboarding.lifecycle = 'active'
         AND onboarding.configuration_version = ?
         AND onboarding.configuration_version = (
           SELECT MAX(current_onboarding.configuration_version)
             FROM organisation_onboarding AS current_onboarding
            WHERE current_onboarding.organisation_id = organisation.organisation_id
         )
       LIMIT 1`,
    )
    .bind(
      authority.organisationId,
      authority.userId,
      authority.requesterPersonId,
      authority.role,
      authority.membershipRevision,
    )
    .first<{ readonly present: 1 }>();
  return row?.present === 1;
}

async function liveWorkflowAuthorityIsActive(
  db: OrganisationDatabase,
  authority: Variant<RequestAuthority, "workflow">,
): Promise<boolean> {
  const reads = workflowSubjectReads.use();
  return (
    (await reads.cueSubscriptionAuthorityIsLive(db, authority)) ||
    reads.scheduleBindingAuthorityIsLive(db, authority)
  );
}

function readRecord(
  raw: unknown,
  field: string,
): Result<RawRecord, RequestAuthorityBoundaryError> {
  if (!isRecord(raw)) {
    return { ok: false, error: { code: "invalid_input", field } };
  }

  return { ok: true, value: raw };
}

function readNonEmptyString(
  raw: unknown,
  field: string,
): Result<string, RequestAuthorityBoundaryError> {
  if (raw === undefined) {
    return { ok: false, error: { code: "missing_field", field } };
  }
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, error: { code: "invalid_field", field } };
  }

  return { ok: true, value: raw.trim() };
}

function readPositiveRevision(
  raw: unknown,
  field: string,
): Result<number, RequestAuthorityBoundaryError> {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw <= 0) {
    return { ok: false, error: { code: "invalid_field", field } };
  }

  return { ok: true, value: raw };
}

function readOrganisationId(
  raw: unknown,
  field: string,
): Result<OrganisationId, RequestAuthorityBoundaryError> {
  const value = readNonEmptyString(raw, field);

  if (!value.ok) return value;

  const parsed = parseOrganisationId(value.value);
  return parsed.ok
    ? parsed
    : { ok: false, error: { code: "invalid_field", field } };
}

function readPersonId(
  raw: unknown,
  field: string,
): Result<PersonId, RequestAuthorityBoundaryError> {
  const value = readNonEmptyString(raw, field);

  if (!value.ok) return value;

  const parsed = parsePersonId(value.value);
  return parsed.ok
    ? parsed
    : { ok: false, error: { code: "invalid_field", field } };
}

function readConnectorId(
  raw: unknown,
  field: string,
): Result<LocalConnectorId, RequestAuthorityBoundaryError> {
  const value = readNonEmptyString(raw, field);

  if (!value.ok) return value;

  const parsed = parseConnectorId(value.value);
  return parsed.ok
    ? parsed
    : { ok: false, error: { code: "invalid_field", field } };
}

function readIntegrationAccountId(
  raw: unknown,
  field: string,
): Result<IntegrationAccountId, RequestAuthorityBoundaryError> {
  const value = readNonEmptyString(raw, field);

  if (!value.ok) return value;

  const parsed = parseIntegrationAccountId(value.value);
  return parsed.ok
    ? parsed
    : { ok: false, error: { code: "invalid_field", field } };
}

function readScopedIdentifier(
  raw: unknown,
  field: string,
): Result<string, RequestAuthorityBoundaryError> {
  const value = readNonEmptyString(raw, field);

  if (!value.ok) return value;

  const parsed = parseUserId(value.value);
  return parsed.ok
    ? parsed
    : { ok: false, error: { code: "invalid_field", field } };
}
