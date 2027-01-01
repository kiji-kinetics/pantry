import type {
  CapabilityMode,
  GrantProvenance,
  OrganisationCapabilityPolicy,
} from "@kiji-kinetics/contracts";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import { canonicalJson, errorMessage } from "@kiji-kinetics/std";
import {
  prepareControlMutationReceiptAfterWrite,
  prepareOnboardingAuditEventAfterWrite,
  type ControlMutation,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import {
  prepareAccessRevision,
  readOnboardingState,
  type OnboardingState,
} from "@kiji-kinetics/tenancy/data/organisation-onboarding-row";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import type {
  AccessGrant,
  AccessGrantTarget,
  GrantSubject,
} from "../authorization/access-grants/types";
import {
  CAPABILITY_CATALOGUE,
  capabilityDefinitionById,
  type ActiveCapabilityId,
} from "../authorization/capability-catalogue";
import {
  listAccessGrants,
  prepareAccessGrantCreation,
  prepareAccessGrantRevocation,
} from "../data/access-grants";
import {
  prepareCapabilityPolicyWrite,
  prepareReadAndProposeAccessDefaults,
  READ_AND_PROPOSE_ORGANISATION_GRANTS,
  readAndProposeMode,
  readOrganisationCapabilityPolicies,
  supportsCapabilityMode,
} from "../data/capability-policy";

export type AccessChange =
  | Readonly<{
      kind: "mode";
      capabilityId: ActiveCapabilityId;
      mode: CapabilityMode;
    }>
  | Readonly<{
      kind: "grant";
      subject: GrantSubject;
      target: AccessGrantTarget;
    }>
  | Readonly<{ kind: "revoke"; grantId: string }>;

type AccessModeStep = Readonly<{
  policy: OrganisationCapabilityPolicy;
  capabilityId: ActiveCapabilityId;
  mode: CapabilityMode;
}>;

type AccessGrantStep = Readonly<{
  subject: GrantSubject;
  target: AccessGrantTarget;
  held: AccessGrant | null;
}>;

export type AccessPlan = Readonly<{
  state: OnboardingState;
  policies: readonly OrganisationCapabilityPolicy[];
  modes: readonly AccessModeStep[];
  grants: readonly AccessGrantStep[];
  revocations: readonly AccessGrant[];
}>;

export type AccessPlanError =
  | "access_mode_unsupported"
  | "access_policy_not_found"
  | "access_grant_not_found"
  | "access_read_failed";

export type AccessSettlementError = "access_conflict" | "access_write_failed";

export async function planAccessChanges(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    changes: readonly AccessChange[];
  }>,
): Promise<Result<AccessPlan, AccessPlanError>> {
  const current = await readAccess(input.scope);
  if (current === null) return { ok: false, error: "access_read_failed" };
  const { state, policies, grants } = current;
  const active = new Map(
    grants
      .filter(({ lifecycle }) => lifecycle.kind === "active")
      .map((grant) => [grantKey(grant), grant]),
  );
  const modes: AccessModeStep[] = [];
  const wanted = new Map<string, AccessGrantStep>();
  const revocations = new Map<string, AccessGrant>();
  for (const change of input.changes) {
    switch (change.kind) {
      case "mode": {
        const { capabilityId, mode } = change;
        const policy = policies.find(
          (each) => each.capabilityId === capabilityId,
        );
        if (policy === undefined)
          return { ok: false, error: "access_policy_not_found" };
        const { policyModes } = capabilityDefinitionById(capabilityId);
        if (!supportsCapabilityMode(policyModes, mode))
          return { ok: false, error: "access_mode_unsupported" };
        modes.push({ policy, capabilityId, mode });
        break;
      }
      case "grant": {
        const { subject, target } = change;
        const key = grantKey(change);
        wanted.set(key, { subject, target, held: active.get(key) ?? null });
        break;
      }
      case "revoke": {
        const grant = grants.find(({ grantId }) => grantId === change.grantId);
        if (grant === undefined)
          return { ok: false, error: "access_grant_not_found" };
        revocations.set(grant.grantId, grant);
      }
    }
  }
  return {
    ok: true,
    value: {
      state,
      policies,
      modes,
      grants: [...wanted.values()],
      revocations: [...revocations.values()],
    },
  };
}

