// The one-time read of the agent: one transient turn in the Session of a Case
// of its own, with no tools and no stored transcript. The Inbox assistant and
// the receipt read of the Books run here. The caller gives the purpose, the
// person's authority, the policy and the turn; this module opens the Case,
// assigns its Session, runs the turn, records one observation with no content,
// and settles the assignment with the exact outcome.
import type {
  EventPrincipal,
  RequestAuthority,
  SessionProposal,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseAssignmentId,
  parseCaseId,
  parseSessionId,
  type ControlSessionId,
  type OrganisationId,
  type SessionId,
} from "@kiji-kinetics/kernel/ids";
import {
  acceptedExecutionAuthority,
  type OrganisationUserAuthority,
} from "@kiji-kinetics/tenancy/organisation-access/access";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { PinnedSessionPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import {
  FlowBinding,
  InformationFlowContext,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import {
  resolveActiveCaseActor,
  resolveActiveSessionActor,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { ensureOrganisationDefaultWorkspace } from "@kiji-kinetics/agent/data/organisation-workspace";
import {
  prepareTurnAuthority,
  prepareTurnContext,
} from "@kiji-kinetics/agent/context/turn-context";
import type { TurnMemoryReader } from "@kiji-kinetics/agent/context/assembly/index";

import { bindOperatorTurnAccess } from "../chat/turn-access";
import { ensureCaseProject } from "../projects/case-project";
import {
  prepareTransientEmailAssignment,
  settleTransientEmailAssignment,
} from "./case-walking-path";

type OneTimeReadError = Readonly<{ code: string }>;

export type OneTimeReadContext = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  /** Whether the actor that runs the read may still run. */
  isActive: () => Promise<boolean>;
}>;

/** The Session actor of the Case, with the transient turns of the areas. */
type ActiveSession = ReturnType<Env["SESSION"]["get"]>;

/** What the turn of a one-time read gets from its Case. */
type OneTimeReadTurn = Readonly<{
  session: ActiveSession;
  /** The budget's wall time of the Case; the turn takes at most this. */
  maxWallMs: number;
  /** The fields of the transient turn that name its Case and its authority. */
  identity: Readonly<{
    requestingOrganisationId: OrganisationId;
    turnId: string;
    inputId: string;
    caseId: string;
    assignmentId: string;
    caseRevision: number;
    contentDigest: string;
    workspaceRevision: string;
    contextBundleDigest: string;
    requestAuthority: RequestAuthority;
    authorityPartitionDigest: string;
  }>;
}>;

export type OneTimeReadInput<T> = Readonly<{
  organisationId: OrganisationId;
  /** The ids of the Case, its Session and its turn: `inbox` gives `case_inbox_<operationId>`. */
  idPrefix: string;
  operationId: string;
  origin: Parameters<typeof ensureCaseProject>[0]["origin"];
  purpose: string;
  objective: string;
  principal: EventPrincipal;
  /**
   * The member who asked, with the control session of the request; or the
   * mailbox agent of a mail turn, which has no control session.
   */
  authority: Variant<RequestAuthority, "control" | "agent_mailbox">;
  controlSessionId: ControlSessionId | null;
  policy: PinnedSessionPolicy;
  memoryReader: TurnMemoryReader;
  /**
   * The read sees its own Case only: no Memory and no workspace search. The
   * person then needs no grant of `context.case.read`.
   */
  ownCaseOnly?: true;
  /** The observation that closes the Case: what happened, with no content. */
  completion: string;
  /** Runs the transient turn in the Session and checks its answer. */
  run: (turn: OneTimeReadTurn) => Promise<Result<T, OneTimeReadError>>;
}>;

/**
 * Runs one one-time read. A refusal before the turn returns its code; the
 * turn's own refusal settles the assignment as failed with that code.
 */
export async function runOneTimeRead<T>(
  context: OneTimeReadContext,
  input: OneTimeReadInput<T>,
): Promise<Result<T, OneTimeReadError>> {
  const { env, scope } = context;
  const { organisationId, operationId, idPrefix } = input;
  const caseId = parseCaseId(`case_${idPrefix}_${operationId}`);
  const sessionId = parseSessionId(`session_${idPrefix}_${operationId}`);
  const assignmentId = parseAssignmentId(
    `assignment_${idPrefix}_${operationId}`,
  );
  if (!caseId.ok || !sessionId.ok || !assignmentId.ok)
    return failure("one_time_read_identity_invalid");
  const workspace = await ensureOrganisationDefaultWorkspace({
    scope,
    archive: env.ARCHIVE,
    now: Date.now(),
  });
  if (!workspace.ok) return failure(workspace.error.code);
  const placed = await ensureCaseProject({
    scope,
    caseId: caseId.value,
    origin: input.origin,
    now: Date.now(),
  });
  if (!placed.ok) return failure(placed.error.code);
  const turnId = `turn_${idPrefix}_${operationId}`;
  const userAuthority = await readerAuthority(scope, input, {
    sessionId: sessionId.value,
    assignmentId: assignmentId.value,
    turnId,
  });
  if (userAuthority === null) return failure("session_origin_conflict");
  const [caseActor, session] = await Promise.all([
    resolveActiveCaseActor({
      env,
      namespace: env.CASE,
      organisationId,
      caseId: caseId.value,
      now: Date.now(),
    }),
    resolveActiveSessionActor({
      env,
      namespace: env.SESSION,
      organisationId,
      sessionId: sessionId.value,
      now: Date.now(),
    }),
  ]);
  if (!caseActor.ok || !session.ok) return failure("one_time_read_unavailable");
  const ensured = await caseActor.value.ensure({
    identity: { organisationId, caseId: caseId.value },
    purpose: input.purpose,
    workspaceRevision: workspace.value.revision,
    lifecycle: { kind: "open", openedAt: Date.now() },
  });
  if (!ensured.ok) return failure(ensured.error.code);
  const preparedContext = await prepareTurnContext({
    db: scope.database,
    accountAccess: scope.accountAccess,
    userAuthority,
    action: "execute",
    organisationId,
    caseId: caseId.value,
    assignmentId: assignmentId.value,
    sessionId: sessionId.value,
    requestAuthority: input.authority,
    policy: input.policy,
    query: input.objective,
    now: Date.now(),
    tailReader: caseActor.value,
    memoryReader: input.memoryReader,
    ...(input.ownCaseOnly === true ? { ownChatCase: ownCase } : {}),
  });
  if (!preparedContext.ok) return failure(preparedContext.error.code);
  const inputId = `input_${idPrefix}_${operationId}`;
  const prepared = await prepareTransientEmailAssignment({
    env,
    scope,
    isActive: context.isActive,
    projectContext: null,
    evidenceDependency: { kind: "source_only" },
    pinnedAgent: null,
    caseActor: caseActor.value,
    session: session.value,
    organisationId,
    requestId: newRequestId(),
    sessionId: sessionId.value,
    caseId: caseId.value,
    inputId,
    assignmentId: assignmentId.value,
    purpose: input.purpose,
    objective: input.objective,
    principal: input.principal,
    policy: input.policy,
    workspaceRevisionReceipt: workspace.value,
    receivedAt: Date.now(),
    turnAuthority: preparedContext.value.turnAuthority,
    revalidateTurnAuthority: prepareTurnAuthority.bind(null, {
      db: scope.database,
      accountAccess: scope.accountAccess,
      userAuthority,
      action: "execute",
      organisationId,
      requestAuthority: input.authority,
      policy: input.policy,
    }),
    context: preparedContext.value.context,
  });
  if (!prepared.ok) return failure(prepared.error.code);
  const { assignment, startId, budget } = prepared.value;
  const bundleDigest = preparedContext.value.context.bundleDigest;
  let disposition: Parameters<
    typeof settleTransientEmailAssignment
  >[0]["disposition"] = {
    kind: "failed",
    code: "one_time_read_failed",
    settledAt: Date.now(),
  };
  try {
    const result = await input.run({
      session: session.value,
      maxWallMs: budget.maxWallMs,
      identity: {
        requestingOrganisationId: organisationId,
        turnId,
        inputId,
        caseId: caseId.value,
        assignmentId: assignmentId.value,
        caseRevision: assignment.caseRevision,
        contentDigest: bundleDigest,
        workspaceRevision: workspace.value.revision,
        contextBundleDigest: bundleDigest,
        requestAuthority: input.authority,
        authorityPartitionDigest: assignment.authority.authorityPartitionDigest,
      },
    });
    if (!result.ok) {
      disposition = {
        kind: "failed",
        code: result.error.code,
        settledAt: Date.now(),
      };
      return result;
    }
    const flow = await InformationFlowContext.create({
      organisationId,
      sessionId: sessionId.value,
      authorityPartitionDigest: assignment.authority.authorityPartitionDigest,
    });
    if (!flow.ok) return failure("one_time_read_unavailable");
    const proposal: SessionProposal = {
      proposalId: `proposal_${idPrefix}_${operationId}`,
      assignmentId: assignmentId.value,
      caseId: caseId.value,
      sessionId: sessionId.value,
      turnId,
      basedOnRevision: assignment.caseRevision,
      entries: [
        {
          kind: "observation",
          entryId: `entry_${idPrefix}_${operationId}`,
          content: { kind: "text", text: input.completion },
        },
      ],
      requestedEffects: [],
    };
    const accepted = await caseActor.value.acceptSessionProposal({
      proposal,
      requestAuthority: input.authority,
      acceptedAt: Date.now(),
      flowBinding: FlowBinding.fromContext(flow.value, turnId).toJSON(),
    });
    if (!accepted.ok || accepted.value.disposition.kind !== "accepted")
      return failure("one_time_read_completion_failed");
    disposition = {
      kind: "completed",
      proposalId: proposal.proposalId,
      settledAt: Date.now(),
    };
    return result;
  } finally {
    const settled = await settleTransientEmailAssignment({
      caseActor: caseActor.value,
      assignment,
      startId,
      disposition,
    });
    if (!settled.ok) throw new Error("one_time_read_completion_failed");
  }
}

/**
 * The user authority of the read: a member's control session, bound to the
 * turn as a chat turn is; or, for the mailbox agent, the accepted execution
 * of the read's own assignment, as a mail turn has. Null when the member's
 * session cannot bind.
 */
async function readerAuthority(
  scope: OrganisationExecutionScope,
  input: Pick<OneTimeReadInput<unknown>, "authority" | "controlSessionId">,
  ids: Readonly<{ sessionId: SessionId; assignmentId: string; turnId: string }>,
): Promise<OrganisationUserAuthority | null> {
  if (input.authority.kind === "agent_mailbox")
    return acceptedExecutionAuthority(ids.sessionId, ids.assignmentId);
  if (input.controlSessionId === null) return null;
  const bound = await bindOperatorTurnAccess(
    scope,
    ids.sessionId,
    ids.turnId,
    input.authority,
    { kind: "control_session", controlSessionId: input.controlSessionId },
  );
  return bound
    ? {
        kind: "authenticated_session",
        nativeSessionId: input.controlSessionId,
      }
    : null;
}

/** The Case of a one-time read is the person's own: the read opened it. */
async function ownCase(): Promise<boolean> {
  return true;
}

function failure(code: string): Result<never, OneTimeReadError> {
  return { ok: false, error: { code } };
}
