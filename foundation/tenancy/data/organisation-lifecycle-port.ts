import type {
  OnboardingControlRole,
  SurfaceKind,
} from "@kiji-kinetics/contracts";
import type {
  GlobalDatabase,
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import type { ProjectId } from "@kiji-kinetics/control-api";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { InitialOrganisationPlacement } from "../placement";
import type { PurgeCatalogueEntry } from "./purge-catalogue";
import type { RowGuard } from "./shared-rows/organisation-row";

type Session = OrganisationDatabaseSession;

export type OrganisationLifecycleParts = Readonly<{
  creation: OrganisationCreationParts;
  membership: OrganisationMembershipParts;
  archive: OrganisationArchiveParts;
  purge: OrganisationPurgeParts;
}>;

export type OrganisationCreationParts = Readonly<{
  baseProjectId(organisationId: OrganisationId): Promise<ProjectId>;
  baseProject(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      projectId: ProjectId;
      ownerUserId: UserId | null;
      now: number;
    }>,
  ): readonly D1PreparedStatement[];
  accessDefaults(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      placement: InitialOrganisationPlacement;
      materializationReceiptId: string;
      now: number;
    }>,
  ): readonly D1PreparedStatement[];
  workspace(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      workspaceId: string;
      workspaceHandle: string;
      name: string;
      createdAt: number;
    }>,
  ): readonly D1PreparedStatement[];
  surfaceInstall(
    session: Session,
    input: Readonly<{
      surfaceKind: SurfaceKind;
      providerConnectionId: string;
      integrationAccountId: string;
      organisationId: OrganisationId;
      botTokenRef: string;
      scopesJson: string;
      userId: string;
      workspaceId: string;
      name: string;
      capabilitySetJson: string;
      audiencePolicyJson: string;
      retentionPolicyJson: string;
      createdAt: number;
      installedAt: number;
    }>,
  ): readonly D1PreparedStatement[];
  surfaceReinstall(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      integrationAccountId: string;
      botTokenRef: string;
      name: string;
      capabilitySetJson: string;
      audiencePolicyJson: string;
      retentionPolicyJson: string;
      installedAt: number;
      live: RowGuard;
    }>,
  ): readonly D1PreparedStatement[];
  replacedSurfaceTokenRevocation(
    session: Session,
    input: Readonly<{
      installedAt: number;
      organisationId: OrganisationId;
      integrationAccountId: string;
      botTokenRef: string;
      guard: RowGuard;
    }>,
  ): D1PreparedStatement;
}>;

type OrganisationMembershipParts = Readonly<{
  baseProjectRoleChange(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      userId: UserId;
      role: OnboardingControlRole;
      now: number;
    }>,
  ): readonly D1PreparedStatement[];
  memberRemoval(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      userId: UserId;
      now: number;
    }>,
  ): readonly D1PreparedStatement[];
  readinessInvalidation(
    session: Session,
    organisationId: OrganisationId,
  ): D1PreparedStatement;
  baseProjectMembership(
    db: OrganisationDatabase,
    input: Readonly<{
      organisationId: OrganisationId;
      userId: UserId;
      role: OnboardingControlRole;
      now: number;
    }>,
  ): readonly D1PreparedStatement[];
}>;

type OrganisationArchiveParts = Readonly<{
  connectionsDisable(
    session: Session,
    input: Readonly<{
      organisationId: OrganisationId;
      actorUserId: UserId;
      now: number;
      guard: RowGuard;
    }>,
  ): readonly D1PreparedStatement[];
  projectMembersDeletion(
    session: Session,
    input: Readonly<{ organisationId: OrganisationId; guard: RowGuard }>,
  ): D1PreparedStatement;
  harnessErasureStarted(
    session: Session,
    organisationId: OrganisationId,
  ): Promise<boolean>;
  harnessErasureExistsSql(
    organisationSql: string,
    state: "any" | "erasing",
  ): string;
  commerceLinkCountsSql: Readonly<{
    merchantBindings: string;
  }>;
}>;

export type OrganisationPurgeSubjects = Readonly<{
  accounts: readonly Readonly<{ id: string; providerAccountHash: string }>[];
  connections: readonly Readonly<{ id: string; providerSubjectHash: string }>[];
}>;

export type OrganisationPurgeContext = OrganisationPurgeSubjects &
  Readonly<{
    session: Session;
    organisationId: OrganisationId;
    purged: RowGuard;
    now: number;
  }>;

export type PurgeRewrite = (
  context: OrganisationPurgeContext,
) => readonly D1PreparedStatement[];

type OrganisationPurgeParts = Readonly<{
  catalogue: readonly PurgeCatalogueEntry[];
  subjects(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<OrganisationPurgeSubjects>;
  pseudonymize: Readonly<Record<string, PurgeRewrite>>;
  directoryRecordDeletions(
    directory: GlobalDatabase,
    organisationId: OrganisationId,
  ): readonly (readonly [table: string, statement: D1PreparedStatement])[];
  slackInstallationRevocation(
    directory: GlobalDatabase,
    input: Readonly<{
      installationId: string;
      organisationId: OrganisationId;
      now: number;
    }>,
  ): D1PreparedStatement;
  slackInstallationCredentialMove(
    directory: GlobalDatabase,
    input: Readonly<{
      installationId: string;
      organisationId: OrganisationId;
      botTokenRef: string;
      nextOrganisationId: OrganisationId;
      nextBotTokenRef: string;
      now: number;
    }>,
  ): D1PreparedStatement;
}>;

export function purgeGuardedStatement(
  session: Session,
  guard: RowGuard,
  organisationId: OrganisationId,
  sql: string,
): D1PreparedStatement {
  return session
    .prepare(`${sql} AND ${guard.sql}`)
    .bind(organisationId, ...guard.bindings);
}

let provided: OrganisationLifecycleParts | null = null;

export function provideOrganisationLifecycleParts(
  parts: OrganisationLifecycleParts,
): void {
  provided = parts;
}

export function organisationLifecycleParts(): OrganisationLifecycleParts {
  if (provided === null)
    throw new Error(
      "The Organisation lifecycle parts are read before the Worker gave them.",
    );
  return provided;
}
