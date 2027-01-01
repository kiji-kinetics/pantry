import type {
  ConversationId,
  ProjectId,
  ProjectRole,
  ProjectDirectory,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId, PersonId } from "@kiji-kinetics/kernel/ids";
import type {
  OperationCardContext,
  OperationContext,
  OperationFact,
  OperationReaders,
  OperationRefusal,
  OperationRun,
  Words,
} from "@kiji-kinetics/operations/operation";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  listOrganisationMembers,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import {
  readConversation,
  type ConversationScope,
  type StoredConversation,
} from "../chat/store";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export const CHAT_ID = Type.Unsafe<ConversationId>({
  type: "string",
  pattern: `^conv_${UUID}$`,
});

export const PROJECT_ID = Type.Unsafe<ProjectId>({
  type: "string",
  pattern: `^project_${UUID}$`,
});

export const PERSON_ID = Type.Unsafe<PersonId>({
  type: "string",
  pattern: "^person_[A-Za-z0-9_-]{1,120}$",
});

export const REVISION = Type.Integer({ minimum: 0 });

export const LABELS = {
  chat: { en: "Chat", ja: "チャット" },
  title: { en: "Title", ja: "タイトル" },
  place: { en: "Place", ja: "場所" },
  pinned: { en: "Pinned", ja: "固定" },
  project: { en: "Project", ja: "プロジェクト" },
  branches: { en: "Branches deleted with it", ja: "一緒に削除される分岐" },
  readers: { en: "Who can read it", ja: "読める人" },
  person: { en: "Person", ja: "メンバー" },
  role: { en: "Role in the project", ja: "プロジェクトでの役割" },
  name: { en: "Name", ja: "名前" },
  brief: { en: "Brief", ja: "概要" },
  records: { en: "Records", ja: "記録" },
  defaultProject: { en: "Default project", ja: "既定のプロジェクト" },
  work: { en: "Case", ja: "ケース" },
  goal: { en: "Goal", ja: "目標" },
  budget: { en: "Token budget", ja: "トークンの上限" },
  state: { en: "State", ja: "状態" },
  evidence: { en: "Evidence", ja: "根拠" },
  chats: { en: "Its chats", ja: "中のチャット" },
} as const satisfies Readonly<Record<string, Words>>;

export const YES: Words = { en: "Yes", ja: "はい" };
export const NO: Words = { en: "No", ja: "いいえ" };
export const NONE: Words = { en: "None", ja: "なし" };

