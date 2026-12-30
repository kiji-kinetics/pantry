import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  readCurrentOrganisationPolicySnapshot,
  type OrganisationPolicySnapshot,
} from "../../policy-snapshot";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  FlowDecisionReason,
  FlowLabelDecision,
  ToolEffectSink,
} from "./types";

declare const CURRENT_ORGANISATION_AUTHZ: unique symbol;

export type CurrentOrganisationAuthz = Readonly<{
  readonly deniedTools: ReadonlySet<string>;
  readonly approvalRequired: ReadonlySet<string>;
  readonly [CURRENT_ORGANISATION_AUTHZ]: true;
}>;

const RULE_PREFIX = "organisation.authz.";

export function organisationAuthzFromPolicy(
  policy: OrganisationPolicySnapshot,
): CurrentOrganisationAuthz {
  const deniedTools: ReadonlySet<string> = new Set(policy.authz.deniedTools);
  const approvalRequired: ReadonlySet<string> = new Set(
    policy.authz.approvalRequired,
  );
  return Object.freeze({
    deniedTools,
    approvalRequired,
  } as CurrentOrganisationAuthz);
}

export async function readCurrentOrganisationAuthz(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<Result<CurrentOrganisationAuthz, string>> {
  const policy = await readCurrentOrganisationPolicySnapshot(
    db,
    organisationId,
  );
  if (!policy.ok) return { ok: false, error: policy.error.code };
  return {
    ok: true,
    value: organisationAuthzFromPolicy(policy.value),
  };
}

export function decideOrganisationToolEffect(
  authz: CurrentOrganisationAuthz,
  sink: ToolEffectSink,
): FlowLabelDecision {
  if (authz.deniedTools.has(sink.capabilityId))
    return {
      kind: "deny",
      reason: toolRuleReason("deny", sink.capabilityId),
    };
  if (authz.approvalRequired.has(sink.capabilityId) && !sink.approvalSatisfied)
    return {
      kind: "approval_required",
      reason: toolRuleReason("approval_required", sink.capabilityId),
    };
  return { kind: "allow" };
}

function toolRuleReason(
  effect: "approval_required" | "deny",
  capabilityId: string,
): FlowDecisionReason {
  return {
    code: "flow_rule",
    ruleId: `${RULE_PREFIX}${effect}.${capabilityId}`,
    reasonCode: `${RULE_PREFIX}${effect}`,
  };
}
