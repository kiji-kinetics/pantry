import { resolveActiveCaseActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { parseGoalCommandRequest } from "@kiji-kinetics/agent/actors/case-goals";
import { resolveOrganisationModelRoute } from "@kiji-kinetics/agent/models/route";
import type {
  CaseGoalCommand,
  CaseGoalSnapshot,
} from "@kiji-kinetics/contracts";
import type {
  ChatDisclosureFailure,
  ChatGoalSupport,
  ChatGoalView,
  ConversationId,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { deriveDirectCaseIdentities } from "../actors/case-direct-processing";
import type { Conversation } from "./conversation";
import {
  authorizeConversation,
  conversationCaseIdentity,
} from "./conversation-access";
import { checkConversationDisclosure } from "./conversation-disclosure";
import { readConversation, type ConversationScope } from "./store";
import { selectStoredConversationModel } from "./turn/model";

type GoalStop = Readonly<{ code: string }>;

type GoalCase = Readonly<{
  goal: CaseGoalSnapshot;
  change: (
    commandId: string,
    expectedRevision: number,
    command: CaseGoalCommand,
  ) => Promise<Result<CaseGoalSnapshot, GoalStop>>;
}>;

export type OpenChatGoal = GoalCase &
  Readonly<{
    conversation: Conversation;
    support: ChatGoalSupport;
    canEdit: boolean;
    queuedInputs: number;
    execution: ChatGoalView["execution"];
  }>;

export type ChatGoalRefusal =
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "hidden"; failure: ChatDisclosureFailure }>
  | Readonly<{ kind: "stopped"; code: string }>;

export async function openChatGoal(
  env: Env,
  execution: OrganisationExecutionScope,
  scope: ConversationScope,
  conversationId: ConversationId,
): Promise<Result<OpenChatGoal, ChatGoalRefusal>> {
  const db = execution.database;
  const [access, stored] = await Promise.all([
    authorizeConversation(db, scope, conversationId),
    readConversation(db, scope, conversationId),
  ]);
  if (access === null || stored === null)
    return { ok: false, error: { kind: "missing" } };
  const { conversation } = stored;
  const disclosure = await checkConversationDisclosure(
    env,
    execution,
    scope,
    conversation,
    [scope.userId],
    "viewing",
  );
  if (disclosure.kind === "rejected")
    return { ok: false, error: { kind: "hidden", failure: disclosure } };
  const [opened, support] = await Promise.all([
    openGoalCase(env, db, scope, conversationId),
    goalSupport(env, scope.organisationId, conversation),
  ]);
  if (!opened.ok)
    return { ok: false, error: { kind: "stopped", code: opened.error.code } };
  return {
    ok: true,
    value: {
      ...opened.value,
      conversation,
      support,
      canEdit: access.role !== "viewer",
      queuedInputs: conversation.pendingInputs.length,
      execution:
        conversation.work.kind === "ready" ||
        conversation.work.kind === "failed"
          ? "idle"
          : "busy",
    },
  };
}

export async function setAdmittedConversationGoal(
  env: Env,
  database: OrganisationDatabase,
  scope: ConversationScope,
  conversation: Conversation,
  commandId: string,
  objective: string,
  tokenBudget: number,
): Promise<string | null> {
  const support = await goalSupport(env, scope.organisationId, conversation);
  if (support.kind !== "supported") return support.code;
  const opened = await openGoalCase(env, database, scope, conversation.id);
  if (!opened.ok) return opened.error.code;
  const { goal, change } = opened.value;
  if (goal.kind === "present" && goal.goal.objective === objective) return null;
  const changed = await change(commandId, goal.revision, {
    kind: "set",
    objective,
    tokenBudget,
  });
  return changed.ok ? null : changed.error.code;
}

async function openGoalCase(
  env: Env,
  database: OrganisationDatabase,
  scope: ConversationScope,
  conversationId: ConversationId,
): Promise<Result<GoalCase, GoalStop>> {
  const identities = await deriveDirectCaseIdentities(
    await conversationCaseIdentity(database, scope, conversationId),
  );
  if (!identities.ok) return identities;
  const { caseId } = identities.value;
  const identity = { organisationId: scope.organisationId, caseId };
  const owner = await resolveActiveCaseActor({
    env,
    namespace: env.CASE,
    ...identity,
    now: Date.now(),
  });
  if (!owner.ok) return owner;
  const goal = await owner.value.readGoal(identity);
  if (!goal.ok) return goal;
  return {
    ok: true,
    value: {
      goal: goal.value,
      change: async (commandId, expectedRevision, command) => {
        const request = parseGoalCommandRequest({
          ...identity,
          commandId: `${scope.userId}:${commandId}`,
          expectedRevision,
          command,
        });
        return request === null
          ? { ok: false, error: { code: "goal_request_invalid" } }
          : owner.value.applyGoalCommand(request);
      },
    },
  };
}

async function goalSupport(
  env: Env,
  organisationId: OrganisationId,
  conversation: Conversation,
): Promise<ChatGoalSupport> {
  const live = await resolveOrganisationModelRoute({
    env,
    organisationId,
    now: Date.now(),
  });
  if (!live.ok) return { kind: "unavailable", code: live.error.code };
  const selected = selectStoredConversationModel(live.value, conversation);
  if (!selected.ok) return { kind: "unavailable", code: selected.error.code };
  return { kind: "supported", backend: "pi" };
}
