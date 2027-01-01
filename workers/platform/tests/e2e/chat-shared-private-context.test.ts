import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import {
  newConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { fixtureDatabase } from "./organisation-database";
import {
  grantChatHistoryRead,
  publishOrganisationPolicy,
} from "./organisation-fixture";
import {
  createConversation,
  installMemoryFixture,
  instruct,
  post,
  storedConversation,
  workKind,
  type MemoryFixture,
} from "./memory-support";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";
import { chatPageAnswers } from "./chat-page-support";
import { createSharedProject, openSharedChat } from "./project-support";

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
  const projectId = await createSharedProject(
    author,
    {
      name: "Supplier orders",
      brief: "Order the supplies of the week together.",
    },
    [{ userId: reviewer.userId, role: "editor" }],
  );
  await grantChatHistoryRead(organisationId, [author, reviewer]);
  await publishOrganisationPolicy(organisationId);

  const told = newConversationId();
  await createConversation(author, told, fixture.route);
  await instruct(author, told, "private_fact");
  await expect
    .poll(indexedMessages.bind(null, fixture), { timeout: 25_000 })
    .toBeGreaterThan(0);

  const asked = newConversationId();
  await createConversation(author, asked, fixture.route);
  const privatePrompt = await ask(fixture, asked, prompts);
  expect(privatePrompt).toContain(PRIVATE_FACT);
  expect(await chatPageAnswers(fixture, author, asked)).toEqual([ANSWER]);

  const shared = await openSharedChat(author, fixture.route, projectId);
  const sharedPrompt = await ask(fixture, shared, prompts);
  expect(sharedPrompt).toContain(QUESTION);
  expect(sharedPrompt).not.toContain(PRIVATE_FACT);
  expect(await chatPageAnswers(fixture, author, shared)).toEqual([ANSWER]);
  expect(await chatPageAnswers(fixture, reviewer, shared)).toEqual([ANSWER]);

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
          answers: await chatPageAnswers(fixture, author, asked),
        },
        sharedChat: {
          offeredPrivateFact: sharedPrompt.includes(PRIVATE_FACT),
          authorReads: await chatPageAnswers(fixture, author, shared),
          reviewerReads: await chatPageAnswers(fixture, reviewer, shared),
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

async function indexedMessages(fixture: MemoryFixture): Promise<number> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT count(*) AS n FROM context_projection WHERE organisation_id = ? AND lifecycle = 'ready' AND model_text LIKE ?",
    )
    .bind(fixture.organisationId, `%${PRIVATE_FACT}%`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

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
