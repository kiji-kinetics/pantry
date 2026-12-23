// What an agent reads of the chats and the projects (FND-12). The author
// tells the agent a cutoff in a private chat with a goal, and works with a
// second administrator in a shared project. In a new chat the author asks, in
// English and in Japanese, what was said and what the project holds. The
// second administrator reads the shared chat, and gets the private one as a
// chat that does not exist.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";

import {
  createConversation,
  installMemoryFixture,
  instruct,
  postJson,
} from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";
import { shareProject, sharedConversation } from "./shared-chat-support";

const PRIVATE_CUTOFF = "closes next-day orders at noon";
const SHARED_NOTE = "We need twenty kilos of butter for the weekend.";
const GOAL = "Agree the weekly order with each supplier.";

it(
  "answers what was said in another chat and what a project holds, only to a person who can open it",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, viewer, organisationId, paths } = fixture;
    const told = newConversationId();
    await createConversation(author, told, fixture.route);
    await instruct(author, told, "reads_chat_told");
    const goal = await postJson(
      author,
      `${paths.chat}/conversations/${told}/goal`,
      {
        commandId: "reads_chat_goal",
        expectedRevision: 0,
        command: { kind: "set", objective: GOAL, tokenBudget: 5000 },
      },
    );
    expect(goal.status, JSON.stringify(goal.body)).toBe(200);
    const projectId = await shareProject(fixture);
    const shared = await sharedConversation(fixture, projectId);
    await instruct(author, shared, "reads_chat_shared", SHARED_NOTE);

    const agent = new ReadAgent();
    agent.listen();

    // 1. The author finds the other chats, and reads what was said in one.
    const chats = await agent.ask(fixture, author, {
      question: "Which chats do I have open?",
      tool: "chats_read",
      input: { search: null, list: "active" },
    });
    expect(chats.offeredFirst).not.toContain("chats_read");
    expect(chats.found.slice(0, 3)).toContain("chats_read");
    const listed = rowsOf(chats.answer, "chats");
    expect(listed).toContainEqual(
      expect.objectContaining({ chatId: told, shared: false }),
    );
    expect(listed).toContainEqual(
      expect.objectContaining({
        chatId: shared,
        shared: true,
        project: "Supplier orders",
      }),
    );
    const said = await agent.ask(fixture, author, {
      question: "別のチャットで仕入先について何を話しましたか？",
      tool: "chat_read",
      input: { chatId: told, before: null },
    });
    expect(said.found.slice(0, 3)).toContain("chat_read");
    expect(said.answer).toMatchObject({
      chatId: told,
      goal: { objective: GOAL, state: "active", tokenBudget: 5000 },
      sharing: { shared: false, yourRole: "owner", readers: [] },
      slackDrafts: { drafts: [], more: false },
      messages: [
        {
          from: "person",
          text: expect.stringContaining(PRIVATE_CUTOFF),
          cut: false,
        },
        // The brief of the project that the chat got.
        { from: "notice" },
        { from: "agent" },
      ],
      more: false,
    });

    // 2. The project: its brief, its members and the chat that is filed in it.
    const projects = await agent.ask(fixture, author, {
      question: "Which projects do we have?",
      tool: "projects_read",
    });
    expect(projects.found.slice(0, 3)).toContain("projects_read");
    expect(rowsOf(projects.answer, "projects")).toContainEqual(
      expect.objectContaining({
        projectId,
        name: "Supplier orders",
        shared: true,
        isDefault: false,
        yourRole: "owner",
      }),
    );
    const project = await agent.ask(fixture, author, {
      question: "このプロジェクトのメンバーは誰ですか？",
      tool: "project_read",
      input: { projectId },
    });
    expect(project.found.slice(0, 3)).toContain("project_read");
    expect(project.answer).toMatchObject({
      brief: "Order the supplies of the week together.",
      members: {
        people: expect.arrayContaining([
          expect.objectContaining({ role: "owner" }),
          expect.objectContaining({ role: "editor" }),
        ]),
      },
      work: [{ chatId: shared, origin: "portal_chat" }],
    });

    // 3. The second administrator reads the shared chat with its members. The
    //    private chat is in no list, and its id answers as an unknown one.
    const page = await readOnPage(reviewer, "chats.read", {
      search: null,
      list: "active",
    });
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(JSON.stringify(page.body)).toContain(shared);
    expect(JSON.stringify(page.body)).not.toContain(told);
    const together = await readOnPage(reviewer, "chat.read", {
      chatId: shared,
      before: null,
    });
    expect(together).toMatchObject({
      status: 200,
      body: {
        view: {
          sharing: {
            shared: true,
            yourRole: "editor",
            readers: expect.arrayContaining([
              expect.objectContaining({ role: "owner" }),
            ]),
          },
          messages: [
            { from: "person", text: SHARED_NOTE },
            { from: "notice" },
            { from: "agent" },
          ],
        },
      },
    });
    const hidden = await readOnPage(reviewer, "chat.read", {
      chatId: told,
      before: null,
    });
    expect(hidden.status).toBe(404);
    expect(hidden).toEqual(
      await readOnPage(reviewer, "chat.read", {
        chatId: newConversationId(),
        before: null,
      }),
    );

    // 4. The pages of the chats and the projects are for an administrator.
    const asViewer = await readOnPage(viewer, "projects.read", {});
    expect(asViewer).toMatchObject({
      status: 403,
      body: { error: "organisation_role_insufficient" },
    });

    // 5. A read of a chat with no goal and no work creates no Case actor.
    const silent = newConversationId();
    await createConversation(author, silent, fixture.route);
    const actors = await activeCases(organisationId);
    const empty = await readOnPage(author, "chat.read", {
      chatId: silent,
      before: null,
    });
    expect(empty).toMatchObject({
      status: 200,
      body: { view: { goal: null, messages: [], more: false } },
    });
    expect(await activeCases(organisationId)).toBe(actors);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-chat.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          chats: chats.answer,
          said: said.answer,
          projects: projects.answer,
          project: project.answer,
          secondAdministrator: { together: together.body, hidden },
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

async function activeCases(organisationId: string): Promise<number> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT COUNT(*) AS n FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'case'",
    )
    .bind(organisationId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
