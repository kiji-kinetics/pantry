import {
  isConversationId,
  type ChatGoalCommand,
  type ChatInsertion,
  type ConversationId,
  type ProjectContent,
  type ProjectId,
  type ProjectRole,
} from "@kiji-kinetics/control-api";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { chatText } from "./chat-messages";

type NamedChat = Readonly<{ id: ConversationId; title: string }>;

async function change(
  organisationId: string,
  operation: string,
  input: Readonly<Record<string, unknown>>,
): Promise<void> {
  await requestOperation(organisationId, operation, input, crypto.randomUUID());
}

export function renameChat(
  organisationId: string,
  { id, title: from }: NamedChat,
  title: string,
): Promise<void> {
  return change(organisationId, "chat.rename", { chatId: id, title, from });
}

export function setChatArchived(
  organisationId: string,
  chatId: ConversationId,
  archived: boolean,
): Promise<void> {
  return change(organisationId, "chat.set_archived", { chatId, archived });
}

export function setChatPinned(
  organisationId: string,
  chatId: ConversationId,
  pinned: boolean,
): Promise<void> {
  return change(organisationId, "chat.set_pinned", { chatId, pinned });
}

export function deleteChat(
  organisationId: string,
  chatId: ConversationId,
): Promise<void> {
  return change(organisationId, "chat.delete", { chatId });
}

export function moveChat(
  organisationId: string,
  chatId: ConversationId,
  projectId: ProjectId,
  insertion: ChatInsertion,
): Promise<void> {
  return change(organisationId, "chat.move", {
    chatId,
    projectId,
    before: insertion.kind === "before" ? insertion.conversationId : null,
  });
}

export function shareChat(
  organisationId: string,
  chatId: ConversationId,
  projectId: ProjectId,
  readersRevision: number,
): Promise<void> {
  return change(organisationId, "chat.share", {
    chatId,
    projectId,
    readersRevision,
  });
}

export async function forkChatThread(
  organisationId: string,
  chatId: ConversationId,
  messageId: string,
  idempotencyKey: string,
): Promise<ConversationId> {
  const branch = await requestOperation(
    organisationId,
    "chat.fork",
    { chatId, messageId },
    idempotencyKey,
  );
  if (!isConversationId(branch.chatId))
    throw new Error(chatText().request.startChat);
  return branch.chatId;
}

export function changeChatGoal(
  organisationId: string,
  chatId: ConversationId,
  revision: number,
  { kind, ...values }: ChatGoalCommand["command"],
): Promise<void> {
  return change(organisationId, `chat_goal.${kind}`, {
    chatId,
    revision,
    ...values,
  });
}

export function createProject(
  organisationId: string,
  content: ProjectContent,
): Promise<void> {
  return change(organisationId, "project.create", content);
}

export function editProject(
  organisationId: string,
  project: Readonly<{ id: ProjectId; revision: number }>,
  content: ProjectContent,
): Promise<void> {
  return change(organisationId, "project.edit", {
    projectId: project.id,
    revision: project.revision,
    ...content,
  });
}

export function deleteProject(
  organisationId: string,
  projectId: ProjectId,
): Promise<void> {
  return change(organisationId, "project.delete", { projectId });
}

export function makeDefaultProject(
  organisationId: string,
  projectId: ProjectId,
): Promise<void> {
  return change(organisationId, "project.set_default", { projectId });
}

export function shareProject(
  organisationId: string,
  projectId: ProjectId,
  members: readonly Readonly<{ personId: string; role: ProjectRole }>[],
): Promise<void> {
  return change(organisationId, "project.share", { projectId, members });
}

export function setProjectMember(
  organisationId: string,
  projectId: ProjectId,
  personId: string,
  role: ProjectRole | null,
): Promise<void> {
  return change(organisationId, "project_member.set", {
    projectId,
    personId,
    role,
  });
}

export function moveCaseToProject(
  organisationId: string,
  caseId: string,
  projectId: ProjectId,
): Promise<void> {
  return change(organisationId, "case.move", { caseId, projectId });
}
