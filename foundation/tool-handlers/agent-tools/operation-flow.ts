import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  emptyFlowLabel,
  FlowLabel,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import { parseCapabilityKey } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import { authorizeCapabilityUse } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import { parseStoredRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { FlowAnswer, FlowCheck } from "@kiji-kinetics/operations/gate";
import {
  agentCapability,
  type Operation,
  type OperationReaders,
} from "@kiji-kinetics/operations/operation";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { evaluateHarnessFlowSink, turnFlowLabel } from "./session-support";

type FlowEffect = Readonly<{
  capabilityId: string;
  integrationAccountId: string;
  resourceScope: string;
  readers: OperationReaders;
}>;

type TurnFlow = Readonly<{
  authority: RequestAuthority;
  sessionId: string;
  turnId: string;
  label: FlowLabel;
}>;

type AuthorityBoundary = Pick<
  OrganisationExecutionScope,
  "organisationId" | "database" | "accountAccess"
>;

type FlowOperation = Pick<
  Operation,
  "id" | "authority" | "content" | "destination"
>;

const PLATFORM_ACCOUNT = "platform";

async function operationFlowEffect(
  scope: AuthorityBoundary,
  operation: FlowOperation,
  input: unknown,
): Promise<FlowEffect> {
  const { readers } = operation.content;
  return {
    capabilityId: agentCapability(operation),
    integrationAccountId:
      operation.destination?.(input).integrationAccountId ?? PLATFORM_ACCOUNT,
    resourceScope: operation.content.scope,
    readers:
      typeof readers === "string" ? readers : await readers(scope, input),
  };
}

async function turnHoldsAccount(
  { execution, lease, assignment }: TurnContext,
  operation: FlowOperation,
  input: unknown,
): Promise<boolean> {
  const destination = operation.destination?.(input) ?? null;
  if (destination === null) return true;
  for (const key of assignment.authorityPartition.capabilityKeys) {
    const parsed = parseCapabilityKey(key);
    if (
      !parsed.ok ||
      parsed.value.kind !== "provider_resource" ||
      parsed.value.capabilityId !== destination.turnCapability ||
      parsed.value.integrationAccountId !== destination.integrationAccountId ||
      parsed.value.resourceScope !== operation.content.scope
    )
      continue;
    const authorized = await authorizeCapabilityUse({
      db: execution.scope.database,
      accountAccess: execution.scope.accountAccess,
      userAuthority: acceptedExecutionAuthority(
        lease.session.sessionId,
        lease.turn.turnId,
      ),
      action: "execute",
      organisationId: execution.scope.organisationId,
      authority: lease.requestAuthority,
      authorityPartition: assignment.authorityPartition,
      request: { capabilities: [parsed.value] },
    });
    return authorized.ok;
  }
  return false;
}

type TurnContext = Pick<
  SessionToolContext,
  "storage" | "execution" | "lease" | "assignment"
>;

export async function turnOperationFlow(
  context: TurnContext,
  operation: FlowOperation,
  input: unknown,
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
    answer: (await turnHoldsAccount(context, operation, input))
      ? await flowAnswer(
          execution.scope,
          turn,
          await operationFlowEffect(execution.scope, operation, input),
        )
      : "no_account_right",
    context: JSON.stringify({ ...turn, label: turn.label.toJSON() }),
  };
}

export async function storedOperationFlow(
  scope: AuthorityBoundary,
  operation: FlowOperation,
  stored: string,
  input: unknown,
): Promise<FlowAnswer> {
  const turn = await parseTurnFlow(stored);
  return turn === null
    ? "refused"
    : flowAnswer(
        scope,
        turn,
        await operationFlowEffect(scope, operation, input),
      );
}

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
    integrationAccountId: effect.integrationAccountId,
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
