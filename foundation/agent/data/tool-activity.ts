import type { AgentActionRecorder } from "@kiji-kinetics/agent-tools/action-record";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import {
  activityReaderKey,
  beginActivity,
} from "@kiji-kinetics/operations/activity";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/** The turn that makes the calls, as the Session knows it. */
type ToolActivityTurn = Readonly<{
  scope: OrganisationExecutionScope;
  caseId: string;
  sessionId: string;
  turnId: string;
  authority: RequestAuthority;
}>;

/**
 * The activity line of one agent tool call that is not a read (FND-09). A
 * tool of an operation writes none here: the gate writes the line of the
 * operation.
 */
export function toolActivityRecorder(
  turn: ToolActivityTurn,
): AgentActionRecorder {
  const { authority } = turn;
  return async (call) => {
    const { settle } = await beginActivity({
      scope: turn.scope,
      key: [turn.sessionId, turn.turnId, call.callId],
      caller: authority.kind === "workflow" ? "workflow" : "agent",
      personId:
        "requesterPersonId" in authority
          ? String(authority.requesterPersonId)
          : null,
      readerKey: activityReaderKey(authority),
      what: { kind: "tool", tool: call.tool, effect: call.effect },
      turn: {
        caseId: turn.caseId,
        sessionId: turn.sessionId,
        turnId: turn.turnId,
        callId: call.callId,
        executionId: call.executionId,
      },
    });
    return settle;
  };
}