export function changedSteps({ modes, grants, revocations }: AccessPlan) {
  return {
    modes: modes.filter(({ policy, mode }) => policy.mode !== mode),
    grants: grants.filter(({ held }) => held === null),
    revocations: revocations.filter(
      ({ lifecycle }) => lifecycle.kind === "active",
    ),
  };
}

export async function settleAccessChanges(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    plan: AccessPlan;
    mutation: ControlMutation<"unversioned">;
  }>,
): Promise<Result<readonly AccessGrant[], AccessSettlementError>> {
  const { scope, plan, mutation } = input;
  const { createdAt: now } = mutation.identity;
  const { modes, grants, revocations } = changedSteps(plan);
  const provenance = operatorProvenance(mutation);
  const created = grants.map(({ subject, target }): AccessGrant => ({
    organisationId: scope.organisationId,
    grantId: `grant_${crypto.randomUUID().replaceAll("-", "")}`,
    subject,
    target,
    provenance,
    lifecycle: { kind: "active", revision: 1, activatedAt: now },
  }));
  const { database } = scope;
  const settled = await settle(
    input,
    {
      targetId: "access",
      targetKind: "access_control",
      newLifecycle: "changed",
      reasonCode: "operator_changed_access",
      response: {
        modes: modes.map(({ capabilityId, mode }) => ({ capabilityId, mode })),
        grants: created.map(({ grantId, target }) => ({
          grantId,
          capabilityId: target.capabilityId,
        })),
        revoked: revocations.map(({ grantId }) => grantId),
      },
    },
    [
      ...modes.flatMap(({ capabilityId, mode, policy }) => [
        prepareCapabilityPolicyWrite(
          database,
          { kind: "organisation_execution", scope },
          {
            kind: "change",
            capabilityId,
            expectedRevision: policy.revision,
            mode,
            provenance,
            now,
          },
        ),
        requireOneWrite(scope),
      ]),
      ...created.flatMap((grant) =>
        prepareAccessGrantCreation(database, { ...grant, now }),
      ),
      ...revocations.flatMap((grant) => {
        const [revoked, ...cleanup] = prepareAccessGrantRevocation(
          database,
          grant,
          { reason: "Revoked after operator review.", provenance, now },
        );
        return [revoked, requireOneWrite(scope), ...cleanup];
      }),
    ],
  );
  return settled.ok ? { ok: true, value: created } : settled;
}

export type AccessDefaultsPlan = Readonly<{
  state: OnboardingState;
  modes: readonly Readonly<{
    capabilityId: string;
    mode: "enabled" | "disabled";
  }>[];
  grants: readonly Pick<
    (typeof READ_AND_PROPOSE_ORGANISATION_GRANTS)[number],
    "role" | "capabilityId"
  >[];
}>;

export async function planAccessDefaults(
  scope: OrganisationExecutionScope,
): Promise<AccessDefaultsPlan | null> {
  const current = await readAccess(scope);
  if (current === null) return null;
  const policies = new Set<string>(
    current.policies.map(({ capabilityId }) => capabilityId),
  );
  const grants = new Set(current.grants.map(({ grantId }) => grantId));
  return {
    state: current.state,
    modes: CAPABILITY_CATALOGUE.filter(
      ({ capabilityId }) => !policies.has(capabilityId),
    ).map(({ capabilityId }) => ({
      capabilityId,
      mode: readAndProposeMode(capabilityId),
    })),
    grants: READ_AND_PROPOSE_ORGANISATION_GRANTS.filter(
      ({ grantId }) => !grants.has(grantId),
    ),
  };
}

