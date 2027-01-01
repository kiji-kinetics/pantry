import { expect } from "vitest";
import {
  isConversationId,
  isProjectId,
  newConversationId,
  type ConversationId,
  type ProjectContent,
  type ProjectId,
  type ProjectRole,
  type UserId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { readActiveOrganisationMembership } from "@kiji-kinetics/tenancy/data/control-plane";

import { createConversation, type Member } from "./memory-support";
import { operate } from "./operation-support";
import { fixtureDatabase } from "./organisation-database";

export type Presser = Pick<Member, "organisationId" | "session">;

type Outcome = Readonly<Record<string, unknown>>;

export async function press(
  person: Presser,
  operation: string,
  input: unknown,
  key?: string,
): Promise<Outcome> {
  const { status, body } = await operate(person, person, operation, input, key);
  expect(status, `${operation}: ${JSON.stringify(body)}`).toBe(200);
  if (!isRecord(body) || !isRecord(body.outcome))
    throw new Error(`${operation} has no outcome`);
  return body.outcome;
}

export async function refusalOf(
  person: Presser,
  operation: string,
  input: unknown,
): Promise<unknown> {
  const { status, body } = await operate(person, person, operation, input);
  expect(status, JSON.stringify(body)).toBeGreaterThanOrEqual(400);
  return isRecord(body) ? body.error : null;
}

async function personIdOf(
  organisationId: Presser["organisationId"],
  userId: UserId,
): Promise<string> {
  const membership = await readActiveOrganisationMembership(
    fixtureDatabase(),
    organisationId,
    userId,
  );
  if (membership === null) throw new Error("The person is not a member");
  return membership.personId;
}

export async function createProject(
  person: Presser,
  content: Partial<ProjectContent> & Pick<ProjectContent, "name">,
): Promise<ProjectId> {
  const { projectId } = await press(person, "project.create", {
    brief: "",
    references: [],
    ...content,
  });
  if (!isProjectId(projectId)) throw new Error("No project was made");
  return projectId;
}

type ProjectPerson = Readonly<{ userId: UserId; role: ProjectRole }>;

export async function shareProject(
  person: Presser,
  projectId: ProjectId,
  people: readonly ProjectPerson[],
): Promise<void> {
  await press(person, "project.share", {
    projectId,
    members: await Promise.all(
      people.map(async ({ userId, role }) => ({
        personId: await personIdOf(person.organisationId, userId),
        role,
      })),
    ),
  });
}

export async function createSharedProject(
  person: Presser,
  content: Parameters<typeof createProject>[1],
  people: readonly ProjectPerson[],
): Promise<ProjectId> {
  const projectId = await createProject(person, content);
  await shareProject(person, projectId, people);
  return projectId;
}

export async function setProjectMember(
  person: Presser,
  projectId: ProjectId,
  userId: UserId,
  role: ProjectRole | null,
): Promise<void> {
  await press(person, "project_member.set", {
    projectId,
    personId: await personIdOf(person.organisationId, userId),
    role,
  });
}

export async function shareChat(
  person: Presser,
  chatId: ConversationId,
  projectId: ProjectId,
): Promise<void> {
  await press(person, "chat.share", {
    chatId,
    projectId,
    readersRevision: null,
  });
}

export async function openSharedChat(
  person: Member,
  route: Parameters<typeof createConversation>[2],
  projectId: ProjectId,
): Promise<ConversationId> {
  const chatId = newConversationId();
  await createConversation(person, chatId, route);
  await shareChat(person, chatId, projectId);
  return chatId;
}

export async function pinChat(
  person: Presser,
  chatId: ConversationId,
  pinned = true,
): Promise<void> {
  await press(person, "chat.set_pinned", { chatId, pinned });
}

export async function archiveChat(
  person: Presser,
  chatId: string,
  archived = true,
): Promise<void> {
  await press(person, "chat.set_archived", { chatId, archived });
}

export async function deleteArchivedChat(
  person: Presser,
  chatId: ConversationId,
): Promise<void> {
  await archiveChat(person, chatId);
  await press(person, "chat.delete", { chatId });
}

export function setChatGoal(
  person: Presser,
  chatId: string,
  objective: string,
  tokenBudget: number,
): Promise<Outcome> {
  return press(person, "chat_goal.set", {
    chatId,
    revision: null,
    objective,
    tokenBudget,
  });
}

export async function forkChat(
  person: Presser,
  chatId: string,
  messageId: string | null,
): Promise<ConversationId> {
  const branch = await press(person, "chat.fork", { chatId, messageId });
  if (!isConversationId(branch.chatId)) throw new Error("No branch was made");
  return branch.chatId;
}
