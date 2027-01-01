import {
  applyAccessRequests,
  type AccessRequestError,
} from "@kiji-kinetics/authority/access-control/access-requests";
import type { AccessSettlementError } from "@kiji-kinetics/authority/access-control/access-changes";
import {
  parseAccessChangeRequest,
  type AccessChangeRequest,
} from "@kiji-kinetics/control-api/portal/access-changes";
import type { Env } from "@kiji-kinetics/kernel/env";
import { isRecord } from "@kiji-kinetics/std";
import {
  admitUserMutation,
  controlMutationIdentity,
} from "../admission/control-mutation";
import { authorizeOrganisationJsonPost } from "../authorization";
import { controlError, controlJson, type JsonRecord } from "../http";

export type AccessSetupRoute =
  | Readonly<{ kind: "accessControlGrantCreate"; organisationIdRaw: string }>
  | Readonly<{
      kind: "accessControlCapabilityChange";
      organisationIdRaw: string;
      capabilityId: string;
    }>;

export async function handleAccessSetupRoute(
  request: Request,
  env: Env,
  route: AccessSetupRoute,
): Promise<Response> {
  const started = await authorizeOrganisationJsonPost(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    true,
    "access_control_mutation_invalid",
  );
  if (!started.ok) return started.response;
  const { authorized, body } = started;
  const change = requestedChange(route, body);
  if (change === null)
    return controlError("access_control_mutation_invalid", 422);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body,
    boundary: "unversioned",
    user: "before_replay",
    route: new URL(request.url).pathname,
    operation: "access.change",
  });
  if (admitted instanceof Response) return admitted;
  const { user, boundary, scope } = admitted;
  const applied = await applyAccessRequests(
    env,
    authorized.executionScope,
    [change],
    {
      boundary,
      scope,
      identity: await controlMutationIdentity(request, user, Date.now()),
    },
  );
  return applied.ok
    ? controlJson({ ok: true, ...applied.value })
    : controlError(applied.error, refusalStatus(applied.error));
}

function requestedChange(
  route: AccessSetupRoute,
  { mode, subjectRef, target }: JsonRecord,
): AccessChangeRequest | null {
  if (route.kind === "accessControlCapabilityChange")
    return parseAccessChangeRequest({
      kind: "mode",
      capabilityId: route.capabilityId,
      mode,
    });
  if (
    !isRecord(subjectRef) ||
    !isRecord(target) ||
    !isRecord(target.capabilityRef)
  )
    return null;
  const { kind, capabilityRef, ...place } = target;
  return parseAccessChangeRequest({
    kind: "grant",
    capabilityId: capabilityRef.capabilityId,
    holder: subjectRef,
    ...(kind === "platform" ? {} : { target: { kind, ...place } }),
  });
}

function refusalStatus(
  error:
    AccessRequestError | AccessSettlementError | "access_policy_unpublished",
): 409 | 422 | 503 {
  switch (error) {
    case "permission_not_found":
    case "access_mode_unsupported":
    case "access_target_invalid":
      return 422;
    case "access_read_failed":
    case "access_write_failed":
    case "access_policy_unpublished":
      return 503;
    default:
      return 409;
  }
}
