import {
  newConversationId,
  newProjectId,
  type ConversationId,
  type ProjectId,
} from "@kiji-kinetics/control-api";
import { expect } from "vitest";
import {
  createConversation,
  post,
  storedConversation,
  type MemoryFixture,
} from "./memory-support";

/** The author opens a project for the week's supplies with the reviewer. */
export async function shareProject(fixture: MemoryFixture): Promise<ProjectId> {
  const { author, reviewer, paths } = fixture;
  const projectId = newProjectId();
  const created = await post(author, paths.projects, {
    kind: "create_project",
    operationId: crypto.randomUUID(),
    projectId,
    content: {
      name: "Supplier orders",
      brief: "Order the supplies of the week together.",
      references: [],
    },
  });
  expect(created.status, await created.clone().text()).toBe(200);
  const shared = await post(author, `${paths.projects}/${projectId}/access`, {
    kind: "share_project",
    operationId: crypto.randomUUID(),
    expectedAccessRevision: 0,
    members: [{ userId: reviewer.userId, role: "editor" }],
  });
  expect(shared.status, await shared.clone().text()).toBe(200);
  return projectId;
}

/** A new chat of the author that every member of the project can read. */
export async function sharedConversation(
  fixture: MemoryFixture,
  projectId: ProjectId,
): Promise<ConversationId> {
  const { author, paths } = fixture;
  const id = newConversationId();
  await createConversation(author, id, fixture.route);
  const stored = await storedConversation(author, id);
  if (stored === null) throw new Error("conversation missing");
  const sharing = await post(
    author,
    `${paths.chat}/conversations/${id}/access`,
    {
      kind: "share_conversation",
      operationId: crypto.randomUUID(),
      expectedRevision: stored.revision,
      projectId,
      expectedProjectAccessRevision: 1,
    },
  );
  expect(sharing.status, await sharing.clone().text()).toBe(200);
  return id;
}
