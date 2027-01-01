import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type {
  CaseGoal,
  CaseGoalCommand,
  CaseGoalSnapshot,
} from "@kiji-kinetics/contracts";
import type { ConversationId } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { openChatGoal, type OpenChatGoal } from "../chat/goal";
import {
  askerOf,
  CHAT_ID,
  CHAT_MISSING,
  CHAT_VIEW_ONLY,
  chatReaders,
  HISTORY_CLOSED,
  LABELS,
  lookAgain,
  NONE,
  OVERTAKEN,
  REVISION,
  stepId,
  writtenFact,
  type Attempt,
  type StepContext,
} from "./parts";

const MAX_BUDGET = 4_294_967_295;
const GOAL_TEXT = textLimit(Type.String({ minLength: 1, maxLength: 4000 }));

const REFUSALS = {
  ...CHAT_MISSING,
  ...CHAT_VIEW_ONLY,
  ...HISTORY_CLOSED,
  chat_goal_execution_busy: {
    status: 409,
    words: {
      en: "The chat works now. A goal can start when this work is ready. Nothing changed.",
      ja: "チャットは処理中です。終わってから目標を設定または再開できます。変更していません。",
    },
  },
  chat_goal_no_model: {
    status: 409,
    words: {
      en: "This chat has no AI model that can work on a goal now. Connect an AI provider on the Integrations page. Nothing changed.",
      ja: "このチャットには、目標に取り組めるAIモデルがありません。連携ページでAIプロバイダーを接続してください。変更していません。",
    },
  },
  goal_revision_conflict: {
    status: 409,
    words: {
      en: "The goal changed in the meantime. Nothing changed. Look at it and try again.",
      ja: "目標がすでに変更されています。変更していません。確認してからもう一度お試しください。",
    },
  },
  goal_missing: {
    status: 409,
    words: {
      en: "This chat has no goal. Nothing changed.",
      ja: "このチャットには目標がありません。変更していません。",
    },
  },
  goal_terminal: {
    status: 409,
    words: {
      en: "This goal is complete. Set a new goal. Nothing changed.",
      ja: "この目標は完了しています。新しい目標を設定してください。変更していません。",
    },
  },
  goal_budget_exhausted: {
    status: 409,
    words: {
      en: "The goal used all its tokens. Raise the token budget first. Nothing changed.",
      ja: "目標のトークンを使い切っています。先に上限を上げてください。変更していません。",
    },
    agent:
      "Use chat_goal_set with the same objective and a higher tokenBudget, then resume.",
  },
  goal_usage_pending: {
    status: 409,
    words: {
      en: "The use of some model calls is not known yet, so the goal cannot go on. Nothing changed.",
      ja: "一部のモデル呼び出しの使用量が確定していないため、再開できません。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

const STATES = [
  "none",
  "active",
  "paused",
  "budget_limited",
  "completed",
  "cleared",
] as const;

type GoalState = (typeof STATES)[number];

const STATE_WORDS: Readonly<Record<GoalState, Words>> = {
  none: NONE,
  active: { en: "Works on it", ja: "取り組み中" },
  paused: { en: "Paused", ja: "一時停止中" },
  budget_limited: { en: "Stopped at the token budget", ja: "上限で停止中" },
  completed: { en: "Complete", ja: "完了" },
  cleared: NONE,
};

type GoalChange = Readonly<{
  chatId: ConversationId;
  state: GoalState;
  changed: boolean;
}>;

type GoalInput = Readonly<{ chatId: ConversationId; revision: number | null }>;

const GOAL_INPUT = { chatId: CHAT_ID, revision: orNull(REVISION) };

const GOAL_STEP = {
  refusals: REFUSALS,
  subject: ({ chatId }: GoalInput) => ({ type: "chat", id: chatId }),
  authority: {
    capability: CAPABILITY_KEYS.chatManage,
    role: "admin",
    readRole: "asker",
  },
  content: {
    scope: "organisation:chats",
    reaches: "organisation",
    readers: chatReaders,
  },
  repeat: "value",
  readBack: "chat_read",
  outcome: Type.Object(
    { chatId: CHAT_ID, state: oneOf(STATES), changed: Type.Boolean() },
    { additionalProperties: false },
  ),
} as const;

const REVISION_NOTE =
  "Give chatId from chats_read, and null for revision: a page uses it.";

function presentGoal(snapshot: CaseGoalSnapshot): CaseGoal | null {
  return snapshot.kind === "present" ? snapshot.goal : null;
}

function stateOf(snapshot: CaseGoalSnapshot): GoalState {
  return presentGoal(snapshot)?.state.kind ?? "none";
}

type Opened =
  | Readonly<{ kind: "open"; chat: OpenChatGoal }>
  | Exclude<OperationRun<never, Refusal>, { kind: "done" }>;

async function openGoal(
  context: StepContext,
  { chatId, revision }: GoalInput,
): Promise<Opened> {
  const opened = await openChatGoal(
    context.env,
    context.scope,
    askerOf(context),
    chatId,
  );
  if (!opened.ok)
    switch (opened.error.kind) {
      case "missing":
        return refused("chat_not_found");
      case "hidden":
        return refused(
          opened.error.failure.code === "chat_history_forbidden"
            ? "chat_history_forbidden"
            : "chat_history_unavailable",
        );
      case "stopped":
        return { kind: "unavailable" };
    }
  const chat = opened.value;
  if (!chat.canEdit) return refused("chat_view_only");
  return revision !== null && revision !== chat.goal.revision
    ? refused("goal_revision_conflict")
    : { kind: "open", chat };
}

async function openForCard(
  context: StepContext,
  input: GoalInput,
): Promise<Exclude<Opened, { kind: "unavailable" }>> {
  const opened = await openGoal(context, input);
  if (opened.kind === "unavailable")
    throw new Error("The Case of the chat did not answer");
  return opened;
}

function goalFacts(
  { conversation, goal }: OpenChatGoal,
  next: GoalState,
): readonly OperationFact[] {
  const present = presentGoal(goal);
  return [
    writtenFact(LABELS.chat, conversation.title),
    ...(present === null ? [] : [writtenFact(LABELS.goal, present.objective)]),
    {
      label: LABELS.state,
      before: STATE_WORDS[stateOf(goal)],
      after: STATE_WORDS[next],
    },
  ];
}

type Turned =
  | Readonly<{ kind: "already" }>
  | Readonly<{ kind: "stop"; code: Refusal }>
  | null;

async function goalCard(
  context: StepContext,
  input: GoalInput,
  next: GoalState,
  turn: (chat: OpenChatGoal) => Turned,
  more: readonly OperationFact[] = [],
): Promise<OperationCard<Refusal, GoalChange>> {
  const opened = await openForCard(context, input);
  if (opened.kind === "refused") return opened;
  const { chat } = opened;
  const facts = [...goalFacts(chat, next), ...more];
  const turned = turn(chat);
  if (turned?.kind === "stop") return refused(turned.code);
  return turned === null
    ? { kind: "card", facts }
    : { ...sameGoal(chat), kind: "unchanged", facts };
}

function sameGoal({ conversation, goal }: OpenChatGoal) {
  return {
    kind: "done",
    outcome: { chatId: conversation.id, state: stateOf(goal), changed: false },
  } as const;
}

const NO_MODEL = { kind: "stop", code: "chat_goal_no_model" } as const;

async function changeGoal(
  context: OperationContext<Env>,
  input: GoalInput,
  turn: (chat: OpenChatGoal) => Turned,
  command: CaseGoalCommand,
): Promise<Attempt<GoalChange, Refusal>> {
  const opened = await openGoal(context, input);
  if (opened.kind !== "open") return opened;
  const { chat } = opened;
  const turned = turn(chat);
  if (turned !== null)
    return turned.kind === "stop" ? refused(turned.code) : sameGoal(chat);
  if (
    (command.kind === "set" || command.kind === "resume") &&
    (chat.execution === "busy" || chat.queuedInputs > 0)
  )
    return refused("chat_goal_execution_busy");
  const changed = await chat.change(
    await stepId(context.key),
    chat.goal.revision,
    command,
  );
  if (changed.ok)
    return {
      kind: "done",
      outcome: {
        chatId: input.chatId,
        state: stateOf(changed.value),
        changed: true,
      },
    };
  switch (changed.error.code) {
    case "goal_revision_conflict":
      return OVERTAKEN;
    case "goal_missing":
    case "goal_terminal":
    case "goal_budget_exhausted":
    case "goal_usage_pending":
      return refused(changed.error.code);
    case "goal_execution_running":
      return refused("chat_goal_execution_busy");
    default:
      return { kind: "unavailable" };
  }
}

function openState(
  { goal }: OpenChatGoal,
  already: readonly GoalState[],
): Turned {
  const state = stateOf(goal);
  if (already.includes(state)) return { kind: "already" };
  switch (state) {
    case "none":
    case "cleared":
      return { kind: "stop", code: "goal_missing" };
    case "completed":
      return { kind: "stop", code: "goal_terminal" };
    default:
      return null;
  }
}

const say = (changed: Words, already: Words) => ({
  en: (outcome: GoalChange) => (outcome.changed ? changed : already).en,
  ja: (outcome: GoalChange) => (outcome.changed ? changed : already).ja,
});

function openGoalOf({ goal }: OpenChatGoal): CaseGoal | null {
  const now = presentGoal(goal);
  return now?.state.kind === "completed" ? null : now;
}

const setTurn =
  (given: Pick<CaseGoal, "objective" | "tokenBudget">) =>
  (chat: OpenChatGoal): Turned => {
    if (chat.support.kind !== "supported") return NO_MODEL;
    const now = openGoalOf(chat);
    return now?.objective === given.objective &&
      now.tokenBudget === given.tokenBudget
      ? { kind: "already" }
      : null;
  };

const pauseTurn = (chat: OpenChatGoal): Turned =>
  openState(chat, ["paused", "budget_limited"]);

function resumeTurn(chat: OpenChatGoal): Turned {
  const state = openState(chat, ["active"]);
  if (state !== null) return state;
  if (chat.support.kind !== "supported") return NO_MODEL;
  const goal = presentGoal(chat.goal);
  return goal !== null && goal.tokensUsed >= goal.tokenBudget
    ? { kind: "stop", code: "goal_budget_exhausted" }
    : null;
}

const clearTurn = ({ goal }: OpenChatGoal): Turned =>
  goal.kind === "none" ? { kind: "already" } : null;

const completeTurn = (chat: OpenChatGoal): Turned =>
  openState(chat, ["completed"]);

export const chatGoalSet = defineOperation({
  id: "chat_goal.set",
  title: { en: "Set the goal of a chat", ja: "チャットの目標を設定" },
  description: `Give one Portal chat of this person a goal, and the tokens that Kiji Pantry may use for it. The chat then works on the goal, turn after turn, until the goal is complete or the budget is used. ${REVISION_NOTE} Another objective replaces the goal of now. The same objective with another tokenBudget changes only the budget, and a paused goal stays paused.`,
  words: {
    en: "set a goal, work on this until it is done, keep going until, change the goal, raise the token budget, more tokens for the goal",
    ja: "目標を設定する、終わるまで続けて、目標を変える、トークンの上限を上げる",
  },
  ...GOAL_STEP,
  level: 2,
  input: Type.Object(
    {
      ...GOAL_INPUT,
      objective: GOAL_TEXT,
      tokenBudget: Type.Integer({ minimum: 1, maximum: MAX_BUDGET }),
    },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal, GoalChange>> => {
    const { objective, tokenBudget } = input;
    const opened = await openForCard(context, input);
    if (opened.kind === "refused") return opened;
    const { chat } = opened;
    const running = openGoalOf(chat);
    const facts: readonly OperationFact[] = [
      writtenFact(LABELS.chat, chat.conversation.title),
      {
        label: LABELS.goal,
        before: running?.objective ?? null,
        after: objective,
        written: true,
      },
      {
        label: LABELS.budget,
        before: running === null ? null : String(running.tokenBudget),
        after: String(tokenBudget),
      },
    ];
    const turned = setTurn(input)(chat);
    if (turned?.kind === "stop") return refused(turned.code);
    return turned === null
      ? { kind: "card", facts }
      : { ...sameGoal(chat), kind: "unchanged", facts };
  },
  say: say(
    { en: "The chat has this goal now.", ja: "チャットの目標を設定しました。" },
    {
      en: "The chat had this goal already.",
      ja: "チャットにはすでにこの目標があります。",
    },
  ),
  run: lookAgain((context: OperationContext<Env>, input) =>
    changeGoal(context, input, setTurn(input), {
      kind: "set",
      objective: input.objective,
      tokenBudget: input.tokenBudget,
    }),
  ),
});

export const chatGoalPause = defineOperation({
  id: "chat_goal.pause",
  title: { en: "Pause the goal of a chat", ja: "チャットの目標を一時停止" },
  description: `Stop the work on the goal of one Portal chat of this person for now. The goal keeps its text, its budget and its use. ${REVISION_NOTE} chat_goal_resume starts it again.`,
  words: {
    en: "pause the goal, stop working on the goal for now, hold the goal",
    ja: "目標を一時停止する、目標の作業を止める",
  },
  ...GOAL_STEP,
  level: 1,
  input: Type.Object(GOAL_INPUT, { additionalProperties: false }),
  undo: {
    kind: "operation",
    id: "chat_goal.resume",
    input: ({ chatId }) => ({ chatId, revision: null }),
  },
  card: (context: StepContext, input) =>
    goalCard(context, input, "paused", pauseTurn),
  say: say(
    { en: "The goal is paused.", ja: "目標を一時停止しました。" },
    { en: "The goal did not run.", ja: "目標は動いていませんでした。" },
  ),
  run: lookAgain((context: OperationContext<Env>, input) =>
    changeGoal(context, input, pauseTurn, { kind: "pause" }),
  ),
});

export const chatGoalResume = defineOperation({
  id: "chat_goal.resume",
  title: { en: "Resume the goal of a chat", ja: "チャットの目標を再開" },
  description: `Let one Portal chat of this person work on its paused goal again. It uses tokens of the budget that is left. ${REVISION_NOTE} If the budget is used, give it a higher tokenBudget with chat_goal_set first.`,
  words: {
    en: "resume the goal, go on with the goal, start the goal again",
    ja: "目標を再開する、目標の続きをする",
  },
  ...GOAL_STEP,
  level: 2,
  input: Type.Object(GOAL_INPUT, { additionalProperties: false }),
  undo: {
    kind: "operation",
    id: "chat_goal.pause",
    input: ({ chatId }) => ({ chatId, revision: null }),
  },
  card: (context: StepContext, input) =>
    goalCard(context, input, "active", resumeTurn),
  say: say(
    { en: "The chat works on its goal again.", ja: "目標を再開しました。" },
    {
      en: "The chat works on its goal already.",
      ja: "チャットはすでに目標に取り組んでいます。",
    },
  ),
  run: lookAgain((context: OperationContext<Env>, input) =>
    changeGoal(context, input, resumeTurn, { kind: "resume" }),
  ),
});

export const chatGoalClear = defineOperation({
  id: "chat_goal.clear",
  title: { en: "Clear the goal of a chat", ja: "チャットの目標を削除" },
  description: `Take the goal of one Portal chat of this person away. The chat stays, and it stops its work on the goal. ${REVISION_NOTE} The goal and its use do not come back: to stop for a while, use chat_goal_pause.`,
  words: {
    en: "clear the goal, remove the goal, drop the goal, forget the goal",
    ja: "目標を削除する、目標を取り消す、目標をなくす",
  },
  ...GOAL_STEP,
  level: 2,
  input: Type.Object(GOAL_INPUT, { additionalProperties: false }),
  undo: { kind: "final" },
  card: (context: StepContext, input) =>
    goalCard(context, input, "none", clearTurn),
  say: say(
    { en: "The chat has no goal now.", ja: "目標を削除しました。" },
    { en: "The chat had no goal.", ja: "目標はありませんでした。" },
  ),
  run: lookAgain((context: OperationContext<Env>, input) =>
    changeGoal(context, input, clearTurn, { kind: "clear" }),
  ),
});

export const chatGoalComplete = defineOperation({
  id: "chat_goal.complete",
  title: { en: "Complete the goal of a chat", ja: "チャットの目標を完了" },
  description: `Mark the goal of one Portal chat of this person as complete, with the evidence: what shows that the goal is reached. The chat stops its work on it. ${REVISION_NOTE} It is final: a new goal starts again with chat_goal_set.`,
  words: {
    en: "the goal is done, complete the goal, mark the goal as reached, finish the goal",
    ja: "目標を達成した、目標を完了にする、目標は終わり",
  },
  ...GOAL_STEP,
  level: 2,
  input: Type.Object(
    { ...GOAL_INPUT, evidence: GOAL_TEXT },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: (context: StepContext, { chatId, revision, evidence }) =>
    goalCard(context, { chatId, revision }, "completed", completeTurn, [
      writtenFact(LABELS.evidence, evidence),
    ]),
  say: say(
    { en: "The goal is complete.", ja: "目標を完了にしました。" },
    {
      en: "The goal was complete already.",
      ja: "目標はすでに完了しています。",
    },
  ),
  run: lookAgain(
    (context: OperationContext<Env>, { chatId, revision, evidence }) =>
      changeGoal(context, { chatId, revision }, completeTurn, {
        kind: "complete",
        evidence,
      }),
  ),
});
