export function organisationRecordPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}`;
}

export function signInPath(
  returnTo: string = window.location.pathname + window.location.search,
): string {
  return `/v1/control/auth/google/start?${new URLSearchParams({ returnTo }).toString()}`;
}

export function controlPath(organisationId: string, suffix: string): string {
  return `${organisationRecordPath(organisationId)}/${suffix}`;
}

export function periodPath(
  organisationId: string,
  suffix: string,
  window: Readonly<{ from: number; to: number }>,
): string {
  const params = new URLSearchParams({
    from: String(window.from),
    to: String(window.to),
  });
  return `${controlPath(organisationId, suffix)}?${params.toString()}`;
}

export function logoPath(
  organisationId: string,
  workspaceId: string | null,
  sha256: string | null = null,
): string {
  const subject =
    workspaceId === null
      ? "logo"
      : `workspaces/${encodeURIComponent(workspaceId)}/logo`;
  const path = controlPath(organisationId, subject);
  return sha256 === null ? path : `${path}?v=${sha256}`;
}

export function homePath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/home`;
}

export function memoriesPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/memories`;
}

export function evalsPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/evals`;
}

export function brainSummaryPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/brain/summary`;
}

export function permissionRequestsPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/access-control/permission-requests`;
}

export function heldOutputPath(
  organisationId: string,
  requestId: string,
): string {
  return `${organisationRecordPath(organisationId)}/access-control/held-outputs/${encodeURIComponent(requestId)}`;
}

export function commerceSystemPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/commerce-system`;
}

export function inferencePath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/inference`;
}

export function codexConnectionPath(organisationId: string): string {
  return `${inferencePath(organisationId)}/codex`;
}

export function vaultItemsPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/vault/items`;
}

export function vaultStorePath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/vault/store`;
}

export function vaultEventsPath(organisationId: string): string {
  return `${organisationRecordPath(organisationId)}/vault/events`;
}
