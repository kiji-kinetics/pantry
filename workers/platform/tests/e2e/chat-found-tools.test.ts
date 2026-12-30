import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { ChatSteps, type Step } from "./chat-steps-support";
import { CLOSED_ON, day, openAnyScreenShop, SENT } from "./any-screen-support";
import { createConversation, installMemoryFixture } from "./memory-support";
import { listedToolNames } from "./model-request-support";
import { openRouterToolCall } from "./slack-journey-support";

function useFound(
  steps: ChatSteps,
  name: string,
  parameters: Record<string, unknown>,
): Step {
  return (body) => {
    steps.outputs.push(name);
    expect(listedToolNames(body)).not.toContain(name);
    return openRouterToolCall(
      "use_tool",
      { name, parameters },
      `use_${name}_${String(steps.requests.length)}`,
    );
  };
}

function search(steps: ChatSteps, query: string): Step {
  return () =>
    openRouterToolCall(
      "tool_search",
      { query },
      `search_${String(steps.requests.length)}`,
    );
}

type Sent = Readonly<{
  text: string;
  tools: string;
  messages: readonly string[];
}>;

function sent(request: string): Sent {
  const body: unknown = JSON.parse(request);
  if (!isRecord(body) || !Array.isArray(body.messages))
    throw new Error("Invalid model request");
  const tools = JSON.stringify(body.tools);
  const messages = body.messages.map((message) => JSON.stringify(message));
  return { text: `${tools}\n${messages.join("\n")}`, tools, messages };
}

function commonStart(before: string, after: string): number {
  let index = 0;
  while (index < before.length && before[index] === after[index]) index += 1;
  return index;
}

function sizes(requests: readonly Sent[]) {
  return requests.map(({ text }, index) => ({
    characters: text.length,
    new: text.length - commonStart(requests[index - 1]?.text ?? "", text),
  }));
}

it(
  "keeps one tool list while the agent finds and uses three reads",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, route } = fixture;
    await openAnyScreenShop(owner);
    const steps = new ChatSteps();
    steps.install();
    const chat = newConversationId();
    await createConversation(owner, chat, route);

    await steps.turn(
      fixture,
      owner,
      chat,
      "When does the card money arrive, when are we closed, and what goes into our cookie?",
      [
        search(steps, "money of the card sales to our bank"),
        useFound(steps, "bank_payouts_read", { start: day(-7), end: day(8) }),
        search(steps, "the opening hours and the closed days"),
        useFound(steps, "shop_hours_read", { from: null, days: 14 }),
        search(steps, "the ingredients of a recipe"),
        useFound(steps, "recipe_read", {}),
        steps.tell("The money arrives in two days."),
      ],
    );
    const answer = steps.requests.map(sent);
    expect(answer).toHaveLength(7);

    const last = steps.requests.at(-1) ?? "";
    expect(last).toContain(String(SENT.gross - SENT.fee));
    expect(last).toContain(CLOSED_ON);
    expect(last).toMatch(/cookie/iu);

    for (const [index, request] of answer.entries()) {
      const before = answer[index - 1];
      if (before === undefined) continue;
      expect(request.tools).toBe(before.tools);
      expect(request.messages.slice(0, before.messages.length)).toEqual(
        before.messages,
      );
    }

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/chat-found-tools/requests.json",
      {
        method: "PUT",
        body: JSON.stringify({
          answer: sizes(answer),
          requests: steps.requests.map((request): unknown =>
            JSON.parse(request),
          ),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);