export const CHAT_MISSING = {
  chat_not_found: {
    status: 404,
    words: {
      en: "You cannot open this chat. It is deleted, or it is not shared with you. Nothing changed.",
      ja: "このチャットは開けません。削除されたか、共有されていません。変更していません。",
    },
    agent: "Call chats_read and use a chatId from its list.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export const CHAT_VIEW_ONLY = {
  chat_view_only: {
    status: 409,
    words: {
      en: "You can only read this shared chat. An owner or an editor of its project changes it. Nothing changed.",
      ja: "この共有チャットは閲覧のみです。変更はプロジェクトのオーナーか編集者が行います。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export const CHAT_BUSY = {
  chat_running: {
    status: 409,
    words: {
      en: "The chat works now. Wait until it is ready, or stop it. Nothing changed.",
      ja: "チャットは処理中です。終わるまで待つか、停止してください。変更していません。",
    },
    agent:
      "This is also the answer for the chat that you work in. Tell the person to do it when you are ready.",
  },
  chat_work_unfinished: {
    status: 409,
    words: {
      en: "The chat waits for an answer or has messages that wait. Finish them first. Nothing changed.",
      ja: "チャットに返答待ちか送信待ちのメッセージがあります。先に終わらせてください。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export const HISTORY_CLOSED = {
  chat_history_forbidden: {
    status: 409,
    words: {
      en: "The chat holds content that one of the readers may not read. Nothing changed.",
      ja: "このチャットには、読む人のうち誰かが見られない内容が含まれています。変更していません。",
    },
  },
  chat_history_unavailable: {
    status: 409,
    words: {
      en: "Kiji Pantry could not check the history of the chat. Nothing changed. Try again.",
      ja: "チャットの履歴を確認できませんでした。変更していません。もう一度お試しください。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export const PROJECT_MISSING = {
  project_unavailable: {
    status: 404,
    words: {
      en: "You cannot open this project, or your role in it does not allow this change. Nothing changed.",
      ja: "このプロジェクトを開けないか、あなたの役割ではこの変更ができません。変更していません。",
    },
    agent:
      "Call projects_read and use a projectId from its list. yourRole says what the person may do.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export const PROJECT_RECORD_CLOSED = {
  project_reference_unavailable: {
    status: 422,
    words: {
      en: "One of the records of the project cannot be opened now. Nothing changed.",
      ja: "プロジェクトの記録の1つを開けません。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export type StepContext = OperationCardContext<Env>;

type ScopeOfStep = Pick<StepContext, "scope" | "actor">;

export function askerOf({ scope, actor }: ScopeOfStep): ConversationScope {
  if (actor.kind !== "person")
    throw new Error("A chat or a project changes only for a person");
  return {
    organisationId: scope.organisationId,
    userId: actor.member.userId,
  };
}

export async function stepId(key: string): Promise<string> {
  return `op_${(await sha256Hex(key)).slice(0, 40)}`;
}

export const OVERTAKEN = { kind: "overtaken" } as const;

export type Attempt<Outcome, Refusal extends string> =
  OperationRun<Outcome, Refusal> | typeof OVERTAKEN;

export type NotDone<Refusal extends string> = Exclude<
  Attempt<never, Refusal>,
  { kind: "done" }
>;

export function lookAgain<Input, Outcome, Refusal extends string>(
  attempt: (
    context: OperationContext<Env>,
    input: Input,
  ) => Promise<Attempt<Outcome, Refusal>>,
) {
  return async (
    context: OperationContext<Env>,
    input: Input,
  ): Promise<OperationRun<Outcome, Refusal>> => {
    const first = await attempt(context, input);
    if (first.kind !== "overtaken") return first;
    const second = await attempt(context, input);
    return second.kind === "overtaken" ? { kind: "unavailable" } : second;
  };
}

export function writtenFact(label: Words, after: string): OperationFact {
  return { label, before: null, after, written: true };
}

export function writtenChange(
  label: Words,
  before: string,
  after: string,
): OperationFact {
  return { label, before, after, written: true };
}

export function placeFact(
  {
    projects,
    defaultProjectId,
  }: Pick<ProjectDirectory, "projects" | "defaultProjectId">,
  from: ProjectId,
  to: ProjectId,
): OperationFact | null {
  const nameOf = (place: ProjectId) =>
    projects.find(({ id }) => id === place)?.name ??
    (place === defaultProjectId ? LABELS.defaultProject : null);
  const after = nameOf(to);
  return after === null
    ? null
    : { label: LABELS.project, before: nameOf(from), after, written: true };
}

type ReaderScope = Readonly<{
  organisationId: OrganisationId;
  database: OrganisationDatabase;
}>;

export async function chatReaders(
  { organisationId, database }: ReaderScope,
  { chatId }: Readonly<{ chatId: ConversationId }>,
): Promise<OperationReaders> {
  const row = await database
    .prepare(
      `SELECT access_kind FROM portal_conversation
        WHERE organisation_id = ? AND conversation_id = ?`,
    )
    .bind(organisationId, chatId)
    .first<{ access_kind: string }>();
  return row === null || row.access_kind === "private"
    ? "asker"
    : "every_member";
}

export async function projectReaders(
  { organisationId, database }: ReaderScope,
  { projectId }: Readonly<{ projectId: ProjectId }>,
): Promise<OperationReaders> {
  const row = await database
    .prepare(
      `SELECT access_kind FROM project
        WHERE organisation_id = ? AND project_id = ?`,
    )
    .bind(organisationId, projectId)
    .first<{ access_kind: string }>();
  return row === null || row.access_kind === "personal"
    ? "asker"
    : "every_member";
}

export async function readOpenChat(
  context: StepContext,
  chatId: ConversationId,
): Promise<StoredConversation | null> {
  return readConversation(context.scope.database, askerOf(context), chatId);
}

export async function listMembers({
  scope,
}: Pick<StepContext, "scope">): Promise<readonly OrganisationMember[]> {
  return listOrganisationMembers({
    db: scope.database,
    organisationId: scope.organisationId,
  });
}

export const PROJECT_ROLE_WORDS: Readonly<Record<ProjectRole, Words>> = {
  owner: { en: "Owner", ja: "オーナー" },
  editor: { en: "Editor", ja: "編集者" },
  viewer: { en: "Viewer", ja: "閲覧者" },
};
