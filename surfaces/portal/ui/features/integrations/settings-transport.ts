import {
  controlRead,
  lastControlRead,
  controlMutation,
  controlSecretMutation,
} from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { accountInvitationHref } from "@kiji-kinetics/area-organisation/ui/pages/account-invitation-link";
import { mailboxTurnOnInput } from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/model";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { IntegrationDetailReadContext, IntegrationDetailRouteData, IntegrationsCommand, IntegrationsCommandResult, IntegrationsRouteData, WorkspaceSettingsCommand, WorkspaceSettingsRouteData, WorkspaceSettingsCommandResult } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { OrganisationCodexConnection, OrganisationInferenceSelection } from "@kiji-kinetics/control-api/portal/settings";
import {
  codexConnectionPath,
  commerceSystemPath,
  inferencePath,
  organisationRecordPath,
} from "@kiji-kinetics/control/portal/control-paths";
import { parseWhatsAppSurface, type WhatsAppSurface } from "@kiji-kinetics/control-api/portal/whatsapp";
import { whatsappAccountRevokePath, whatsappAccountsPath, whatsappSettingsInput } from "@kiji-kinetics/area-inbox-contract/ui/whatsapp";
import {
  assertNever,
  isNonEmptyString,
  isRecord,
} from "@kiji-kinetics/std";
import { codexAuthorizationResult, fetchOrganisationCodexConnection, fetchOrganisationInferenceSelection, isOrganisationApiKeyInferenceCommand } from "./codex-transport";
import { parseOrganisationCodexConnectionResponse, parseOrganisationInferenceSelectionResponse } from "@kiji-kinetics/control-api/portal/codex";
import {
  agentMailboxPath,
  emailOperationalPath,
  emailReplyPath,
  fetchAgentMailboxSurface,
} from "./mailbox-transport";
import { setupFormDefaults } from "../../portal-projection";
import {
  beginExistingProviderConnection,
  beginProviderConnection,
  bindSetupChannel,
  fetchCommerceSystem,
  fetchOrganisationInvitations,
  fetchOrganisationMembers,
  fetchOrganisationSnapshot,
  fetchSlackDestinations,
  fetchSlackRouting,
  fetchSupportDiagnostics,
  queueCommerceSystemSync,
} from "../../portal-reads";
import {
  parseCommerceSystemResponse,
  parseOrganisationSnapshot,
} from "@kiji-kinetics/control-api/portal/portal-reads";
import type {
  CommerceSystemView,
  OrganisationSnapshot,
} from "@kiji-kinetics/control-api/portal/portal-types";
import type { Provider } from "../../portal-types";

const ACCOUNT_OPERATIONS = {
  disable_account: "integration_account.disable",
  set_default_account: "integration_account.default_set",
  refresh_account_resources: "integration_account.resources_refresh",
  remove_account: "integration_account.remove",
  reconnect_mailbox: "agent_mailbox.reconnect",
  disable_mailbox: "agent_mailbox.turn_off",
  disable_whatsapp: "whatsapp_account.turn_off",
} as const;

export async function readIntegrationsOverview(
  organisationId: string,
): Promise<IntegrationsRouteData> {
  const [snapshot, commerceSystem, codexConnection, inferenceSelection] =
    await Promise.all([
      fetchOrganisationSnapshot(organisationId),
      fetchCommerceSystem(organisationId),
      fetchOrganisationCodexConnection(organisationId),
      fetchOrganisationInferenceSelection(organisationId),
    ]);
  return integrationsOverviewData(
    snapshot,
    commerceSystem,
    codexConnection,
    inferenceSelection,
  );
}

export function lastIntegrationsOverview(
  organisationId: string,
): IntegrationsRouteData | null {
  const snapshot = lastControlRead(organisationRecordPath(organisationId));
  const commerceSystem = lastControlRead(commerceSystemPath(organisationId));
  const codexConnection = lastControlRead(codexConnectionPath(organisationId));
  const inferenceSelection = lastControlRead(inferencePath(organisationId));
  if (
    snapshot === undefined ||
    commerceSystem === undefined ||
    codexConnection === undefined ||
    inferenceSelection === undefined
  )
    return null;
  try {
    return integrationsOverviewData(
      parseOrganisationSnapshot(snapshot, portalLanguage()),
      parseCommerceSystemResponse(commerceSystem, portalLanguage()),
      parseOrganisationCodexConnectionResponse(codexConnection),
      parseOrganisationInferenceSelectionResponse(inferenceSelection),
    );
  } catch {
    return null;
  }
}

