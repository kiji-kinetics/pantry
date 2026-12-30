import {
  startControlRead,
  startControlSessionRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  codexConnectionPath,
  commerceSystemPath,
  evalsPath,
  homePath,
  inferencePath,
  memoriesPath,
  organisationRecordPath,
} from "@kiji-kinetics/control/portal/control-paths";
import {
  readPortalRoute,
  type WorkspaceDetailPage,
} from "@kiji-kinetics/ui/route";

const ORGANISATION_ID_STORAGE_PREFIX = "pantry:organisation-id:";

export function startPortalReads(pathname: string): void {
  startControlSessionRead();
  const route = readPortalRoute(pathname);
  if (route.kind === "organisation_list") {
    startOrganisationListReads();
    return;
  }
  if (route.kind !== "workspace") return;
  const organisationId = readRememberedOrganisationId(route.organisationHandle);
  if (organisationId === null) return;
  startShellReads(organisationId);
  startWorkspacePageReads(route.destination.page, organisationId);
}

function startOrganisationListReads(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(ORGANISATION_ID_STORAGE_PREFIX)) continue;
      const organisationId = readRememberedOrganisationId(
        key.slice(ORGANISATION_ID_STORAGE_PREFIX.length),
      );
      if (organisationId !== null)
        startControlRead(organisationRecordPath(organisationId));
    }
  } catch {
    return;
  }
}

export function startShellReads(organisationId: string): void {
  startControlRead(organisationRecordPath(organisationId));
  startControlRead(codexConnectionPath(organisationId));
}

export function startWorkspacePageReads(
  page: WorkspaceDetailPage,
  organisationId: string,
): void {
  for (const path of workspacePageReads(page, organisationId))
    startControlRead(path);
}

function workspacePageReads(
  page: WorkspaceDetailPage,
  organisationId: string,
): readonly string[] {
  const connectedSystems = [
    organisationRecordPath(organisationId),
    commerceSystemPath(organisationId),
    codexConnectionPath(organisationId),
    inferencePath(organisationId),
  ];
  switch (page) {
    case "overview":
      return [...connectedSystems, homePath(organisationId)];
    case "integrations":
      return connectedSystems;
    case "brain":
    case "knowledge":
    case "tests":
      return [memoriesPath(organisationId), evalsPath(organisationId)];
    default:
      return [];
  }
}

export function rememberOrganisationId(
  organisationHandle: string,
  organisationId: string,
): void {
  try {
    window.localStorage.setItem(
      `${ORGANISATION_ID_STORAGE_PREFIX}${organisationHandle}`,
      organisationId,
    );
  } catch {
    return;
  }
}

function readRememberedOrganisationId(
  organisationHandle: string,
): string | null {
  try {
    const stored = window.localStorage.getItem(
      `${ORGANISATION_ID_STORAGE_PREFIX}${organisationHandle}`,
    );
    return stored !== null && /^[A-Za-z0-9_-]{1,128}$/u.test(stored)
      ? stored
      : null;
  } catch {
    return null;
  }
}
