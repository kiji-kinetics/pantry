import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  emptyFlowLabel,
  FlowLabel,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import { parseStoredRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { FlowAnswer, FlowCheck } from "@kiji-kinetics/operations/gate";
import {
  agentCapability,
  type Operation,
} from "@kiji-kinetics/operations/operation";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { evaluateHarnessFlowSink, turnFlowLabel } from "./session-support";

/**
 * The exit check of an operation (FND-07, FND-12). It asks nobody and uses no
 * pass: the gate makes the decision, which freezes the input, so an allow
 * covers that exact step. A decision keeps the context of the check, and the
 * gate makes the same check again after the allow, with the rules of then.
 */

/** Where the input of an operation goes, and who reads it there. */
type FlowEffect = Readonly<{
  capabilityId: string;
  resourceScope: string;
  readers: "every_member" | "asker";
}>;

/** The turn that asked: its authority, its execution and its label. */
type TurnFlow = Readonly<{
  authority: RequestAuthority;
  sessionId: string;
  turnId: string;
  label: FlowLabel;
}>;

type AuthorityBoundary = Pick<
  OrganisationExecutionScope,
  "database" | "accountAccess"
>;

type FlowOperation = Pick<Operation, "id" | "authority" | "content">;

function operationFlowEffect(operation: FlowOperation): FlowEffect {
  return {
    capabilityId: agentCapability(operation),
    resourceScope: operation.content.scope,
    readers: operation.content.readers,
  };
}

/** The check for the turn that asks now, with its context for a decision. */
export async function turnOperationFlow(
  context: Pick<SessionToolContext, "storage" | "execution" | "lease">,
  operation: FlowOperation,
): Promise<FlowCheck> {
  const { execution, lease } = context;
  const turn: TurnFlow = {
    authority: lease.requestAuthority,
    sessionId: String(lease.session.sessionId),
    turnId: String(lease.turn.turnId),
    label: await turnFlowLabel(
      context,
      "Operation information-flow context unavailable",
    ),
  };
  return {
    answer: await flowAnswer(
      execution.scope,
      turn,
      operationFlowEffect(operation),
    ),
    context: JSON.stringify({ ...turn, label: turn.label.toJSON() }),
  };
}

/** The same check again, for a decision that a person allows now. */
export async function storedOperationFlow(
  scope: AuthorityBoundary,
  operation: FlowOperation,
  stored: string,
): Promise<FlowAnswer> {
  const turn = await parseTurnFlow(stored);
  return turn === null
    ? "refused"
    : flowAnswer(scope, turn, operationFlowEffect(operation));
}

/** The turn of a kept context, without its label. */
function parseTurn(value: unknown): Omit<TurnFlow, "label"> | null {
  if (
    !isRecord(value) ||
    typeof value.sessionId !== "string" ||
    typeof value.turnId !== "string"
  )
    return null;
  const authority = parseStoredRequestAuthority(value.authority);
  return authority.ok
    ? {
        authority: authority.value.requestAuthority,
        sessionId: value.sessionId,
        turnId: value.turnId,
      }
    : null;
}

async function parseTurnFlow(stored: string): Promise<TurnFlow | null> {
  const value: unknown = JSON.parse(stored);
  const turn = parseTurn(value);
  if (turn === null || !isRecord(value)) return null;
  const label = await FlowLabel.restore(value.label);
  return label.ok ? { ...turn, label: label.value } : null;
}

/**
 * The turn that asked, and the Connector of its thread. Null for a run of a
 * workflow: it has no chat that learns the end.
 */
export function turnOfStoredFlow(stored: string): Readonly<{
  sessionId: string;
  turnId: string;
  connectorId: string | null;
}> | null {
  const turn = parseTurn(JSON.parse(stored));
  if (turn === null || turn.authority.kind === "workflow") return null;
  const { authority, sessionId, turnId } = turn;
  return {
    sessionId,
    turnId,
    connectorId:
      "connectorId" in authority && authority.connectorId !== null
        ? String(authority.connectorId)
        : null,
  };
}

async function flowAnswer(
  scope: AuthorityBoundary,
  { authority, sessionId, turnId, label }: TurnFlow,
  effect: FlowEffect,
): Promise<FlowAnswer> {
  const sink = {
    kind: "tool_effect" as const,
    destinationAuthority: authority,
    capabilityId: effect.capabilityId,
    integrationAccountId: "platform",
    resourceScope: effect.resourceScope,
    approvalSatisfied: false,
    ...(effect.readers === "every_member"
      ? { readByEveryMember: { sharedWith: [] } }
      : {}),
  };
  const evaluate = (flowLabel: FlowLabel) =>
    evaluateHarnessFlowSink(
      scope.database,
      scope.accountAccess,
      acceptedExecutionAuthority(sessionId, turnId),
      { flowLabel, sink },
    );
  // The rules of the Organisation hold with no content at all.
  const rules = await evaluate(await emptyFlowLabel());
  if (rules.kind !== "allow" && rules.kind !== "approval_required")
    return "refused";
  const decision = await evaluate(label);
  if (decision.kind === "allow") return "passes";
  if (decision.kind !== "deny" && decision.kind !== "approval_required")
    return "refused";
  switch (decision.reason.code) {
    case "audience_not_permitted":
    case "outside_written":
      return "asks";
    case "flow_rule":
      return decision.kind === "approval_required" ? "approval" : "refused";
    default:
      return assertNever(decision.reason.code);
  }
}
