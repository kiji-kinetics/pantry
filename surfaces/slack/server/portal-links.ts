import type { Env } from "@kiji-kinetics/kernel/env";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";

export type PortalWorkspaceAddress = Readonly<{
  organisationHandle: string;
  workspaceHandle: string;
}>;

export function workspacePortalUrl(
  env: Env,
  address: PortalWorkspaceAddress,
  page: string,
): string {
  const organisation = encodeURIComponent(address.organisationHandle);
  const workspace = encodeURIComponent(address.workspaceHandle);
  return `${requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN)}/portal/${organisation}/${workspace}/${page}`;
}
