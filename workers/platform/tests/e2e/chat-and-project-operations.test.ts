import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  isConversationId,
  newConversationId,
  type ConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { NO_FILTER } from "./agent-action-record-support";
import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { commerceHeaders } from "./commerce-support";
import {
  createConversation,
  installMemoryFixture,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  grantToRoles,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  createProject,
  createSharedProject,
  press,
  refusalOf,
  setProjectMember,
  shareChat,
} from "./project-support";
import { readOnPage, rowsOf } from "./read-journey-support";

const TITLE = "Butter price, private notes";
const PLAN = "Plan of the chestnut week";
const NOTE = "The mill offers butter at 980 yen. Keep this between us.";
const WHOLE_SHOP = { ...NO_FILTER, scope: "organisation" };
const UNCHANGED_SETTINGS = {
  language: null,
  mode: null,
  theme: null,
  kitchenMode: null,
  kitchenLabels: null,
  kitchenSmallMap: null,
  recipesShowMethod: null,
};

it(
  "orders the chats, projects and settings of the person who asks, and shows another reader nothing of a private chat",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, route } = fixture;
    await grantToRoles(owner, [
      CAPABILITY_KEYS.contextCaseRead,
      CAPABILITY_KEYS.chatManage,
      CAPABILITY_KEYS.chatShare,
      CAPABILITY_KEYS.projectManage,
      CAPABILITY_KEYS.memberPreferencesSet,
    ]);
    const model = new ChatSteps();
    model.install();
    const notes = newConversationId();
    const desk = newConversationId();
    const room = newConversationId();
    const plan = newConversationId();
    const look = newConversationId();
    const apart = newConversationId();
    for (const id of [notes, desk, room, plan, look])
      await createConversation(owner, id, route);
    await model.turn(fixture, owner, notes, NOTE, [
      model.tell("I keep the price in this chat."),
    ]);

    const agentDoes = async (
      chat: ConversationId,
      request: string,
      tool: string,
      input: Record<string, unknown>,
    ): Promise<unknown> => {
      await model.turn(fixture, owner, chat, request, [
        model.find(tool),
        model.call(tool, input),
        model.reply("Here is the result."),
      ]);
      return model.lastValue();
    };
    const onlyCard = async (): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, owner);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error(model.lastOutput());
      return card;
    };
    const answer = async (
      chat: ConversationId,
      card: PendingOperation,
      given: "allow" | "refuse",
    ): Promise<unknown> => {
      model.add(model.tell("Understood."));
      const decided = await decideOperation(fixture, owner, card, given);
      expect(decided.status, JSON.stringify(decided.body)).toBe(200);
      await agentKnowsTheEnd(owner, chat);
      expect(model.left()).toBe(0);
      return decided.body;
    };

    const agentAsks = async (
      request: string,
      tool: string,
      input: Record<string, unknown>,
    ): Promise<Readonly<Record<string, unknown>>> => {
      expect(await agentDoes(desk, request, tool, input)).toMatchObject({
        kind: "operation_staged",
      });
      const body = await answer(desk, await onlyCard(), "allow");
      if (!isRecord(body) || !isRecord(body.outcome))
        throw new Error(`${tool} has no outcome`);
      return body.outcome;
    };

    const found = await agentDoes(desk, "Find my chats.", "chats_read", {
      search: null,
      list: "active",
    });
    const before = rowsOf(found, "chats").find(
      (row) => isRecord(row) && row.chatId === notes,
    );
    if (!isRecord(before)) throw new Error("The agent does not see the chat");

    const renamed = await agentAsks(
      `Call the chat about the mill "${TITLE}".`,
      "chat_rename",
      { chatId: notes, title: TITLE, from: before.title },
    );
    expect(renamed).toMatchObject({ chatId: notes, changed: true });
    expect(await titleOf(owner, notes)).toBe(TITLE);

    expect(
      await agentDoes(
        desk,
        "Make a project for the autumn menu.",
        "project_create",
        {
          name: "Autumn menu",
          brief: "Plan the chestnut range.",
          references: [],
        },
      ),
    ).toMatchObject({ kind: "operation_staged" });
    const create = await onlyCard();
    expect(create).toMatchObject({
      operation: "project.create",
      level: 2,
      facts: [{ after: "Autumn menu", written: true }, {}],
    });
    await answer(desk, create, "allow");
    const autumn = rowsOf(await view(owner, "projects.read", {}), "projects")
      .filter(isRecord)
      .find(({ name }) => name === "Autumn menu");
    if (autumn === undefined) throw new Error("The project is missing");

    const moved = await agentAsks(
      "Put the chat about the butter into the project.",
      "chat_move",
      { chatId: notes, projectId: autumn.projectId, before: null },
    );
    expect(moved).toMatchObject({
      projectId: autumn.projectId,
      changed: true,
    });
    expect(
      await view(owner, "project.read", { projectId: autumn.projectId }),
    ).toMatchObject({ work: [{ chatId: notes, title: TITLE }] });
    const back = {
      chatId: notes,
      projectId: moved.from,
      before: moved.fromBefore,
    };
    expect(await press(owner, "chat.move", back)).toMatchObject({
      changed: true,
    });
    expect(await press(owner, "chat.move", back)).toMatchObject({
      changed: false,
    });

    const kitchen = await createSharedProject(
      owner,
      { name: "Kitchen team", brief: "What the kitchen needs this week." },
      [{ userId: admin.userId, role: "editor" }],
    );
    await shareChat(owner, room, kitchen);
    await model.turn(
      fixture,
      owner,
      room,
      "Share my notes about the butter with the kitchen team.",
      [
        model.find("chat_share"),
        model.call("chat_share", {
          chatId: notes,
          projectId: kitchen,
          readersRevision: null,
        }),
        model.reply("These notes stay private."),
      ],
    );
    expect(model.lastOutput()).toContain("one of the readers may not read");
    expect(model.lastOutput()).not.toContain(TITLE);
    expect(await waitingOperations(fixture, owner)).toEqual([]);

    await press(owner, "chat.rename", {
      chatId: plan,
      title: PLAN,
      from: await titleOf(owner, plan),
    });
    expect(
      await agentDoes(
        room,
        "Then share the plan of the week with them.",
        "chat_share",
        { chatId: plan, projectId: kitchen, readersRevision: null },
      ),
    ).toMatchObject({ kind: "operation_staged" });
    expect(model.lastOutput()).not.toContain(PLAN);
    const share = await onlyCard();
    expect(share).toMatchObject({
      operation: "chat.share",
      subject: { type: "chat", id: plan },
      facts: [{ after: PLAN, written: true }, { after: "Kitchen team" }, {}],
    });
    const [ownersCard, adminsCard] = await Promise.all(
      [owner, admin].map((person) => cardInChat(fixture, person, room)),
    );
    expect(ownersCard).toMatchObject({ mayDecide: true, facts: share.facts });
    expect(adminsCard).toMatchObject({
      id: share.id,
      mayDecide: false,
      facts: [],
    });
    expect(adminsCard).not.toHaveProperty("subject");
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    const taken = await decideOperation(fixture, admin, share, "allow");
    expect(taken.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(taken.body)).not.toContain(PLAN);
    const roomPrompt = await model.turn(
      fixture,
      admin,
      room,
      "What did you do in this chat?",
      [model.tell("I can tell you about the kitchen only.")],
    );
    for (const hidden of [TITLE, PLAN, "chat.share"])
      expect(roomPrompt).not.toContain(hidden);
    await answer(room, share, "refuse");
    for (const chat of [notes, plan]) expect(await seen(admin, chat)).toBe(404);

    const rename = { chatId: notes, title: "Mine now", from: TITLE };
    const byAdmin = await operate(fixture, admin, "chat.rename", rename);
    expect(byAdmin).toMatchObject({
      status: 404,
      body: { error: "chat_not_found" },
    });
    expect(byAdmin.body).toMatchObject(
      (
        await operate(fixture, admin, "chat.rename", {
          ...rename,
          chatId: newConversationId(),
        })
      ).body as object,
    );
    const byViewer = await operate(fixture, viewer, "chat.rename", rename);
    expect(byViewer.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    const stale = await operate(fixture, owner, "chat.share", {
      chatId: plan,
      projectId: kitchen,
      readersRevision: 0,
    });
    expect(stale.body).toMatchObject({ error: "chat_readers_changed" });
    await shareChat(owner, plan, kitchen);
    expect(await seen(admin, plan)).toBe(200);
    const again = { chatId: plan, projectId: kitchen, readersRevision: null };
    expect(await press(owner, "chat.share", again)).toMatchObject({
      changed: false,
    });
    await setProjectMember(owner, kitchen, admin.userId, null);
    expect(await seen(admin, plan)).toBe(404);

    const said = await view(owner, "chat.read", {
      chatId: notes,
      before: null,
    });
    const branchMessageId = rowsOf(said, "messages")
      .filter(isRecord)
      .find(({ from }) => from === "agent")?.branchMessageId;
    const { chatId: branch } = await agentAsks(
      "Continue from your answer about the butter in a new chat.",
      "chat_fork",
      { chatId: notes, messageId: branchMessageId },
    );
    if (!isConversationId(branch)) throw new Error("The branch has no chat");
    expect(
      JSON.stringify(
        await view(owner, "chat.read", { chatId: branch, before: null }),
      ),
    ).toContain("980 yen");

    const open = await operate(fixture, owner, "chat.delete", {
      chatId: branch,
    });
    expect(open).toMatchObject({
      status: 409,
      body: { error: "chat_not_archived" },
    });
    await agentAsks("Archive the new chat.", "chat_set_archived", {
      chatId: branch,
      archived: true,
    });
    await agentAsks("Delete it for good.", "chat_delete", { chatId: branch });
    expect(await seen(owner, branch)).toBe(404);

    const dark = await agentDoes(
      look,
      "Make my screen dark.",
      "preferences_set",
      { ...UNCHANGED_SETTINGS, mode: "dark" },
    );
    expect(dark).toMatchObject({
      kind: "operation_done",
      outcome: { before: { mode: "system", language: null }, changed: true },
    });
    const settings = await view(owner, "preferences.read", {});
    expect(JSON.stringify(settings)).toContain('"dark"');
    const adminSettings = await view(admin, "preferences.read", {});
    expect(JSON.stringify(adminSettings)).not.toContain('"dark"');
    const light = (dark as Readonly<{ outcome: { before: unknown } }>).outcome
      .before;
    expect(await press(owner, "preferences.set", light)).toMatchObject({
      before: { mode: "dark" },
      changed: true,
    });
    expect(await press(owner, "preferences.set", light)).toMatchObject({
      changed: false,
    });

    const gone = { projectId: autumn.projectId };
    await press(owner, "project.delete", gone);
    expect(await refusalOf(owner, "project.delete", gone)).toBe(
      "project_unavailable",
    );
    expect((await readOnPage(owner, "project.read", gone)).status).toBe(404);

    const lines = await agentDoes(
      look,
      "What did I change in my chats today?",
      "activity_read",
      WHOLE_SHOP,
    );
    expect(rowsOf(lines, "lines").length).toBeGreaterThan(8);
    await createConversation(admin, apart, route);
    await model.turn(fixture, admin, apart, "What changed in the shop?", [
      model.find("activity_read"),
      model.call("activity_read", WHOLE_SHOP),
      model.reply("I see the work of the kitchen team only."),
    ]);
    const others = model.lastValue();
    const ofOthers = rowsOf(others, "lines").filter(
      (line) =>
        !isRecord(line) ||
        !isRecord(line.person) ||
        line.person.personId !== admin.personId,
    );
    expect(rowsOf(others, "lines").length).toBeGreaterThan(ofOthers.length);
    for (const hidden of [notes, plan, branch, '"type":"chat"'])
      expect(JSON.stringify(ofOthers)).not.toContain(hidden);
    for (const title of [TITLE, PLAN])
      expect(JSON.stringify(others)).not.toContain(title);

    await writeArtifact("plan-200/chat-and-project-operations.json", {
      renamed,
      moved,
      ownersCard,
      adminsCard,
      settings,
      ownersActivity: lines,
      adminsActivity: others,
    });
  },
);

