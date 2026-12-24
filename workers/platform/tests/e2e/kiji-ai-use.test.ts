// Who used Kiji AI this month, and for what (BIL-01). The owner asks a long
// question. Mika, an admin, asks a short one, and a second admin asks a short
// one in a project of their own. Billing shows the owner all three: by work, by
// member and by project. The owner may not open the admin's project, so its
// name stays out. The owner then makes Mika a member of staff, and from then on
// Mika sees only their own use. A viewer who asked
// nothing sees none, and a person outside the shop gets no answer. When the
// owner moves the chat, its use moves with it. A count that arrives again
// changes nothing. The agent gives the admin the numbers of the page.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import {
  newConversationId,
  newProjectId,
  type ConversationId,
  type ProjectId,
} from "@kiji-kinetics/control-api";
import { conversationCaseId } from "@kiji-kinetics/conversation/chat/conversation-actor-identity";
import { saveConversation } from "@kiji-kinetics/conversation/chat/store";
import { isRecord } from "@kiji-kinetics/std";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import { currentRequest, lastCalledTool } from "./chat-permission-support";
import {
  createConversation,
  emptyConversation,
  installMemoryFixture,
  instruct,
  joinMember,
  postJson,
  storedConversation,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { memberMutation } from "./organisation-fixture";
import { ReadAgent, readOnPage } from "./read-journey-support";
import {
  openRouterText,
  openRouterToolCall,
  openRouterUsage,
} from "./slack-journey-support";

const LONG_QUESTION = "Compare the sales of each tart of the last year.";
const SHORT_QUESTION = "How long does a croissant proof?";
const ADMIN_PROJECT = "Croissant tests";
const TART_PROJECT = "Spring tarts";
const THIS_MONTH = { month: "this" };

it(
  "shows the owner who used Kiji AI and for what, and a member only their own use",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, outsider } = fixture;
    const { organisationId } = fixture;
    const mika = await joinMember(organisationId, "mika", "admin");
    network.use(
      http.post("https://openrouter.ai/api/v1/chat/completions", answerWithUse),
    );
    const use = async (person: Member, input: object = THIS_MONTH) => {
      const { status, body } = await readOnPage(person, "ai_use.read", input);
      expect(status, JSON.stringify(body)).toBe(200);
      return isRecord(body) ? body.view : null;
    };

    // 1. A month with no answer has no use.
    expect(await use(owner)).toMatchObject({
      of: "organisation",
      answers: 0,
      work: { list: [] },
      members: { list: [] },
      projects: { list: [] },
    });

    // 2. The owner's answer takes two calls of the model. The first reads
    //    10,000 new tokens and writes 200. The second reads 10,000 tokens from
    //    the cache and 200 new ones, and writes 100. A short answer is one call
    //    with 2,000 new tokens and 100 written.
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    await instruct(owner, chat, "request_long", LONG_QUESTION);
    const mikaChat = newConversationId();
    await createConversation(mika, mikaChat, fixture.route);
    await instruct(mika, mikaChat, "request_short", SHORT_QUESTION);
    const adminProject = await makeProject(admin, ADMIN_PROJECT);
    const adminChat = await chatInProject(admin, adminProject, fixture.route);
    await instruct(admin, adminChat, "request_short_too", SHORT_QUESTION);

    // 3. The long answer cost 18,300 millionths of a dollar and a short one
    //    3,750, so 71%, 15% and 15%. Kiji AI is free for this shop, and the page
    //    shows the price: two times the cost, at 160 yen for a dollar. The
    //    admin's project has no name here.
    const shop = await use(owner);
    expect(shop).toMatchObject({
      of: "organisation",
      currency: "JPY",
      amounts: "price",
      answers: 3,
      amountMinor: 8,
      work: { list: [{ work: "chat", answers: 3, sharePercent: 100 }] },
      members: {
        list: [
          {
            kind: "member",
            personId: owner.personId,
            amountMinor: 6,
            sharePercent: 71,
          },
          { kind: "member", amountMinor: 1, sharePercent: 15 },
          { kind: "member", amountMinor: 1, sharePercent: 15 },
        ],
      },
      projects: {
        list: [
          { answers: 2, sharePercent: 85 },
          { kind: "closed", projectId: null, name: null, sharePercent: 15 },
        ],
      },
    });
    expect(JSON.stringify(shop)).toContain(mika.personId);
    expect(JSON.stringify(shop)).not.toContain(ADMIN_PROJECT);
    expect(JSON.stringify(shop)).not.toContain(adminProject);

    // 4. As an admin, Mika sees the shop too. The owner makes Mika a member of
    //    staff. Mika then sees their own use and nothing of another person.
    expect(await use(mika)).toMatchObject({ of: "organisation", answers: 3 });
    const changed = await memberMutation(organisationId, owner, mika, "PATCH", {
      role: "operator",
    });
    expect(changed.status, await changed.clone().text()).toBe(200);
    const own = await use(mika);
    expect(own).toMatchObject({
      of: "you",
      answers: 1,
      work: { list: [{ work: "chat", answers: 1, sharePercent: 100 }] },
      members: {
        list: [{ personId: mika.personId, name: "mika", sharePercent: 100 }],
      },
    });
    expect(JSON.stringify(own)).not.toContain(owner.personId);
    expect(JSON.stringify(own)).not.toContain(admin.personId);
    expect(await use(viewer)).toMatchObject({ of: "you", answers: 0 });
    expect((await readOnPage(outsider, "ai_use.read", THIS_MONTH)).status).toBe(
      404,
    );
    expect(await use(owner, { month: "last" })).toMatchObject({ answers: 0 });

    // 5. The owner moves the chat to another project. Its use moves with it.
    const tarts = await makeProject(owner, TART_PROJECT);
    await moveChat(owner, chat, tarts);
    const moved = await use(owner);
    expect(moved).toMatchObject({
      answers: 3,
      projects: {
        list: [
          {
            projectId: tarts,
            name: TART_PROJECT,
            answers: 1,
            sharePercent: 71,
          },
          { answers: 1, sharePercent: 15 },
          { answers: 1, sharePercent: 15 },
        ],
      },
    });

    // 6. The last count of the owner's answer arrives again, and an older
    //    count arrives late. The use stays as it was.
    const [counted] = await runInDurableObject(
      fixture.organisation,
      (_actor: unknown, state: DurableObjectState) =>
        state.storage.sql
          .exec<{ runId: string; turnId: string; caseId: string }>(
            "SELECT run_id AS runId, turn_id AS turnId, case_id AS caseId FROM ai_use WHERE calls = 2",
          )
          .toArray(),
    );
    if (counted === undefined) throw new Error("The long answer is missing");
    for (const calls of [2, 1])
      expect(
        await fixture.organisation.storeAiUse({
          organisationId,
          use: {
            ...counted,
            personId: owner.personId,
            work: "chat",
            model: fixture.route.model,
            calls,
            tokens: {
              newInput: 90_000,
              cachedInput: 0,
              cacheWrite: 0,
              output: 9_000,
            },
          },
        }),
      ).toEqual({ ok: true, value: null });
    expect(await use(owner)).toEqual(moved);

    // 7. The admin asks the agent. It gives the numbers of the page, with the
    //    name of the admin's own project.
    const agent = new ReadAgent();
    agent.listen();
    const asked = await agent.ask(fixture, admin, {
      question: "Who of us used Kiji AI the most this month?",
      tool: "ai_use_read",
      input: THIS_MONTH,
    });
    expect(asked.found.slice(0, 3)).toContain("ai_use_read");
    expect(asked.answer).toMatchObject({
      of: "organisation",
      members: { list: [{ personId: owner.personId }, {}, {}] },
    });
    expect(asked.text).toContain(ADMIN_PROJECT);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/billing/kiji-ai-use.json",
      {
        method: "PUT",
        body: JSON.stringify({ shop, own, moved, agent: asked.answer }),
      },
    );
    expect(written.status, await written.text()).toBe(200);
  },
);

