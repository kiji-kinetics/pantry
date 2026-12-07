import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import type { CapabilityProfile, ControlRole, IntegrationAccount, ReadinessAssessment, SetupSelection } from "@kiji-kinetics/control-api/portal/settings";
import type { SetupFormDefaults } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { Membership, OrganisationWorkspace, ReadinessBlocker } from "@kiji-kinetics/control-api/portal/portal-types";
import { isPortalHandle } from "@kiji-kinetics/control-api/portal/portal-projection";
import { PORTAL_PAGE_LABELS, type PortalPage } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import type { ResumeLink } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { workspacePagePath } from "@kiji-kinetics/ui/route";
import { portalMessages } from "./portal-messages";

/**
 * The last page of each Organisation that this browser opened. It picks the
 * workspace that a link to the Organisation opens, and the Organisations page
 * offers the newest one as the way back.
 */
const LAST_VISIT_STORAGE_PREFIX = "pantry.portal.last-visit:";

export function isConfigurationConflict(error: unknown): boolean {
  return (
    error instanceof ControlApiError && error.kind === "configuration_conflict"
  );
}

export function selectPreferredWorkspace(
  workspaces: readonly [OrganisationWorkspace, ...OrganisationWorkspace[]],
  previouslyUsedWorkspaceHandle: string | null,
): OrganisationWorkspace {
  if (previouslyUsedWorkspaceHandle === null) {
    return workspaces[0];
  }
  return (
    workspaces.find(findWorkspaceByHandle(previouslyUsedWorkspaceHandle)) ??
    workspaces[0]
  );
}

type LastVisit = Readonly<{
  workspaceHandle: string;
  page: PortalPage;
  /** When the page opened. */
  at: number;
}>;

function readLastVisit(organisationHandle: string): LastVisit | null {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(lastVisitStorageKey(organisationHandle)) ??
        "null",
    );
    if (!isRecord(stored)) return null;
    const { workspaceHandle, page, at } = stored;
    return isPortalHandle(workspaceHandle) &&
      typeof page === "string" &&
      Object.hasOwn(PORTAL_PAGE_LABELS, page) &&
      typeof at === "number" &&
      Number.isFinite(at)
      ? { workspaceHandle, page: page as PortalPage, at }
      : null;
  } catch {
    return null;
  }
}

export function rememberLastVisit(
  organisationHandle: string,
  visit: LastVisit,
): void {
  try {
    window.localStorage.setItem(
      lastVisitStorageKey(organisationHandle),
      JSON.stringify(visit),
    );
  } catch {
    return;
  }
}

export function readLastUsedWorkspaceHandle(
  organisationHandle: string,
): string | null {
  return readLastVisit(organisationHandle)?.workspaceHandle ?? null;
}

/**
 * The way back on the Organisations page: the newest last page of the
 * person's Organisations, in a workspace that they can still open.
 */
export function resumeLink(
  memberships: readonly Membership[],
): ResumeLink | null {
  let newest: ResumeLink | null = null;
  for (const membership of memberships) {
    const visit = readLastVisit(membership.organisationHandle);
    if (visit === null || (newest !== null && visit.at <= newest.at)) continue;
    const workspace = membership.workspaces.find(
      findWorkspaceByHandle(visit.workspaceHandle),
    );
    if (workspace === undefined) continue;
    newest = {
      workspaceName: workspace.name,
      pageName: workspacePageText(visit.page, portalLanguage()).navigationLabel,
      href: workspacePagePath(
        membership.organisationHandle,
        workspace.workspaceHandle,
        visit.page,
      ),
      at: visit.at,
    };
  }
  return newest;
}

function lastVisitStorageKey(organisationHandle: string): string {
  return `${LAST_VISIT_STORAGE_PREFIX}${organisationHandle}`;
}

function connectedSlackAccounts(
  accounts: readonly IntegrationAccount[],
): readonly IntegrationAccount[] {
  const connected: IntegrationAccount[] = [];
  for (const account of accounts) {
    if (isConnectedSlackAccount(account)) {
      connected.push(account);
    }
  }
  return connected;
}

function isConnectedSlackAccount(account: IntegrationAccount): boolean {
  return (
    account.provider === "slack" &&
    account.lifecycle.kind !== "disabled" &&
    account.lifecycle.kind !== "revoked"
  );
}

export function setupFormDefaults(
  capabilityProfile: CapabilityProfile,
  selection: SetupSelection | null,
  accounts: readonly IntegrationAccount[],
): SetupFormDefaults {
  const slackAccounts = connectedSlackAccounts(accounts);
  const workspaceId =
    selection?.cueTarget?.workspaceId ??
    slackAccounts[0]?.providerAccountId ??
    "";
  const channelId = selection?.cueTarget?.channelId ?? "";
  const selectedCapabilityProfile =
    selection?.capabilityProfile ?? capabilityProfile;
  const cuePresetId = selection?.cuePresetId ?? "commerce_operator";
  return {
    key: [selectedCapabilityProfile, cuePresetId, workspaceId, channelId].join(
      ":",
    ),
    capabilityProfile: selectedCapabilityProfile,
    cuePresetId,
    workspaceId,
    channelId,
  };
}

export function findMembershipByOrganisationHandle(
  organisationHandle: string,
): (membership: Membership) => boolean {
  return function membershipMatches(membership: Membership): boolean {
    return membership.organisationHandle === organisationHandle;
  };
}

export function findWorkspaceByHandle(
  workspaceHandle: string,
): (workspace: OrganisationWorkspace) => boolean {
  return function workspaceMatches(workspace: OrganisationWorkspace): boolean {
    return workspace.workspaceHandle === workspaceHandle;
  };
}

export function canManageOrganisation(role: ControlRole): boolean {
  return role === "owner" || role === "admin";
}

/** The role whose payout reads an owner or admin may allow in place. */
export function payoutReadRole(role: ControlRole): "owner" | "admin" | null {
  return role === "owner" || role === "admin" ? role : null;
}

export function canOperateCommerce(role: ControlRole): boolean {
  return role === "owner" || role === "admin" || role === "operator";
}

export function portalError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : portalMessages().requestFailed;
}

export function needsReadinessEvaluation(
  readiness: ReadinessAssessment | null,
): boolean {
  if (readiness === null) {
    return true;
  }
  return (
    readiness.kind === "blocked" &&
    readiness.blockers.some(isNotEvaluatedBlocker)
  );
}

function isNotEvaluatedBlocker(blocker: ReadinessBlocker): boolean {
  return blocker.code === "readiness_not_evaluated";
}
