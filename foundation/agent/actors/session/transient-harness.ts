import type { AiWork } from "@kiji-kinetics/control-api/portal/ai-use";
import {
  createTransientGoalExecution,
  type GoalUsageContext,
} from "../session-goal-usage";
import type {
  EmbeddedHarnessConstructionInput,
  HarnessToolHost,
} from "../embedded-harness";
import type {
  AcceptedInputRef,
  AuthorizedHarnessToolResult,
  SessionIdentity,
  SessionContract,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import { readCanonicalSessionForPersistence } from "../agent-session-canonical";
import type { SessionTransientHost } from "./transient-host";
import { parseSessionId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  SessionExecutionAdmission,
  admittedSessionModelRoute,
  admittedSessionToolHost,
} from "../session-execution-admission";
import { digestModelRoute } from "../../models/route";
import {
  runTransientBodyTurn as runTransientBodyTurnWithSinks,
  type TransientBodyTurnSuccess,
} from "./transient-body-turn";
import { selectEmbeddedHarnessAdapterForModelRoute } from "../embedded-harness-adapter";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import {
  authorizedTransientModelLease,
  createEmbeddedHarnessModelRouteLease,
} from "./model-route";
import type { TransientSessionExecution } from "./support";
import {
  KNOWN_ZERO_MODEL_USAGE,
  transientModelAdmissionError,
} from "./transient-turns";
import {
  admitTransientHarnessTurn,
  isTransientHarnessOpen,
  settleTransientHarnessTurn,
  startNoTransientTeardown,
  transientPlacementFailure,
  transientResultModelUsage,
} from "./turn-completion";
import type {
  TransientHarnessTurnInput,
  TransientModelTurnError,
} from "./types";

/**
 * One transient harness turn of a session, bound to the Case input that its
 * caller gives: the Inbox's email and assistant turns, and a one-time read of
 * a record, such as a receipt of the books. Its final message is the body,
 * within the caller's bound. A record image goes to the model after the text.
 */
export async function runTransientHarness(
  execution: SessionExecutionAdmission,
  transient: TransientSessionExecution,
  context: GoalUsageContext,
  identity: SessionIdentity,
  contract: SessionContract,
  input: TransientHarnessTurnInput & Readonly<{ work: AiWork }>,
  toolHost: HarnessToolHost,
  toolRules: EmbeddedHarnessConstructionInput["toolRules"],
  reauthorize: () => Promise<Result<null, Readonly<{ code: string }>>>,
): Promise<Result<TransientBodyTurnSuccess, TransientModelTurnError>> {
  const { env } = context;
  const parsedSessionId = parseSessionId(identity.sessionId);
  if (!parsedSessionId.ok)
    return {
      ok: false,
      error: {
        code: "transient_email_session_identity_invalid",
        modelUsage: null,
      },
    };
  const adapter = selectEmbeddedHarnessAdapterForModelRoute(
    contract.modelRoute,
  );
  // A pinned model that left its list makes no provider request.
  if (!adapter.ok)
    return {
      ok: false,
      error: { code: adapter.error.code, modelUsage: KNOWN_ZERO_MODEL_USAGE },
    };
  const lease = await createEmbeddedHarnessModelRouteLease({
    env: env,
    scope: execution.scope,
    sessionId: parsedSessionId.value,
    modelRoute: contract.modelRoute,
    source: {
      turnId: input.turnId,
      caseId: input.caseId,
      authority: input.requestAuthority,
      work: input.work,
    },
  });
  // No model route lease means no provider request was made.
  if (!lease.ok)
    return {
      ok: false,
      error: { code: lease.error.code, modelUsage: KNOWN_ZERO_MODEL_USAGE },
    };
  const now = Date.now();
  const turnLease: HarnessTurnLease = {
    leaseId: `transient_${input.turnId}`,
    session: identity,
    turn: {
      turnId: input.turnId,
      inputId: input.inputId,
      turnLeaseGeneration: 1,
      budgetRevision: contract.budgetRevision,
    },
    runtimeLease: {
      generation: 1,
      leaseId: `runtime_transient_${input.turnId}`,
    },
    runtimeRevision: contract.runtimeRevision,
    requestAuthority: input.requestAuthority,
    authorityPartitionDigest: input.authorityPartitionDigest,
    issuedAt: now,
    expiresAt: now + input.maxWallMs,
  };
  const modelRouteLease = admittedSessionModelRoute(
    {
      kind: "transient",
      admission: execution,
      lease: turnLease,
      isOpen: isTransientHarnessOpen.bind(null, transient),
    },
    authorizedTransientModelLease(lease.value, reauthorize),
  );
  const acceptedInput: AcceptedInputRef = {
    kind: "case",
    inputId: input.inputId,
    caseId: input.caseId,
    assignmentId: input.assignmentId,
    caseRevision: input.caseRevision,
    contentDigest: input.contentDigest,
    workspaceRevision: input.workspaceRevision,
    contextBundleDigest: input.contextBundleDigest,
  };

  let goalExecution;
  try {
    goalExecution = await createTransientGoalExecution(
      context,
      turnLease,
      input.caseId,
      input.allowanceTokens,
    );
  } catch (error) {
    return { ok: false, error: transientModelAdmissionError(error) };
  }
  try {
    const result = await runTransientBodyTurnWithSinks({
      adapter: adapter.value,
      construction: {
        persistence: { kind: "transient" },
        source: { kind: "fresh" },
        inheritedHistory: [],
        inheritedAttachments: {},
        sessionId: parsedSessionId.value,
        acceptedInput,
        model: contract.modelRoute.model,
        modelTokenAllowance: input.allowanceTokens,
        goalModelCalls: goalExecution.control,
        harnessInstructions: input.harnessInstructions,
        modelRouteLease,
        checkpointBinding: {
          cursor: null,
          modelRouteDigest: await digestModelRoute(contract.modelRoute),
          instructionDigest: await digestCanonical({
            kind: "pantry_transient_email_instructions_v1",
            instructions: input.harnessInstructions,
          }),
          toolCatalogDigest: toolHost.catalogDigest,
          workspaceRevision: input.workspaceRevision,
          policyRevision: String(contract.policyVersion),
        },
        toolRules,
        toolHost: admittedSessionToolHost(
          {
            kind: "transient",
            admission: execution,
            lease: turnLease,
            isOpen: isTransientHarnessOpen.bind(null, transient),
          },
          toolHost,
        ),
        turnLease,
        now: Date.now,
      },
      input: [
        { kind: "text", text: input.turnPrompt },
        ...(input.recordImages ?? []).map((image) => ({
          kind: "record_image" as const,
          dataUrl: image.dataUrl,
          label: image.label,
        })),
      ],
      onTurnStarted: admitTransientHarnessTurn.bind(null, execution, transient),
      onTurnSettled: settleTransientHarnessTurn.bind(null, transient),
      maxBodyChars: input.maxBodyChars,
      maxWallMs: input.maxWallMs,
      teardown: startNoTransientTeardown,
    });
    if (result.ok && goalExecution.state.stop !== null) {
      return {
        ok: false,
        error: {
          code: "transient_goal_stopped",
          modelUsage: result.value.modelUsage,
        },
      };
    }
    return result;
  } finally {
    await goalExecution.close();
  }
}

/**
 * A read-only transient turn: no tools, in a Session that sleeps under the
 * model route that the caller pinned. The Inbox assistant and the receipt read
 * of the Books run here. The caller checks its own authority first, gives the
 * same check again as `reauthorize` for each model call, and parses the body.
 */
export async function runTransientRead(
  host: SessionTransientHost,
  transient: TransientSessionExecution,
  input: TransientHarnessTurnInput &
    Readonly<{
      modelRouteDigest: string;
      work: AiWork;
      /** What the turn reads, for the digest of its empty tool catalogue. */
      readKind: string;
    }>,
  reauthorize: () => Promise<Result<null, Readonly<{ code: string }>>>,
): Promise<Result<TransientBodyTurnSuccess, TransientModelTurnError>> {
  const admitted = await admitTransientSession(
    host,
    input.requestingOrganisationId,
  );
  if (!admitted.ok) return admitted;
  const { execution, lifecycle } = admitted.value;
  if (
    lifecycle.kind !== "sleeping" ||
    (await digestModelRoute(lifecycle.state.contract.modelRoute)) !==
      input.modelRouteDigest
  )
    return {
      ok: false,
      error: { code: "transient_read_session_unavailable", modelUsage: null },
    };
  const toolHost: HarnessToolHost = {
    mode: "hybrid",
    catalogDigest: await digestCanonical({
      kind: input.readKind,
      definitions: [],
    }),
    definitions: [],
    codeMode: { kind: "disabled" },
    executeTool: rejectReadTool,
  };
  const result = await runTransientHarness(
    execution,
    transient,
    {
      env: host.env,
      storage: host.ctx.storage,
      liveRuns: host.liveGoalRuns,
    },
    lifecycle.state.identity,
    lifecycle.state.contract,
    input,
    toolHost,
    host.toolRules,
    reauthorize,
  );
  if (!(await execution.isActive()))
    return transientPlacementFailure(transientResultModelUsage(result));
  return result;
}

async function rejectReadTool(): Promise<AuthorizedHarnessToolResult> {
  const text = "A read has no action or code tools.";
  const digest = await digestCanonical({ text });
  return {
    kind: "read",
    output: { kind: "inline", content: [{ kind: "text", text }], digest },
    authority: { kind: "read", resultDigest: digest },
    status: "failed",
  };
}

type CanonicalSessionLifecycle = Extract<
  Awaited<ReturnType<typeof readCanonicalSessionForPersistence>>,
  { ok: true }
>["value"]["lifecycle"];

/**
 * The start of a transient turn: the Session's execution is active, and its
 * canonical record is read. The caller checks the lifecycle that it needs.
 */
export async function admitTransientSession(
  host: SessionTransientHost,
  organisationId: OrganisationId,
): Promise<
  Result<
    Readonly<{
      execution: SessionExecutionAdmission;
      lifecycle: CanonicalSessionLifecycle;
    }>,
    TransientModelTurnError
  >
> {
  const execution = await SessionExecutionAdmission.resolve(
    host.env,
    host.ctx.storage,
    organisationId,
  );
  if (execution === null || !(await execution.isActive()))
    return {
      ok: false,
      error: transientModelAdmissionError(
        new Error("session_placement_conflict"),
      ),
    };
  const session = await readCanonicalSessionForPersistence(
    host.persistence,
    host.ctx.storage.sql,
    organisationId,
  );
  if (!session.ok)
    return { ok: false, error: { code: session.error.code, modelUsage: null } };
  return {
    ok: true,
    value: { execution, lifecycle: session.value.lifecycle },
  };
}