/** The model: a long question takes a tool call and an answer, a short one an answer. */
async function answerWithUse({
  request,
}: Parameters<HttpResponseResolver>[0]): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  const asked = currentRequest(body) || JSON.stringify(body.messages);
  if (!asked.includes(LONG_QUESTION))
    return openRouterText(
      "Two hours.",
      "short_answer",
      openRouterUsage(2_000, 0, 100),
    );
  return lastCalledTool(body) === null
    ? openRouterToolCall(
        "tool_search",
        { query: "sales of each tart", limit: 5 },
        "long_search",
        openRouterUsage(10_000, 0, 200),
      )
    : openRouterText(
        "The lemon tart sold best.",
        "long_answer",
        openRouterUsage(10_200, 10_000, 100),
      );
}

async function makeProject(person: Member, name: string): Promise<ProjectId> {
  const projectId = newProjectId();
  const made = await postJson(
    person,
    `/v1/control/organisations/${person.organisationId}/projects`,
    {
      kind: "create_project",
      operationId: crypto.randomUUID(),
      projectId,
      content: { name, brief: "", references: [] },
    },
  );
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  return projectId;
}

async function chatInProject(
  person: Member,
  projectId: ProjectId,
  route: Parameters<typeof emptyConversation>[1],
): Promise<ConversationId> {
  const conversationId = newConversationId();
  expect(
    await saveConversation(
      await requireOrganisationExecutionScope(env, person.organisationId),
      person.userId,
      emptyConversation(conversationId, route),
      0,
      { projectId },
    ),
  ).toEqual({ kind: "saved" });
  return conversationId;
}

async function moveChat(
  person: Member,
  conversationId: ConversationId,
  projectId: ProjectId,
): Promise<void> {
  const stored = await storedConversation(person, conversationId);
  if (stored === null) throw new Error("The chat is missing");
  const caseId = await conversationCaseId(stored.actorIdentity);
  const moved = await postJson(
    person,
    `/v1/control/organisations/${person.organisationId}/cases/${caseId}/project`,
    {
      kind: "move_case",
      operationId: crypto.randomUUID(),
      expectedRevision: 1,
      projectId,
    },
  );
  expect(moved.body, JSON.stringify(moved.body)).toMatchObject({
    kind: "accepted",
  });
}
