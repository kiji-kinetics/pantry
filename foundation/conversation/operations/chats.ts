import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type {
  ChatDirectoryResult,
  ConversationId,
  ProjectId,
} from "@kiji-kinetics/control-api";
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
import { orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Type } from "typebox";
import { branchMessageIds } from "../chat/conversation";
import { authorizeConversation } from "../chat/conversation-access";
import {
  countChatBranches,
  deleteArchivedChat,
  readChatDeletion,
} from "../chat/deletion";
import { readChatOrder } from "../chat/directory-move";
import { forkChat } from "../chat/forks";
import { readChatControlAuthority } from "../chat/information-flow";
import { mutateChatDirectory, readProjectDirectory } from "../chat/projects";
import { signalChat } from "../chat/signals";
import {
  CHAT_TITLE_MAX_LENGTH,
  renameConversation,
  spacedOnce,
  updateConversationMetadata,
  type StoredConversation,
} from "../chat/store";
import {
  askerOf,
  CHAT_BUSY,
  CHAT_ID,
  CHAT_MISSING,
  CHAT_VIEW_ONLY,
  chatReaders,
  LABELS,
  NO,
  PROJECT_ID,
  readOpenChat,
  stepId,
  placeFact,
  writtenChange,
  writtenFact,
  YES,
  type StepContext,
} from "./parts";

const TITLE = textLimit(
  Type.String({ minLength: 1, maxLength: CHAT_TITLE_MAX_LENGTH }),
);