export async function settleAccessDefaults(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    plan: AccessDefaultsPlan;
    mutation: ControlMutation<"unversioned">;
  }>,
): Promise<Result<true, AccessSettlementError>> {
  const { scope, plan, mutation } = input;
  const { auditEventId, receiptId, createdAt } = mutation.identity;
  return settle(
    input,
    {
      targetId: "read_and_propose@1",
      targetKind: "access_default_profile",
      newLifecycle: "applied",
      reasonCode: "operator_applied_access_defaults",
      response: { profile: "read_and_propose", profileVersion: 1 },
    },
    prepareReadAndProposeAccessDefaults({
      source: scope.database,
      admission: {
        kind: "accepted_mutation",
        scope,
        auditEventId,
        configurationVersion: plan.state.configurationVersion + 1,
      },
      materializationReceiptId: receiptId,
      now: createdAt,
      destination: { kind: "organisation" },
    }),
  );
}

async function readAccess(scope: OrganisationExecutionScope) {
  const source = {
    db: scope.database,
    organisationId: scope.organisationId,
  };
  const state = await readOnboardingState(scope.database, scope.organisationId);
  const [policies, grants] = await Promise.all([
    readOrganisationCapabilityPolicies(source),
    listAccessGrants(source),
  ]);
  return state !== null && policies.ok && grants.ok
    ? { state, policies: policies.value, grants: grants.value }
    : null;
}

async function settle(
  {
    scope,
    plan: { state },
    mutation,
  }: Readonly<{
    scope: OrganisationExecutionScope;
    plan: Readonly<{ state: OnboardingState }>;
    mutation: ControlMutation<"unversioned">;
  }>,
  evidence: Readonly<{
    targetId: string;
    targetKind: string;
    newLifecycle: string;
    reasonCode: string;
    response: Readonly<Record<string, unknown>>;
  }>,
  writes: readonly D1PreparedStatement[],
): Promise<Result<true, AccessSettlementError>> {
  const { database, organisationId } = scope;
  const { scope: receipt, boundary, identity } = mutation;
  const configurationVersion = state.configurationVersion + 1;
  const projectionRevision = state.projectionRevision + 1;
  try {
    await database.withSession("first-primary").batch([
      scope.prepareMutationFence(),
      prepareAccessRevision(database, {
        organisationId,
        expectedProjectionRevision: state.projectionRevision,
        now: identity.createdAt,
      }),
      prepareControlMutationReceiptAfterWrite(database, {
        scope: receipt,
        boundary,
        identity,
        responseStatus: 200,
        responseBody: {
          ok: true,
          revision: projectionRevision,
          configurationVersion,
          ...evidence.response,
        },
      }),
      prepareOnboardingAuditEventAfterWrite(database, identity, {
        organisationId,
        environment: state.environment,
        actorUserId: receipt.userId,
        operation: receipt.operation,
        targetKind: evidence.targetKind,
        targetId: evidence.targetId,
        oldLifecycle: null,
        newLifecycle: evidence.newLifecycle,
        configurationVersion,
        projectionRevision,
        reasonCode: evidence.reasonCode,
      }),
      requireOneWrite(scope),
      ...writes,
    ]);
    return { ok: true, value: true };
  } catch (error) {
    traceWarn("access.change_failed", {
      requestId: newRequestId(),
      organisationId,
      error: errorMessage(error),
    });
    const now = await readOnboardingState(scope.database, scope.organisationId);
    return {
      ok: false,
      error:
        now?.projectionRevision === state.projectionRevision &&
        (await scope.isActive())
          ? "access_write_failed"
          : "access_conflict",
    };
  }
}

function requireOneWrite({
  database,
}: OrganisationExecutionScope): D1PreparedStatement {
  return database.prepare(
    "SELECT CASE WHEN changes() = 1 THEN 1 ELSE json_extract('access_changed', '$') END",
  );
}

function operatorProvenance({
  scope,
  identity,
}: ControlMutation): Variant<GrantProvenance, "operator"> {
  return {
    kind: "operator",
    userId: scope.userId,
    mutationReceiptId: identity.receiptId,
  };
}

function grantKey({
  subject,
  target,
}: Readonly<{ subject: GrantSubject; target: AccessGrantTarget }>): string {
  return canonicalJson({ subject, target });
}
