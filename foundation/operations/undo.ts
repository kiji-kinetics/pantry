import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { canonicalJson } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { personReaderKey } from "./activity";
import { operationDecider, tellDecisionEnd } from "./answer";
import { readOperationDecision } from "./decisions";
import {
  hasOperationGrant,
  readReceipt,
  roleReaches,
  runOperation,
  type GateAnswer,
} from "./gate";
import {
  decideRoleOf,
  levelOf,
  undoStepOf,
  type Operation,
  type OperationContext,
  type OperationMember,
} from "./operation";

const UNDO_MS = 10 * 60 * 1_000;

type MadeStep = Readonly<{
  operation: Operation<Env>;
  input: unknown;
  outcome: unknown;
}>;

export async function findUndo(
  scope: OrganisationExecutionScope,
  member: OperationMember,
  made: MadeStep,
): Promise<Omit<MadeStep, "outcome"> | null> {
  const undo = undoStepOf(made.operation, made.input, made.outcome);
  if (undo === null) return null;
  const { input } = undo;
  const operation = operationDecider.use().registry.find(undo.id);
  if (operation === null) return null;
  const { level } = levelOf(operation);
  if (
    level === 4 ||
    level > levelOf(made.operation).level ||
    !roleReaches(member.role, decideRoleOf(operation)) ||
    !(await hasOperationGrant(operation, scope, member))
  )
    return null;
  const changesNothing =
    operation.id === made.operation.id &&
    canonicalJson(input) === canonicalJson(made.input);
  return changesNothing || operation.admit(input).kind !== "admitted"
    ? null
    : { operation, input };
}

export async function undoAllowedOperation(
  env: Env,
  given: Readonly<{
    scope: OrganisationExecutionScope;
    organisationId: OrganisationId;
    member: OperationMember;
    decisionId: string;
    now: number;
  }>,
): Promise<Readonly<{
  operation: Operation<Env>;
  answer: GateAnswer;
}> | null> {
  const { scope, member, decisionId, now } = given;
  const decision = await readOperationDecision(
    scope.database,
    given.organisationId,
    decisionId,
    now,
  );
  if (
    decision?.state !== "done" ||
    decision.decidedByUserId !== member.userId ||
    now - decision.decidedAt > UNDO_MS
  )
    return null;
  const allowed = operationDecider.use().registry.find(decision.operation);
  if (allowed === null) return null;
  const context: Omit<OperationContext<Env>, "actor" | "key"> = {
    env,
    scope,
    now,
    guard: (call) => call,
  };
  const receipt = await readReceipt(
    allowed,
    { ...context, key: decisionId },
    member,
    decision.input,
  );
  if (receipt?.kind !== "done") return null;
  const undo = await findUndo(scope, member, {
    operation: allowed,
    input: decision.input,
    outcome: receipt.outcome,
  });
  if (undo === null) return null;
  const answer = await runOperation({
    operation: undo.operation,
    value: undo.input,
    actor: { kind: "person", member, through: "page" },
    context: { ...context, key: `${decisionId}:undo` },
    readerKey: personReaderKey(member.personId),
    turn: null,
    flow: null,
  });
  if (answer.kind === "done")
    await tellDecisionEnd(env, scope, allowed, decision, "undone");
  return { operation: undo.operation, answer };
}
