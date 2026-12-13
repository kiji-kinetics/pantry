import { env, exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import {
  newConversationId,
  newProjectId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { fixtureDatabase } from "./organisation-database";
import {
  grantChatHistoryRead,
  publishOrganisationPolicy,
} from "./organisation-fixture";
import { commerceHeaders } from "./commerce-support";
import {
  createConversation,
  installMemoryFixture,
  instruct,
  post,
  storedConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";

/** What the author tells the agent in a private chat (`instruct`). */
const PRIVATE_FACT = "closes next-day orders at noon";
const QUESTION = "When must the supplier order go out?";
const ANSWER = "Send the supplier order before its cutoff.";

it(
  "offers what a person said in a private chat to their next private chat, answers the same question in a shared chat without it, and each member of the shared chat reads that answer",
  { timeout: 120_000 },
  sharedPrivateContextJourney,
);

async function sharedPrivateContextJourney({
  task,
}: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, reviewer, organisationId } = fixture;
  const prompts: string[] = [];
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      async ({ request }) => {
        prompts.push(await request.text());
        return openRouterText(
          JSON.stringify({ kind: "reply", text: ANSWER }),
          `shared_context_${prompts.length}`,
        );
      },
    ),
  );
  // The author shares a Project with the reviewer. Each of them may read the
  // history of a chat, so a turn searches their earlier chats.
  const projectId = await shareProject(fixture);
  await grantChatHistoryRead(organisationId, [author, reviewer]);
  await publishOrganisationPolicy(organisationId);

  // 1. In a private chat, the author tells the agent when the supplier
  //    closes its orders. Only the author may read that message.
  const told = newConversationId();
  await createConversation(author, told, fixture.route);
  await instruct(author, told, "private_fact");
  await expect
    .poll(indexedMessages.bind(null, fixture), { timeout: 25_000 })
    .toBeGreaterThan(0);

  // 2. In another private chat of the author, the agent is offered what the
  //    author said in private.
  const asked = newConversationId();
  await createConversation(author, asked, fixture.route);
  const privatePrompt = await ask(fixture, asked, prompts);
  expect(privatePrompt).toContain(PRIVATE_FACT);
  expect(await answers(fixture, author, asked)).toEqual([ANSWER]);

  // 3. In a chat that the author shares with the Project, the same question
  //    gets an answer. The reviewer may not read the private chat, so the
  //    agent is not shown it, and both members read the answer.
  const shared = await sharedConversation(fixture, projectId);
  const sharedPrompt = await ask(fixture, shared, prompts);
  expect(sharedPrompt).toContain(QUESTION);
  expect(sharedPrompt).not.toContain(PRIVATE_FACT);
  expect(await answers(fixture, author, shared)).toEqual([ANSWER]);
  expect(await answers(fixture, reviewer, shared)).toEqual([ANSWER]);

  task.meta.sharedPrivateContext = {
    privateChatOfferedPrivateFact: true,
    sharedChatOfferedPrivateFact: false,
    sharedAnswerReadBy: ["author", "reviewer"],
  };
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/chat/shared-private-context.json",
    {
      method: "PUT",
      body: JSON.stringify({
        privateFact: PRIVATE_FACT,
        question: QUESTION,
        privateChat: {
          offeredPrivateFact: privatePrompt.includes(PRIVATE_FACT),
          answers: await answers(fixture, author, asked),
        },
        sharedChat: {
          offeredPrivateFact: sharedPrompt.includes(PRIVATE_FACT),
          authorReads: await answers(fixture, author, shared),
          reviewerReads: await answers(fixture, reviewer, shared),
        },
      }),
    },
  );
  expect(written.status).toBe(200);
}

declare module "vitest" {
  interface TaskMeta {
    sharedPrivateContext?: Record<string, unknown>;
  }
}

/** The messages of this Organisation that its search can find. */
async function indexedMessages(fixture: MemoryFixture): Promise<number> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT count(*) AS n FROM context_projection WHERE organisation_id = ? AND lifecycle = 'ready' AND model_text LIKE ?",
    )
    .bind(fixture.organisationId, `%${PRIVATE_FACT}%`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * The author asks the question in one chat. Returns what the model was sent
 * for the turn.
 */
async function ask(
  fixture: MemoryFixture,
  conversationId: ConversationId,
  prompts: string[],
): Promise<string> {
  const first = prompts.length;
  const stored = await storedConversation(fixture.author, conversationId);
  if (stored === null) throw new Error("conversation missing");
  const started = await post(fixture.author, fixture.paths.chat, {
    kind: "message",
    conversationId,
    requestId: `question_${conversationId}`,
    model: stored.conversation.modelRoute.model,
    text: QUESTION,
    browserContext: { kind: "unavailable" },
  });
  expect(started.status, await started.clone().text()).toBe(200);
  await expect
    .poll(workKind.bind(null, fixture.author, conversationId), {
      timeout: 25_000,
    })
    .not.toBe("running");
  const settled = await storedConversation(fixture.author, conversationId);
  expect(
    settled?.conversation.work,
    JSON.stringify(settled?.conversation.timeline.at(-1)),
  ).toEqual({ kind: "ready" });
  return prompts.slice(first).join("\n");
}

/** The answers that one member reads in a chat, as the Portal reads it. */
async function answers(
  fixture: MemoryFixture,
  member: Member,
  conversationId: ConversationId,
): Promise<readonly string[]> {
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}?conversation=${conversationId}`,
    { headers: commerceHeaders(member.session) },
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const body: unknown = await response.json();
  if (
    !isRecord(body) ||
    !isRecord(body.conversation) ||
    !Array.isArray(body.conversation.timeline)
  )
    throw new Error(`Invalid chat: ${JSON.stringify(body)}`);
  return body.conversation.timeline.flatMap((event: unknown) =>
    isRecord(event) &&
    event.kind === "assistant" &&
    typeof event.text === "string"
      ? [event.text]
      : [],
  );
}

async function shareProject(fixture: MemoryFixture): Promise<string> {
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

async function sharedConversation(
  fixture: MemoryFixture,
  projectId: string,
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