function integrationsOverviewData(
  snapshot: OrganisationSnapshot,
  commerceSystem: CommerceSystemView | null,
  codexConnection: OrganisationCodexConnection,
  inferenceSelection: OrganisationInferenceSelection,
): IntegrationsRouteData {
  return {
    commerceSystem,
    commerceSyncProblem: null,
    codexConnection,
    inferenceSelection,
    accounts: snapshot.accounts,
    supportReference: snapshot.supportReference,
    whatsappApplicationConfigured: null,
    setupDefaults: setupFormDefaults(
      snapshot.setupSelection,
      snapshot.accounts,
    ),
    readiness: snapshot.readiness,
    activation: snapshot.activation,
    firstTask: snapshot.firstTask,
    organisationIsActive: snapshot.organisation.lifecycle === "active",
    configurationVersion: snapshot.configurationVersion,
  };
}

export async function readIntegrationDetail(
  organisationId: string,
  context: IntegrationDetailReadContext,
): Promise<IntegrationDetailRouteData> {
  const supportDiagnostics = readOptionalSupportDiagnostics(
    organisationId,
    context.supportReference,
  );
  switch (context.integrationId) {
    case "slack": {
      const [support, destinations, slackRouting] = await Promise.all([
        supportDiagnostics,
        fetchSlackDestinations(organisationId, context.accounts),
        fetchSlackRouting(organisationId),
      ]);
      return {
        ...emptyIntegrationDetailRouteData(support),
        destinations,
        slackRouting,
      };
    }
    case "gmail": {
      const [support, mailboxSurface] = await Promise.all([
        supportDiagnostics,
        fetchAgentMailboxSurface(
          organisationId,
          context.accounts,
          context.organisationIsActive,
        ),
      ]);
      return {
        ...emptyIntegrationDetailRouteData(support),
        agentMailboxes: mailboxSurface.agentMailboxes,
        emailReplies: mailboxSurface.emailReplies,
        emailOperational: mailboxSurface.emailOperational,
        mailboxInstallations: mailboxSurface.mailboxInstallations,
      };
    }
    case "whatsapp": {
      const [support, whatsapp] = await Promise.all([
        supportDiagnostics,
        fetchWhatsAppSurface(organisationId),
      ]);
      return {
        ...emptyIntegrationDetailRouteData(support),
        whatsapp,
      };
    }
    case "google_drive":
    case "square":
    case "codex":
    case "typesafe":
    case "onepassword":
    case "commerce":
      return emptyIntegrationDetailRouteData(await supportDiagnostics);
    default:
      return assertNever(context.integrationId, "Unexpected portal state");
  }
}

async function readOptionalSupportDiagnostics(
  organisationId: string,
  supportReference: string | null,
): Promise<IntegrationDetailRouteData["supportDiagnostics"]> {
  if (supportReference === null) return null;
  try {
    return await fetchSupportDiagnostics(organisationId, supportReference);
  } catch {
    return null;
  }
}

function emptyIntegrationDetailRouteData(
  supportDiagnostics: IntegrationDetailRouteData["supportDiagnostics"],
): IntegrationDetailRouteData {
  return {
    destinations: [],
    slackRouting: [],
    supportDiagnostics,
    agentMailboxes: [],
    emailReplies: [],
    emailOperational: [],
    mailboxInstallations: [],
    whatsapp: {
      applicationConfigured: false,
      accounts: [],
      replies: [],
    },
  };
}

export async function readWorkspaceSettingsRoute(
  organisationId: string,
): Promise<WorkspaceSettingsRouteData> {
  const [snapshot, members, invitations] = await Promise.all([
    fetchOrganisationSnapshot(organisationId),
    fetchOrganisationMembers(organisationId),
    fetchOrganisationInvitations(organisationId),
  ]);
  return {
    members,
    invitations,
    lifecycle: snapshot.organisation.lifecycle,
    configurationVersion: snapshot.configurationVersion,
  };
}

