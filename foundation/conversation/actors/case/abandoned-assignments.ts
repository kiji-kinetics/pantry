import type { CaseAssignmentLifecycle } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseSessionId,
  type OrganisationId,
  type SessionId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { resolveActiveSessionActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { CaseActor } from "./case-actor";
import { logAbandonSkipped } from "./assignment-census";

type ActiveAssignment = Variant<
  CaseAssignmentLifecycle,
  "assigned" | "running"
>;

type SessionQuiescenceProof = (sessionId: string) => Promise<number | null>;

export function sessionQuiescenceProver(
  env: Env,
  scope: Pick<OrganisationExecutionScope, "organisationId" | "placement">,
  sessions: "canonical" | "transient" = "canonical",
): SessionQuiescenceProof {
  return async function proveQuiescence(raw) {
    const sessionId = parseSessionId(raw);
    if (!sessionId.ok) {
      logAbandonSkipped({ reason: "session_id_invalid" });
      return null;
    }
    const inspectedAt = Date.now();
    try {
      const session = await resolveActiveSessionActorAtPlacement({
        env,
        namespace: env.SESSION,
        placement: scope.placement,
        organisationId: scope.organisationId,
        sessionId: sessionId.value,
        now: inspectedAt,
      });
      if (!session.ok)
        return refused(
          sessionId.value,
          `session_unresolved:${session.error.code}`,
        );
      return await askSession(
        session.value,
        { organisationId: scope.organisationId, sessionId: sessionId.value },
        sessions,
        inspectedAt,
      );
    } catch {
      return refused(sessionId.value, "session_transport_failed");
    }
  };
}

function refused(sessionId: SessionId, reason: string): null {
  traceWarn("case.assignment_abandon_refused", {
    requestId: newRequestId(),
    session_id: sessionId,
    reason,
  });
  return null;
}

type SessionIdentity = Readonly<{
  organisationId: OrganisationId;
  sessionId: SessionId;
}>;

type QuiescenceSession = {
  releaseStoppedTransientTurns(
    input: SessionIdentity,
  ): Promise<
    Result<{ readonly kind: "running" | "idle" }, { readonly code: string }>
  >;
  inspectCanonicalSessionState(input: SessionIdentity): Promise<
    Result<
      {
        readonly quiescence: {
          readonly kind: string;
          readonly blockers?: readonly string[];
        };
      },
      { readonly code: string }
    >
  >;
};

async function askSession(
  session: QuiescenceSession,
  identity: SessionIdentity,
  sessions: "canonical" | "transient",
  inspectedAt: number,
): Promise<number | null> {
  const transient = await session.releaseStoppedTransientTurns(identity);
  if (!transient.ok)
    return transient.error.code === "session_not_initialized"
      ? inspectedAt
      : refused(identity.sessionId, `transient_read:${transient.error.code}`);
  if (transient.value.kind === "running")
    return refused(identity.sessionId, "transient_turn_running");
  if (sessions === "transient") return inspectedAt;
  const state = await session.inspectCanonicalSessionState(identity);
  if (!state.ok)
    return refused(identity.sessionId, `canonical_read:${state.error.code}`);
  return state.value.quiescence.kind === "ready"
    ? inspectedAt
    : refused(
        identity.sessionId,
        `canonical:${state.value.quiescence.kind}:${(state.value.quiescence.blockers ?? []).join("+")}`,
      );
}

export async function recoverAbandonedAssignments(
  input: Readonly<{
    caseActor: Pick<CaseActor, "assignmentLifecycles" | "abandonAssignment">;
    proveQuiescence: SessionQuiescenceProof;
    minimumAgeMs: number;
    now: number;
    mayAbandon?: (lifecycle: ActiveAssignment) => boolean;
  }>,
): Promise<
  Result<
    Readonly<{
      abandoned: readonly ActiveAssignment[];
      active: readonly ActiveAssignment[];
    }>,
    { readonly code: string }
  >
> {
  const lifecycles = await input.caseActor.assignmentLifecycles();
  if (!lifecycles.ok) return { ok: false, error: lifecycles.error };
  const abandoned: ActiveAssignment[] = [];
  const active: ActiveAssignment[] = [];
  for (const lifecycle of lifecycles.value) {
    if (lifecycle.kind === "settled") continue;
    if (
      (input.mayAbandon !== undefined && !input.mayAbandon(lifecycle)) ||
      (lifecycle.kind === "running" &&
        input.now < Number(lifecycle.start.acceptedAt) + input.minimumAgeMs)
    ) {
      active.push(lifecycle);
      continue;
    }
    const { assignment } = lifecycle;
    const inspectedAt = await input.proveQuiescence(assignment.sessionId);
    if (inspectedAt === null) {
      active.push(lifecycle);
      continue;
    }
    const ended = await input.caseActor.abandonAssignment({
      caseId: assignment.caseId,
      assignmentId: assignment.assignmentId,
      sessionId: assignment.sessionId,
      expectedCaseRevision: assignment.caseRevision,
      expectedState: lifecycle.kind,
      expectedStartId:
        lifecycle.kind === "running" ? lifecycle.start.startId : null,
      proof: {
        kind: "session_quiescent",
        sessionId: assignment.sessionId,
        inspectedAt,
      },
      minimumAgeMs: input.minimumAgeMs,
      abandonedAt: Math.max(input.now, inspectedAt),
    });
    if (ended.ok) {
      abandoned.push(lifecycle);
      traceWarn("case.assignment_abandoned", {
        requestId: newRequestId(),
        case_id: assignment.caseId,
        assignment_id: assignment.assignmentId,
        from: lifecycle.kind,
      });
      continue;
    }
    logAbandonSkipped({
      reason: `abandon:${ended.error.code}`,
      case_id: assignment.caseId,
      assignment_id: assignment.assignmentId,
    });
    active.push(lifecycle);
  }
  if (abandoned.length === 0 && active.length === 0)
    logAbandonSkipped({ reason: "no_active_lifecycle" });
  return { ok: true, value: { abandoned, active } };
}
