import { prepareReplacedSurfaceTokenRevocation } from "@kiji-kinetics/authority/credential-vault/index";
import { prepareReadAndProposeAccessDefaults } from "@kiji-kinetics/authority/data/capability-policy";
import {
  prepareSurfaceInstallConnectionRows,
  prepareSurfaceReinstallConnectionRows,
} from "@kiji-kinetics/connections/data/integration-account";
import { COMMERCE_LINK_COUNTS_SQL } from "@kiji-kinetics/connections/data/archive-guard-counts";
import {
  prepareArchivedOrganisationAccountsDisable,
  prepareArchivedOrganisationWebhooksDisable,
  prepareOrganisationPurgeAccounts,
} from "@kiji-kinetics/connections/data/integration-account-writes";
import type {
  OrganisationLifecycleParts,
  PurgeRewrite,
} from "@kiji-kinetics/tenancy/data/organisation-lifecycle-port";
import type { TenancyPseudonymizedTable } from "@kiji-kinetics/tenancy/data/organisation-purge";
import type { PseudonymizedTable } from "@kiji-kinetics/tenancy/data/purge-catalogue";
import {
  prepareOrganisationPurgeMailboxAccounts,
  prepareOrganisationPurgeSenderAccounts,
} from "@kiji-kinetics/area-inbox-contract/server/account-erasure";
import { prepareInitialOrganisationWorkspace } from "@kiji-kinetics/agent/data/organisation-workspace";
import { prepareReadinessAssessmentDeletion } from "@kiji-kinetics/area-organisation/server/data/onboarding";
import {
  organisationHarnessErasureExistsSql,
  organisationHarnessErasureStarted,
} from "@kiji-kinetics/area-organisation/server/data/onboarding-reconciliation";
import {
  prepareArchivedOrganisationConnectionsDisable,
  prepareOrganisationPurgeConnections,
} from "@kiji-kinetics/connections/data/provider-connection-writes";
import { prepareOrganisationPurgeCredentialGenerations } from "@kiji-kinetics/connections/data/provider-credential-generation";
import { readOrganisationPurgeSubjects } from "@kiji-kinetics/connections/data/organisation-purge-subjects";
import {
  prepareSlackInstallationCredentialMove,
  prepareSlackInstallationRevocation,
} from "@kiji-kinetics/authority/data/slack-installation-records";
import { directorySlackRecordDeletions } from "@kiji-kinetics/surface-slack/server/organisation-routing";
import {
  prepareChatDirectoryRevisionBump,
  prepareReturnPrivateChatsToDefault,
} from "@kiji-kinetics/conversation/projects/case-project";
import {
  baseProjectId,
  prepareBaseProject,
  prepareBaseProjectMembership,
  prepareBaseProjectRoleChange,
  prepareOrganisationProjectMembersDeletion,
  prepareProjectMembershipRevocation,
} from "@kiji-kinetics/conversation/projects/default-project";
import {
  prepareArchivedOrganisationOutsideAppsEnd,
  prepareMemberConnectionsEnd,
} from "@kiji-kinetics/surface-outside-apps/server/store";
import { PURGE_CATALOGUE } from "./purge-catalogue";

/**
 * A rewrite for each table of another module that the catalogue marks
 * pseudonymize, and for no other table.
 */
type PurgeRewrites = Readonly<
  Record<
    Exclude<
      PseudonymizedTable<(typeof PURGE_CATALOGUE)[number]>,
      TenancyPseudonymizedTable
    >,
    PurgeRewrite
  >
>;

/**
 * The Worker gives the lifecycle batches of tenancy the statements of the
 * tables that other modules own. Each part comes from the owner of its
 * tables. Each part names its function when it runs, so a test that mocks
 * an owner module still loads the parts.
 */
export const ORGANISATION_LIFECYCLE_PARTS: OrganisationLifecycleParts = {
  creation: {
    baseProjectId: (organisationId) => baseProjectId(organisationId),
    baseProject: (session, input) => prepareBaseProject(session, input),
    accessDefaults: (session, input) =>
      prepareReadAndProposeAccessDefaults({
        source: session,
        admission: {
          kind: "organisation_creation",
          organisationId: input.organisationId,
          placement: input.placement,
        },
        materializationReceiptId: input.materializationReceiptId,
        now: input.now,
        destination: { kind: "organisation" },
      }),
    workspace: (session, input) =>
      prepareInitialOrganisationWorkspace(session, input),
    surfaceInstall: (session, input) =>
      prepareSurfaceInstallConnectionRows(session, input),
    surfaceReinstall: (session, input) =>
      prepareSurfaceReinstallConnectionRows(session, input),
    replacedSurfaceTokenRevocation: (session, input) =>
      prepareReplacedSurfaceTokenRevocation(session, input),
  },
  membership: {
    baseProjectRoleChange: (session, input) =>
      prepareBaseProjectRoleChange(session, input),
    memberRemoval: (session, input) => [
      ...prepareReturnPrivateChatsToDefault(session, {
        organisationId: input.organisationId,
        sourceProjectId: null,
        ownerUserId: input.userId,
        now: input.now,
        guard: null,
      }),
      ...prepareProjectMembershipRevocation(session, {
        organisationId: input.organisationId,
        userId: input.userId,
        now: input.now,
        guard: null,
      }),
      prepareChatDirectoryRevisionBump(session, input.organisationId),
      prepareMemberConnectionsEnd(session, input.organisationId, input.userId),
    ],
    readinessInvalidation: (session, organisationId) =>
      prepareReadinessAssessmentDeletion(session, organisationId),
    baseProjectMembership: (db, input) =>
      prepareBaseProjectMembership(db, input),
  },
  archive: {
    connectionsDisable: (session, input) => [
      prepareArchivedOrganisationAccountsDisable(session, input),
      prepareArchivedOrganisationConnectionsDisable(session, input),
      prepareArchivedOrganisationWebhooksDisable(session, input),
      ...prepareArchivedOrganisationOutsideAppsEnd(session, input),
    ],
    projectMembersDeletion: (session, input) =>
      prepareOrganisationProjectMembersDeletion(session, input),
    harnessErasureStarted: (session, organisationId) =>
      organisationHarnessErasureStarted(session, organisationId),
    harnessErasureExistsSql: (organisationSql, state) =>
      organisationHarnessErasureExistsSql(organisationSql, state),
    commerceLinkCountsSql: COMMERCE_LINK_COUNTS_SQL,
  },
  purge: {
    catalogue: PURGE_CATALOGUE,
    subjects: (db, organisationId) =>
      readOrganisationPurgeSubjects(db, organisationId),
    pseudonymize: {
      integration_account: (context) =>
        prepareOrganisationPurgeAccounts(context),
      provider_credential_generation: (context) =>
        prepareOrganisationPurgeCredentialGenerations(context),
      provider_connection: (context) =>
        prepareOrganisationPurgeConnections(context),
      email_mailbox_account: (context) =>
        prepareOrganisationPurgeMailboxAccounts(context),
      email_sender_account: (context) =>
        prepareOrganisationPurgeSenderAccounts(context),
    } satisfies PurgeRewrites,
    directoryRecordDeletions: (directory, organisationId) =>
      directorySlackRecordDeletions(directory, organisationId),
    slackInstallationRevocation: (directory, input) =>
      prepareSlackInstallationRevocation(directory, input),
    slackInstallationCredentialMove: (directory, input) =>
      prepareSlackInstallationCredentialMove(directory, input),
  },
};
