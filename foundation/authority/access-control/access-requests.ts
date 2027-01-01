import type { CapabilityMode } from "@kiji-kinetics/contracts";
import type { AccessChangeRequest } from "@kiji-kinetics/control-api/portal/access-changes";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { ControlMutation } from "@kiji-kinetics/tenancy/data/control-mutation";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { AccessGrant } from "../authorization/access-grants/types";
import { CAPABILITY_CATALOGUE } from "../authorization/capability-catalogue";
import { parseActiveCapabilityId } from "../data/capability-policy";
import { publishOrganisationPolicy } from "../publish-policy";
import {
  changedSteps,
  planAccessChanges,
  settleAccessChanges,
  type AccessChange,
  type AccessPlan,
  type AccessPlanError,
  type AccessSettlementError,
} from "./access-changes";
import {
  resolveGrantHolder,
  resolveGrantTarget,
  type GrantTargetError,
} from "./grant-selection";

export type AccessRequestError =
  | AccessPlanError
  | GrantTargetError
  | "permission_not_found"
  | "access_holder_unavailable";

type ChangedGrant = { grantId: string; capabilityId: string };

export type AccessChangeResult = Readonly<{
  changed: boolean;
  modes: {
    capabilityId: string;
    mode: CapabilityMode;
    before: CapabilityMode;
  }[];
  grants: ChangedGrant[];
  revoked: ChangedGrant[];
}>;

export async function planAccessRequests(
  env: Env,
  scope: OrganisationExecutionScope,
  requests: readonly AccessChangeRequest[],
): Promise<Result<AccessPlan, AccessRequestError>> {
  const changes: AccessChange[] = [];
  for (const resolved of await Promise.all(
    requests.map((request) => resolveChange(env, scope, request)),
  )) {
    if (!resolved.ok) return resolved;
    changes.push(resolved.value);
  }
  return planAccessChanges({ scope, changes });
}

export async function applyAccessRequests(
  env: Env,
  scope: OrganisationExecutionScope,
  requests: readonly AccessChangeRequest[],
  mutation: ControlMutation<"unversioned">,
): Promise<
  Result<
    AccessChangeResult,
    AccessRequestError | AccessSettlementError | "access_policy_unpublished"
  >
> {
  const planned = await planAccessRequests(env, scope, requests);
  if (!planned.ok) return planned;
  const plan = planned.value;
  const { modes, grants, revocations } = changedSteps(plan);
  const changed = modes.length + grants.length + revocations.length > 0;
  const settled = changed
    ? await settleAccessChanges({ scope, plan, mutation })
    : ({ ok: true, value: [] } as const);
  if (!settled.ok) return settled;
  const { createdAt } = mutation.identity;
  if (
    plan.modes.length > 0 &&
    (await publishOrganisationPolicy(env, scope, createdAt)) === null
  )
    return { ok: false, error: "access_policy_unpublished" };
  return {
    ok: true,
    value: {
      changed,
      modes: modes.map(({ capabilityId, mode, policy }) => ({
        capabilityId,
        mode,
        before: policy.mode,
      })),
      grants: settled.value.map(changedGrant),
      revoked: revocations.map(changedGrant),
    },
  };
}

async function resolveChange(
  env: Env,
  scope: OrganisationExecutionScope,
  request: AccessChangeRequest,
): Promise<Result<AccessChange, AccessRequestError>> {
  if (request.kind === "revoke") return { ok: true, value: request };
  const capabilityId = parseActiveCapabilityId(request.capabilityId);
  const definition = CAPABILITY_CATALOGUE.find(
    (each) => each.capabilityId === capabilityId,
  );
  if (capabilityId === null || definition === undefined)
    return { ok: false, error: "permission_not_found" };
  if (request.kind === "mode")
    return {
      ok: true,
      value: { kind: "mode", capabilityId, mode: request.mode },
    };
  const [subject, target] = await Promise.all([
    resolveGrantHolder(scope, request.holder),
    resolveGrantTarget(env, scope, definition, request.target),
  ]);
  if (subject === null)
    return { ok: false, error: "access_holder_unavailable" };
  return target.ok
    ? { ok: true, value: { kind: "grant", subject, target: target.value } }
    : target;
}

function changedGrant({ grantId, target }: AccessGrant): ChangedGrant {
  return { grantId, capabilityId: target.capabilityId };
}