it(
  "makes one change of two equal presses at the same moment, and both get the true answer",
  { timeout: 120_000 },
  async (): Promise<void> => {
    const {
      author: owner,
      reviewer: admin,
      route,
    } = await installMemoryFixture();
    const plan = newConversationId();
    const draft = newConversationId();
    for (const id of [plan, draft]) await createConversation(owner, id, route);
    const projectId = await createProject(owner, { name: "Spring team" });
    const answers: Record<string, unknown> = {};
    const twice = async (operation: string, input: object) => {
      const both = await Promise.all([
        press(owner, operation, input),
        press(owner, operation, input),
      ]);
      answers[operation] = both;
      return both;
    };
    const oneChange = async (operation: string, input: object) => {
      const both = await twice(operation, input);
      expect(
        both.map(({ changed }) => changed).sort(),
        `${operation}: ${JSON.stringify(both)}`,
      ).toEqual([false, true]);
    };

    await oneChange("chat.rename", {
      chatId: plan,
      title: PLAN,
      from: await titleOf(owner, plan),
    });
    await oneChange("chat.move", { chatId: plan, projectId, before: null });
    await oneChange("project.edit", {
      projectId,
      revision: 1,
      name: "Spring menu",
      brief: null,
      references: null,
    });

    const people = [{ personId: admin.personId, role: "editor" }];
    const shared = { projectId, members: people.length };
    expect(
      await twice("project.share", { projectId, members: people }),
    ).toEqual([shared, shared]);
    expect(
      await refusalOf(owner, "project.share", { projectId, members: [] }),
    ).toBe("project_shared_already");
    const roles = await twice("project_member.set", {
      projectId,
      personId: admin.personId,
      role: "viewer",
    });
    expect(roles.map(({ before }) => before).sort()).toEqual([
      "editor",
      "viewer",
    ]);
    await oneChange("chat.share", {
      chatId: plan,
      projectId,
      readersRevision: null,
    });
    await oneChange("project.set_default", { projectId });

    await Promise.all([
      press(owner, "chat.rename", {
        chatId: draft,
        title: TITLE,
        from: await titleOf(owner, draft),
      }),
      press(owner, "chat.set_archived", { chatId: draft, archived: true }),
    ]);
    expect(await titleOf(owner, draft)).toBe(TITLE);
    await twice("chat.delete", { chatId: draft });
    expect(await seen(owner, draft)).toBe(404);

    await writeArtifact("plan-200/equal-presses.json", {
      answers,
      project: await view(owner, "project.read", { projectId }),
    });
  },
);

async function view(
  person: Member,
  read: string,
  input: object,
): Promise<unknown> {
  const { status, body } = await readOnPage(person, read, input);
  expect(status, `${read}: ${JSON.stringify(body)}`).toBe(200);
  return isRecord(body) ? body.view : null;
}

async function seen(person: Member, chatId: ConversationId): Promise<number> {
  return (await readOnPage(person, "chat.read", { chatId, before: null }))
    .status;
}

async function titleOf(
  person: Member,
  chatId: ConversationId,
): Promise<unknown> {
  const chat = await view(person, "chat.read", { chatId, before: null });
  return isRecord(chat) ? chat.title : null;
}

async function cardInChat(
  { paths }: MemoryFixture,
  person: Member,
  chatId: ConversationId,
): Promise<unknown> {
  const page = await exports.default.fetch(
    `https://localhost${paths.chat}?conversation=${chatId}`,
    { headers: commerceHeaders(person.session) },
  );
  expect(page.status, await page.clone().text()).toBe(200);
  const body: unknown = await page.json();
  if (!isRecord(body) || !Array.isArray(body.operationDecisions))
    throw new Error("The chat shows no cards");
  expect(body.operationDecisions).toHaveLength(1);
  return body.operationDecisions[0];
}