export async function executeIntegrationsRoute(
  organisationId: string,
  organisationHandle: string,
  workspaceHandle: string,
  configurationVersion: number,
  command: IntegrationsCommand,
): Promise<IntegrationsCommandResult> {
  const connect = async (
    provider: Provider,
    context: Record<string, string>,
  ): Promise<IntegrationsCommandResult> => ({
    kind: "authorization",
    authorizationUrl: (
      await beginProviderConnection(
        organisationId,
        organisationHandle,
        workspaceHandle,
        provider,
        context,
        configurationVersion,
      )
    ).authorizationUrl,
  });
  switch (command.kind) {
    case "sync_commerce":
      await queueCommerceSystemSync(organisationId);
      return { kind: "completed" };
    case "provision_commerce":
      await requestOperation(
        organisationId,
        "builtin_commerce.set_up",
        {},
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "publish_export_coordination":
      await requestOperation(
        organisationId,
        "export_tools.add",
        {},
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "connect_slack":
      return connect("slack", {});
    case "connect_square":
      return connect("square", {});
    case "connect_gmail":
      return connect("gmail", {});
    case "connect_gmail_send_only":
      return connect("gmail", { authorizationProduct: "send_only" });
    case "connect_google_drive":
      return connect("google_drive", {});
    case "connect_whatsapp":
      return connect("whatsapp", {});
    case "connect_codex":
      return codexAuthorizationResult(
        await controlMutation(
          `/v1/control/organisations/${encodeURIComponent(organisationId)}/inference/codex/authorizations`,
          "POST",
          {},
        ),
      );
    case "reconnect_codex":
      return codexAuthorizationResult(
        await controlMutation(
          `/v1/control/organisations/${encodeURIComponent(organisationId)}/inference/codex/reconnect`,
          "POST",
          {},
        ),
      );
    case "complete_codex_authorization":
      await controlSecretMutation(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/inference/codex/authorizations/${encodeURIComponent(command.attemptId)}/complete`,
        "POST",
        { callbackUrl: command.callbackUrl },
      );
      return { kind: "completed" };
    case "cancel_codex_authorization":
      await controlMutation(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/inference/codex/authorizations/${encodeURIComponent(command.attemptId)}/cancel`,
        "POST",
        {},
      );
      return { kind: "completed" };
    case "disconnect_codex":
      await controlMutation(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/inference/codex`,
        "DELETE",
        {},
      );
      return { kind: "completed" };
    case "select_inference":
      if (isOrganisationApiKeyInferenceCommand(command)) {
        await controlSecretMutation(
          `/v1/control/organisations/${encodeURIComponent(organisationId)}/inference`,
          "PUT",
          { selection: command.selection, apiKey: command.apiKey },
          configurationVersion,
        );
      } else {
        await requestOperation(
          organisationId,
          "ai_model.select",
          { account: command.selection.kind },
          crypto.randomUUID(),
        );
      }
      return { kind: "completed" };
    case "reconnect_account":
      return {
        kind: "authorization",
        authorizationUrl: (
          await beginExistingProviderConnection(
            organisationId,
            organisationHandle,
            workspaceHandle,
            command.integrationAccountId,
            configurationVersion,
            "reconnect",
          )
        ).authorizationUrl,
      };
    case "rotate_account":
      return {
        kind: "authorization",
        authorizationUrl: (
          await beginExistingProviderConnection(
            organisationId,
            organisationHandle,
            workspaceHandle,
            command.integrationAccountId,
            configurationVersion,
            "rotate",
          )
        ).authorizationUrl,
      };
    case "disable_account":
    case "set_default_account":
    case "refresh_account_resources":
    case "remove_account":
    case "reconnect_mailbox":
    case "disable_mailbox":
    case "disable_whatsapp":
      await requestOperation(
        organisationId,
        ACCOUNT_OPERATIONS[command.kind],
        { accountId: command.integrationAccountId },
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "select_slack_dm_organisation":
      await requestOperation(
        organisationId,
        "slack_dm.choose",
        { workspaceId: command.workspaceId },
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "activate":
      await requestOperation(
        organisationId,
        "organisation.activate",
        {},
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "add_slack_channel":
      await bindSetupChannel(organisationId, command.cueTarget);
      return { kind: "completed" };
    case "save_setup": {
      await bindSetupChannel(organisationId, command.cueTarget);
      await requestOperation(
        organisationId,
        "organisation_setup.save",
        command.cueTarget,
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    }
    case "set_up_mailbox":
      await requestOperation(
        organisationId,
        "agent_mailbox.turn_on",
        mailboxTurnOnInput(
          command.integrationAccountId,
          command.agentId,
          command.accepted,
        ),
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "turn_on_whatsapp":
    case "save_whatsapp":
      await requestOperation(
        organisationId,
        command.kind === "turn_on_whatsapp"
          ? "whatsapp_account.turn_on"
          : "whatsapp_account.settings_set",
        whatsappSettingsInput(
          command.integrationAccountId,
          command.agentId,
          command.settings,
        ),
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "resume_whatsapp":
      await requestOperation(
        organisationId,
        "whatsapp_account.resume",
        { accountId: command.integrationAccountId, skipMessageId: null },
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "revoke_whatsapp":
      await controlMutation(
        whatsappAccountRevokePath(organisationId, command.integrationAccountId),
        "POST",
        { confirmed: true },
      );
      return { kind: "completed" };
    case "resume_mailbox":
      await requestOperation(
        organisationId,
        "agent_mailbox.resume",
        { accountId: command.integrationAccountId, skipMessageId: null },
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "revoke_mailbox":
      await controlMutation(
        `${agentMailboxPath(organisationId, command.integrationAccountId)}/revoke`,
        "POST",
        {},
        configurationVersion,
      );
      return { kind: "completed" };
    case "skip_and_resume_mailbox":
      await requestOperation(
        organisationId,
        "agent_mailbox.resume",
        {
          accountId: command.integrationAccountId,
          skipMessageId: command.providerMessageId,
        },
        crypto.randomUUID(),
      );
      return { kind: "completed" };
    case "approve_email_reply":
      await controlMutation(
        `${emailReplyPath(organisationId, command.proposalId)}/approve`,
        "POST",
        {
          version: command.version,
          snapshotDigest: command.snapshotDigest,
          challenge: command.challenge,
        },
      );
      return { kind: "completed" };
    case "reject_email_reply":
      await controlMutation(
        `${emailReplyPath(organisationId, command.proposalId)}/reject`,
        "POST",
        {},
      );
      return { kind: "completed" };
    case "resolve_email_reply":
      await controlMutation(
        `${emailReplyPath(organisationId, command.proposalId)}/resolve`,
        "POST",
        { dispatchVersion: command.dispatchVersion },
      );
      return { kind: "completed" };
    case "approve_email_operational":
      await controlMutation(
        `${emailOperationalPath(organisationId, command.proposalId)}/approve`,
        "POST",
        {
          version: command.version,
          snapshotDigest: command.snapshotDigest,
          challenge: command.challenge,
          ...(command.selfTestOwnershipConfirmed === true
            ? { selfTestOwnershipConfirmed: true }
            : {}),
        },
      );
      return { kind: "completed" };
    case "reject_email_operational":
      await controlMutation(
        `${emailOperationalPath(organisationId, command.proposalId)}/reject`,
        "POST",
        {},
      );
      return { kind: "completed" };
    case "edit_email_operational":
      await controlMutation(
        `${emailOperationalPath(organisationId, command.proposalId)}/edit`,
        "POST",
        { subject: command.subject, body: command.body },
      );
      return { kind: "completed" };
    case "attest_email_operational":
      await controlMutation(
        `${emailOperationalPath(organisationId, command.proposalId)}/attest-${command.attestation}`,
        "POST",
        {},
      );
      return { kind: "completed" };
    default:
      return assertNever(command, "Unexpected portal state");
  }
}

async function fetchWhatsAppSurface(
  organisationId: string,
): Promise<WhatsAppSurface> {
  return parseWhatsAppSurface(
    await controlRead(whatsappAccountsPath(organisationId)),
    { ok: true, proposals: [] },
  );
}

export async function executeWorkspaceSettingsRoute(
  organisationId: string,
  configurationVersion: number,
  command: WorkspaceSettingsCommand,
): Promise<WorkspaceSettingsCommandResult> {
  switch (command.kind) {
    case "change_member_role":
      await requestOperation(
        organisationId,
        "member.role_set",
        { personId: command.personId, role: command.role },
        crypto.randomUUID(),
      );
      return { kind: "applied" };
    case "remove_member":
      await requestOperation(
        organisationId,
        "member.remove",
        { personId: command.personId },
        crypto.randomUUID(),
      );
      return { kind: "applied" };
    case "revoke_invitation":
      await requestOperation(
        organisationId,
        "invitation.revoke",
        { invitationId: command.invitationId },
        crypto.randomUUID(),
      );
      return { kind: "applied" };
    case "renew_invitation_link":
      return renewInvitationLink(organisationId, command.invitationId);
    case "invite_member": {
      const { invitationId, already } = await requestOperation(
        organisationId,
        "member.invite",
        { email: command.email, role: command.role },
        crypto.randomUUID(),
      );
      if (already === true || !isNonEmptyString(invitationId))
        return { kind: "invitation_open" };
      return renewInvitationLink(organisationId, invitationId).catch(
        (): WorkspaceSettingsCommandResult => ({ kind: "invitation_open" }),
      );
    }
    case "archive_workspace":
      await requestOperation(
        organisationId,
        "organisation.archive",
        {},
        crypto.randomUUID(),
      );
      return { kind: "applied" };
    case "restore_workspace":
      await requestOperation(
        organisationId,
        "organisation.restore",
        {},
        crypto.randomUUID(),
      );
      return { kind: "applied" };
    default:
      return assertNever(command, "Unexpected portal state");
  }
}

async function renewInvitationLink(
  organisationId: string,
  invitationId: string,
): Promise<WorkspaceSettingsCommandResult> {
  const answer = await controlMutation(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/invitations/${encodeURIComponent(invitationId)}/link`,
    "POST",
    {},
  );
  if (!isRecord(answer) || !isNonEmptyString(answer.token))
    throw new Error("Pantry did not return an invitation link.");
  return {
    kind: "invitation_link",
    acceptanceHref: accountInvitationHref(
      organisationId,
      invitationId,
      answer.token,
    ),
  };
}