const CHAT_STEP = {
  subject: ({ chatId }: Readonly<{ chatId: ConversationId }>) => ({
    type: "chat",
    id: chatId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.chatManage,
    role: "admin",
    readRole: "asker",
  },
  content: {
    scope: "organisation:chats",
    reaches: "organisation",
    readers: "asker",
  },
  readBack: "chat_read",
} as const;

const PLACES = {
  active: { en: "Chat list", ja: "チャット一覧" },
  archived: { en: "Archive", ja: "アーカイブ" },
} as const satisfies Readonly<Record<string, Words>>;

function chatFact({ conversation }: StoredConversation): OperationFact {
  return writtenFact(LABELS.chat, conversation.title);
}

const RENAME_REFUSALS = {
  ...CHAT_MISSING,
  ...CHAT_VIEW_ONLY,
  chat_title_changed: {
    status: 409,
    words: {
      en: "The chat has another title now. Nothing changed. Look at the title and try again.",
      ja: "チャットのタイトルはすでに変わっています。変更していません。確認してからもう一度お試しください。",
    },
    agent: "Call chat_read and give the title that it shows as from.",
  },
  chat_title_invalid: {
    status: 422,
    words: {
      en: "Give the chat a title. Nothing changed.",
      ja: "チャットのタイトルを入力してください。変更していません。",
    },
  },
  chat_full: {
    status: 409,
    words: {
      en: "This chat is too long to change. Start a new chat. Nothing changed.",
      ja: "このチャットは長すぎて変更できません。新しいチャットを始めてください。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type RenameRefusal = keyof typeof RENAME_REFUSALS;

type ChatChange = Readonly<{ chatId: ConversationId; changed: boolean }>;

const CHAT_CHANGE = Type.Object(
  { chatId: CHAT_ID, changed: Type.Boolean() },
  { additionalProperties: false },
);

function sameChat(chatId: ConversationId) {
  return { kind: "done", outcome: { chatId, changed: false } } as const;
}

function isArchived({ metadata }: StoredConversation): boolean {
  return metadata.lifecycle === "archived";
}

function isPinned({ metadata }: StoredConversation): boolean {
  return metadata.pinnedAt !== null;
}

function renameStop(
  { conversation, sharing }: StoredConversation,
  from: string,
): RenameRefusal | null {
  if (sharing.role === "viewer") return "chat_view_only";
  return conversation.title === spacedOnce(from) ? null : "chat_title_changed";
}

export const chatRename = defineOperation({
  id: "chat.rename",
  title: { en: "Rename a chat", ja: "チャットの名前を変更" },
  description:
    "Give one Portal chat of this person another title. Give chatId from chats_read, the new title, and from: the title that the chat has now. The chat that you work in can get a new title too. In a shared chat, every member of its project sees the title.",
  words: {
    en: "rename this chat, call this conversation, change the title, give the chat a name",
    ja: "チャットの名前を変える、タイトルを変更、この会話を〜と呼ぶ",
  },
  ...CHAT_STEP,
  content: { ...CHAT_STEP.content, readers: chatReaders },
  refusals: RENAME_REFUSALS,
  level: 1,
  repeat: "value",
  input: Type.Object(
    { chatId: CHAT_ID, title: TITLE, from: TITLE },
    { additionalProperties: false },
  ),
  outcome: CHAT_CHANGE,
  undo: {
    kind: "operation",
    id: "chat.rename",
    input: ({ chatId, title, from }) => ({ chatId, title: from, from: title }),
  },
  check: ({ title }) =>
    spacedOnce(title) === "" ? "chat_title_invalid" : null,
  card: async (
    context: StepContext,
    { chatId, title, from },
  ): Promise<OperationCard<RenameRefusal, ChatChange>> => {
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    const facts = [
      writtenChange(LABELS.title, stored.conversation.title, spacedOnce(title)),
    ];
    if (stored.conversation.title === spacedOnce(title))
      return { ...sameChat(chatId), kind: "unchanged", facts };
    const stop = renameStop(stored, from);
    return stop === null ? { kind: "card", facts } : refused(stop);
  },
  say: {
    en: ({ changed }, { title }) =>
      changed
        ? `The chat is "${spacedOnce(title)}" now.`
        : "The chat had this title already.",
    ja: ({ changed }, { title }) =>
      changed
        ? `チャットの名前を「${spacedOnce(title)}」に変更しました。`
        : "チャットはすでにこの名前です。",
  },
  run: async (
    context: OperationContext<Env>,
    { chatId, title, from },
  ): Promise<OperationRun<ChatChange, RenameRefusal>> => {
    const { scope, now } = context;
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    if (stored.conversation.title === spacedOnce(title))
      return sameChat(chatId);
    const stop = renameStop(stored, from);
    if (stop !== null) return refused(stop);
    const renamed = await renameConversation(
      scope,
      askerOf(context).userId,
      chatId,
      title,
      stored.revision,
      now,
    );
    if (renamed.ok) return { kind: "done", outcome: { chatId, changed: true } };
    switch (renamed.code) {
      case "chat_not_found":
      case "chat_title_invalid":
        return refused(renamed.code);
      case "chat_capacity_reached":
        return refused("chat_full");
      case "chat_revision_conflict":
        return { kind: "unavailable" };
    }
  },
});

const STATE_REFUSALS = {
  ...CHAT_MISSING,
  chat_archived: {
    status: 409,
    words: {
      en: "This chat is in the archive. Bring it back first. Nothing changed.",
      ja: "このチャットはアーカイブ済みです。先に戻してください。変更していません。",
    },
    agent: "Call chat_set_archived with archived false first.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type StateRefusal = keyof typeof STATE_REFUSALS;

async function changeMetadata(
  context: OperationContext<Env>,
  chatId: ConversationId,
  action: Parameters<typeof updateConversationMetadata>[3],
): Promise<OperationRun<ChatChange, StateRefusal>> {
  const updated = await updateConversationMetadata(
    context.scope,
    askerOf(context).userId,
    chatId,
    action,
    context.now,
  );
  if (updated.ok) return { kind: "done", outcome: { chatId, changed: true } };
  return updated.code === "chat_not_found" || updated.code === "chat_archived"
    ? refused(updated.code)
    : { kind: "unavailable" };
}

export const chatSetArchived = defineOperation({
  id: "chat.set_archived",
  title: {
    en: "Archive a chat or bring it back",
    ja: "チャットをアーカイブ・元に戻す",
  },
  description:
    "Put one Portal chat of this person into the archive, or bring it back to the chat list. Give chatId from chats_read, and archived true or false. An archived chat keeps its messages. For a shared chat it changes only the list of this person. To delete a chat, archive it first and then use chat_delete.",
  words: {
    en: "archive this chat, put the conversation away, clean up my chats, bring the chat back, restore, unarchive",
    ja: "チャットをアーカイブする、片付ける、チャットを整理、アーカイブから戻す、復元する",
  },
  ...CHAT_STEP,
  refusals: STATE_REFUSALS,
  level: 1,
  repeat: "value",
  input: Type.Object(
    { chatId: CHAT_ID, archived: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: CHAT_CHANGE,
  undo: {
    kind: "operation",
    id: "chat.set_archived",
    input: ({ chatId, archived }) => ({ chatId, archived: !archived }),
  },
  card: async (
    context: StepContext,
    { chatId, archived },
  ): Promise<OperationCard<StateRefusal, ChatChange>> => {
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    const facts = [
      chatFact(stored),
      {
        label: LABELS.place,
        before: PLACES[stored.metadata.lifecycle],
        after: PLACES[archived ? "archived" : "active"],
      },
    ];
    return isArchived(stored) === archived
      ? { ...sameChat(chatId), kind: "unchanged", facts }
      : { kind: "card", facts };
  },
  say: {
    en: (_outcome, { archived }) =>
      archived ? "The chat is in the archive." : "The chat is in the list.",
    ja: (_outcome, { archived }) =>
      archived
        ? "チャットはアーカイブにあります。"
        : "チャットは一覧にあります。",
  },
  run: async (
    context: OperationContext<Env>,
    { chatId, archived },
  ): Promise<OperationRun<ChatChange, StateRefusal>> => {
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    return isArchived(stored) === archived
      ? sameChat(chatId)
      : changeMetadata(context, chatId, {
          kind: archived ? "archive" : "restore",
          expectedRevision: stored.revision,
        });
  },
});

export const chatSetPinned = defineOperation({
  id: "chat.set_pinned",
  title: { en: "Pin a chat", ja: "チャットを固定" },
  description:
    "Pin one Portal chat of this person to the top of the chat list, or take the pin away. Give chatId from chats_read, and pinned true or false. Kiji Pantry does not delete a pinned chat for its age, so this also keeps an old chat. It changes only the list of this person.",
  words: {
    en: "pin this chat, keep the conversation at the top, unpin, keep this old chat, do not delete this chat",
    ja: "チャットを固定する、ピン留め、一番上に置く、固定を外す、古いチャットを残す",
  },
  ...CHAT_STEP,
  refusals: STATE_REFUSALS,
  level: 1,
  repeat: "value",
  input: Type.Object(
    { chatId: CHAT_ID, pinned: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: CHAT_CHANGE,
  undo: {
    kind: "operation",
    id: "chat.set_pinned",
    input: ({ chatId, pinned }) => ({ chatId, pinned: !pinned }),
  },
  card: async (
    context: StepContext,
    { chatId, pinned },
  ): Promise<OperationCard<StateRefusal, ChatChange>> => {
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    const facts = [
      chatFact(stored),
      {
        label: LABELS.pinned,
        before: isPinned(stored) ? YES : NO,
        after: pinned ? YES : NO,
      },
    ];
    if (isPinned(stored) === pinned)
      return { ...sameChat(chatId), kind: "unchanged", facts };
    return isArchived(stored)
      ? refused("chat_archived")
      : { kind: "card", facts };
  },
  say: {
    en: (_outcome, { pinned }) =>
      pinned ? "The chat is pinned." : "The chat has no pin.",
    ja: (_outcome, { pinned }) =>
      pinned ? "チャットを固定しています。" : "チャットは固定されていません。",
  },
  run: async (
    context: OperationContext<Env>,
    { chatId, pinned },
  ): Promise<OperationRun<ChatChange, StateRefusal>> => {
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    return isPinned(stored) === pinned
      ? sameChat(chatId)
      : changeMetadata(context, chatId, { kind: pinned ? "pin" : "unpin" });
  },
});

const MOVE_REFUSALS = {
  ...CHAT_MISSING,
  ...CHAT_BUSY,
  chat_destination_unavailable: {
    status: 409,
    words: {
      en: "The chat cannot go there. A shared chat stays in its project, and an archived chat does not move. Nothing changed.",
      ja: "その場所へは移動できません。共有チャットはプロジェクトから移せず、アーカイブ済みのチャットも移動できません。変更していません。",
    },
    agent:
      "Use a projectId of projects_read. To move a shared chat to another shared project, use chat_share.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type MoveRefusal = keyof typeof MOVE_REFUSALS;

type Moved = Readonly<{
  chatId: ConversationId;
  projectId: ProjectId;
  from: ProjectId;
  fromBefore: ConversationId | null;
  changed: boolean;
}>;

type Destination = Readonly<{
  chatId: ConversationId;
  projectId: ProjectId;
  before: ConversationId | null;
}>;

async function readMove(
  context: StepContext,
  stored: StoredConversation,
  { chatId, projectId, before }: Destination,
): Promise<Moved> {
  const scope = askerOf(context);
  const { database } = context.scope;
  const from = stored.placement.projectId;
  const order = await readChatOrder(database, scope, from);
  const fromBefore = order[order.indexOf(chatId) + 1] ?? null;
  return {
    chatId,
    projectId,
    from,
    fromBefore,
    changed: from !== projectId || fromBefore !== before,
  };
}

export const chatMove = defineOperation({
  id: "chat.move",
  title: { en: "Move a chat", ja: "チャットを移動" },
  description:
    "Move one private Portal chat of this person to another project, or to another position in the list of its project. Give chatId from chats_read and projectId from projects_read. before is the chatId that the chat stands above, or null for the end of the list. The chat stays private: to let the members of a project read it, use chat_share. The chat that you work in cannot move to another project while you work.",
  words: {
    en: "move this chat to the project, file the conversation under, put the chat in another folder, reorder my chats",
    ja: "チャットをプロジェクトに移す、別のプロジェクトに入れる、フォルダーに入れる、並べ替える",
  },
  ...CHAT_STEP,
  refusals: MOVE_REFUSALS,
  level: 1,
  repeat: "value",
  input: Type.Object(
    { chatId: CHAT_ID, projectId: PROJECT_ID, before: orNull(CHAT_ID) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      chatId: CHAT_ID,
      projectId: PROJECT_ID,
      from: PROJECT_ID,
      fromBefore: orNull(CHAT_ID),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "chat.move",
    input: (_input, { chatId, from, fromBefore }) => ({
      chatId,
      projectId: from,
      before: fromBefore,
    }),
  },
  check: ({ chatId, before }) =>
    before === chatId ? "chat_destination_unavailable" : null,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<MoveRefusal, Moved>> => {
    const { chatId, projectId } = input;
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    const place = placeFact(
      await readProjectDirectory(context.scope.database, askerOf(context)),
      stored.placement.projectId,
      projectId,
    );
    if (place === null || isArchived(stored))
      return refused("chat_destination_unavailable");
    const facts = [chatFact(stored), place];
    const outcome = await readMove(context, stored, input);
    return outcome.changed
      ? { kind: "card", facts }
      : { kind: "unchanged", facts, outcome };
  },
  say: {
    en: ({ changed, from, projectId }) =>
      !changed
        ? "The chat was there already."
        : from === projectId
          ? "The chat has another position in its project."
          : "The chat is in the other project.",
    ja: ({ changed, from, projectId }) =>
      !changed
        ? "チャットはすでにその場所にあります。"
        : from === projectId
          ? "プロジェクト内でチャットの位置を変えました。"
          : "チャットを別のプロジェクトに移動しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Moved, MoveRefusal>> => {
    const { scope, now, key } = context;
    const asker = askerOf(context);
    const stored = await readOpenChat(context, input.chatId);
    if (stored === null) return refused("chat_not_found");
    const [outcome, directory] = await Promise.all([
      readMove(context, stored, input),
      readProjectDirectory(scope.database, asker),
    ]);
    if (!outcome.changed) return { kind: "done", outcome };
    const moved = await mutateChatDirectory(
      scope,
      asker.userId,
      {
        kind: "move_chat",
        operationId: await stepId(key),
        expectedDirectoryRevision: directory.revision,
        conversationId: input.chatId,
        expectedMembershipRevision: stored.placement.membershipRevision,
        destination: { projectId: input.projectId },
        insertion:
          input.before === null
            ? { kind: "end" }
            : { kind: "before", conversationId: input.before },
      },
      now,
    );
    if (moved.kind === "rejected") return notMoved(moved.code);
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome };
  },
});

function notMoved(
  code: Variant<ChatDirectoryResult, "rejected">["code"],
): Exclude<OperationRun<never, MoveRefusal>, { kind: "done" }> {
  switch (code) {
    case "chat_not_found":
    case "chat_running":
    case "chat_work_unfinished":
    case "chat_destination_unavailable":
      return refused(code);
    default:
      return { kind: "unavailable" };
  }
}

const FORK_REFUSALS = {
  ...CHAT_MISSING,
  chat_fork_boundary_unavailable: {
    status: 409,
    words: {
      en: "A branch starts at a finished answer of Kiji Pantry, and this is not one. Nothing changed.",
      ja: "分岐は完了した回答からのみ作成できます。変更していません。",
    },
    agent: "Use a branchMessageId of chat_read, or null for the last answer.",
  },
  chat_fork_history_forbidden: {
    status: 409,
    words: {
      en: "You may not read a part of the history of this chat now, so a branch cannot start. Nothing changed.",
      ja: "チャットの履歴に現在見られない部分があるため、分岐を作成できません。変更していません。",
    },
  },
  chat_fork_history_unavailable: {
    status: 409,
    words: {
      en: "A part of the history or a file of this chat is not available, so a branch cannot start. Nothing changed.",
      ja: "チャットの履歴かファイルの一部が利用できないため、分岐を作成できません。変更していません。",
    },
  },
  chat_fork_history_erased: {
    status: 409,
    words: {
      en: "This branch is deleted. Start a new one. Nothing changed.",
      ja: "この分岐は削除されています。新しく作成してください。変更していません。",
    },
  },
  chat_fork_history_capacity: {
    status: 409,
    words: {
      en: "The history of this chat is too long for a branch. Nothing changed.",
      ja: "チャットの履歴が長すぎるため、分岐を作成できません。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type ForkRefusal = keyof typeof FORK_REFUSALS;

function branchStart(
  { conversation }: StoredConversation,
  messageId: string | null,
): string | null {
  const answers = branchMessageIds(conversation);
  if (messageId === null) return answers.at(-1) ?? null;
  return answers.includes(messageId) ? messageId : null;
}

type Branched = Readonly<{
  chatId: ConversationId;
  fromChatId: ConversationId;
}>;

export const chatFork = defineOperation({
  id: "chat.fork",
  title: { en: "Start a branch of a chat", ja: "チャットを分岐" },
  description:
    "Start a new private chat that has the history of another chat up to one finished answer. Give chatId from chats_read. messageId is the branchMessageId of an answer from chat_read, or null for the last finished answer. The first chat does not change. The new chat belongs to the person who asked and works alone from there.",
  words: {
    en: "fork this chat, branch the conversation, copy the chat and go on, continue from that answer in a new chat",
    ja: "チャットを分岐する、ここから別のチャットで続ける、会話をコピーする",
  },
  ...CHAT_STEP,
  refusals: FORK_REFUSALS,
  level: 2,
  repeat: "key",
  input: Type.Object(
    { chatId: CHAT_ID, messageId: orNull(RECORD_ID) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { chatId: CHAT_ID, fromChatId: CHAT_ID },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    { chatId, messageId },
  ): Promise<OperationCard<ForkRefusal>> => {
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    return branchStart(stored, messageId) === null
      ? refused("chat_fork_boundary_unavailable")
      : { kind: "card", facts: [chatFact(stored)] };
  },
  say: {
    en: () => "The branch is ready as a new chat.",
    ja: () => "分岐したチャットを作成しました。",
  },
  run: async (
    context: OperationContext<Env>,
    { chatId, messageId },
  ): Promise<OperationRun<Branched, ForkRefusal>> => {
    const { env, scope, key } = context;
    const asker = askerOf(context);
    const [stored, authority] = await Promise.all([
      readOpenChat(context, chatId),
      readChatControlAuthority(scope.database, asker),
    ]);
    if (stored === null || authority === null) return refused("chat_not_found");
    const from = branchStart(stored, messageId);
    if (from === null) return refused("chat_fork_boundary_unavailable");
    const branch = await forkChat(env, scope, asker.userId, authority, chatId, {
      operationId: await stepId(key),
      messageId: from,
    });
    switch (branch.kind) {
      case "ready":
        signalChat(scope, { kind: "conversation", conversationId: chatId });
        return {
          kind: "done",
          outcome: { chatId: branch.conversationId, fromChatId: chatId },
        };
      case "preparing":
        return { kind: "unavailable" };
      case "failed":
      case "rejected":
        return notBranched(branch.code);
    }
  },
});

function notBranched(
  code: string,
): Exclude<OperationRun<never, ForkRefusal>, { kind: "done" }> {
  switch (code) {
    case "chat_not_found":
    case "chat_fork_boundary_unavailable":
    case "chat_fork_history_forbidden":
    case "chat_fork_history_erased":
    case "chat_fork_history_capacity":
      return refused(code);
    case "chat_fork_attachment_forbidden":
      return refused("chat_fork_history_forbidden");
    case "chat_fork_conflict":
      return { kind: "unavailable" };
    default:
      return refused("chat_fork_history_unavailable");
  }
}

const DELETE_REFUSALS = {
  ...CHAT_MISSING,
  ...CHAT_BUSY,
  chat_not_archived: {
    status: 409,
    words: {
      en: "Archive the chat first. Only an archived chat can be deleted. Nothing changed.",
      ja: "先にチャットをアーカイブしてください。削除できるのはアーカイブ済みのチャットだけです。変更していません。",
    },
    agent: "Call chat_set_archived with archived true first, then this again.",
  },
  chat_owner_only: {
    status: 409,
    words: {
      en: "Only an owner of the project can delete this shared chat. Nothing changed.",
      ja: "この共有チャットを削除できるのは、プロジェクトのオーナーだけです。変更していません。",
    },
  },
  chat_delete_unfinished: {
    status: 409,
    words: {
      en: "The chat is closed, but its deletion did not finish. Delete it again to finish it.",
      ja: "チャットは閉じましたが、削除が完了していません。もう一度削除すると完了します。",
    },
    agent: "Call chat_delete again with the same chatId one time.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type DeleteRefusal = keyof typeof DELETE_REFUSALS;

type Deleted = Readonly<{ chatId: ConversationId }>;

const UNFINISHED_DELETION: OperationFact = {
  label: LABELS.chat,
  before: null,
  after: {
    en: "A chat whose deletion did not finish",
    ja: "削除が完了していないチャット",
  },
};

export const chatDelete = defineOperation({
  id: "chat.delete",
  title: { en: "Delete a chat", ja: "チャットを削除" },
  description:
    "Delete one archived Portal chat with its messages, its files and its branches. Nobody can bring it back. Give chatId from chats_read with list archived. An active chat goes into the archive first, with chat_set_archived. If a deletion did not finish, call this again with the same chatId.",
  words: {
    en: "delete this chat, remove the conversation for good, erase a chat, finish the deletion",
    ja: "チャットを削除する、会話を完全に消す、削除を完了する",
  },
  ...CHAT_STEP,
  refusals: DELETE_REFUSALS,
  level: 2,
  repeat: "value",
  readBack: "chats_read",
  input: Type.Object({ chatId: CHAT_ID }, { additionalProperties: false }),
  outcome: Type.Object({ chatId: CHAT_ID }, { additionalProperties: false }),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    { chatId },
  ): Promise<OperationCard<DeleteRefusal, Deleted>> => {
    const { database, organisationId } = context.scope;
    const deletion = await readChatDeletion(database, askerOf(context), chatId);
    if (deletion !== null)
      return deletion.state === "open"
        ? { kind: "card", facts: [UNFINISHED_DELETION] }
        : { kind: "unchanged", facts: [], outcome: { chatId } };
    const stored = await readOpenChat(context, chatId);
    if (stored === null) return refused("chat_not_found");
    const stop = await deletionStop(context, stored);
    if (stop !== null) return refused(stop);
    const branches = await countChatBranches(database, organisationId, chatId);
    return {
      kind: "card",
      facts: [
        chatFact(stored),
        ...(branches === 0
          ? []
          : [
              { label: LABELS.branches, before: null, after: String(branches) },
            ]),
      ],
    };
  },
  say: {
    en: () => "The chat is deleted.",
    ja: () => "チャットを削除しました。",
  },
  run: async (
    context: OperationContext<Env>,
    { chatId },
  ): Promise<OperationRun<Deleted, DeleteRefusal>> => {
    const { env, scope, key } = context;
    const asker = askerOf(context);
    const deletion = await readChatDeletion(scope.database, asker, chatId);
    if (deletion?.state === "done")
      return { kind: "done", outcome: { chatId } };
    let command = deletion;
    if (command === null) {
      const stored = await readOpenChat(context, chatId);
      if (stored === null) return refused("chat_not_found");
      const stop = await deletionStop(context, stored);
      if (stop !== null) return refused(stop);
      command = {
        state: "open",
        operationId: await stepId(key),
        expectedRevision: stored.revision,
      };
    }
    const { operationId, expectedRevision } = command;
    const deleted = await deleteArchivedChat(env, scope, asker.userId, chatId, {
      operationId,
      expectedRevision,
    });
    if (deleted.kind === "rejected")
      return deleted.code === "chat_not_found"
        ? refused(deleted.code)
        : { kind: "unavailable" };
    signalChat(scope, { kind: "organisation" });
    return deleted.kind === "deleted"
      ? { kind: "done", outcome: { chatId } }
      : refused("chat_delete_unfinished");
  },
});

async function deletionStop(
  context: StepContext,
  stored: StoredConversation,
): Promise<DeleteRefusal | null> {
  if (!isArchived(stored)) return "chat_not_archived";
  const { conversation } = stored;
  const access = await authorizeConversation(
    context.scope.database,
    askerOf(context),
    conversation.id,
  );
  if (access === null) return "chat_not_found";
  if (access.role !== "owner") return "chat_owner_only";
  const { work, pendingInputs } = conversation;
  if (work.kind !== "ready" && work.kind !== "failed") return "chat_running";
  return pendingInputs.length > 0 ? "chat_work_unfinished" : null;
}
