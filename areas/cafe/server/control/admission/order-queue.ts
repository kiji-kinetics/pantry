import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";

export type OrderQueueSocketRoute = Readonly<{
  organisationId: OrganisationId;
}>;

export function matchOrderQueueSocketRoute(
  pathname: string,
): OrderQueueSocketRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/order-queue\/socket$/u.exec(
      pathname,
    );
  if (match === null) return null;
  let raw: string;
  try {
    raw = decodeURIComponent(match[1] ?? "");
  } catch {
    return null;
  }
  const organisationId = parseOrganisationId(raw);
  return organisationId.ok ? { organisationId: organisationId.value } : null;
}

export function authorizeOrderQueueSocketRequest(
  request: Request,
  env: Env,
  route: OrderQueueSocketRoute,
): Promise<
  AuthorizedOrganisationRequest | Readonly<{ ok: false; response: Response }>
> {
  return authorizeOrganisationSocket(
    request,
    env,
    route.organisationId,
    "operator",
  );
}
