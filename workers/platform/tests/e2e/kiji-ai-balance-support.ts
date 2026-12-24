// A model of Kiji AI with a known cost for each question, and what a person
// sees of the balance.
import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";
import { isRecord } from "@kiji-kinetics/std";

import { currentRequest } from "./chat-permission-support";
import {
  controlPaths,
  post,
  storedConversation,
  type Member,
} from "./memory-support";
import { readOnPage } from "./read-journey-support";
import { openRouterText, openRouterUsage } from "./slack-journey-support";

/** What the model writes for each question, in tokens. 1,000 cost the shop ¥2.40. */
const WRITTEN: Readonly<Record<string, number>> = {
  "Plan the week.": 40_000,
  "Plan the month.": 132_000,
  "Plan the year.": 80_000,
};
export const SHORT_QUESTION = "How long does a croissant proof?";

/** Kiji AI: it answers each question, and counts its calls. */
export class CountingModel {
  calls = 0;

  readonly handler = http.post(
    "https://openrouter.ai/api/v1/chat/completions",
    this.answer.bind(this),
  );

  private async answer({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    expect(body.model).toBe(PLATFORM_DEFAULT_PI_MODEL);
    this.calls += 1;
    return openRouterText(
      `Answer ${String(this.calls)}.`,
      `wallet_${String(this.calls)}`,
      openRouterUsage(0, 0, writtenFor(currentRequest(body))),
    );
  }
}

function writtenFor(request: string): number {
  const question = Object.keys(WRITTEN).find((one) => request.includes(one));
  return question === undefined ? 200 : (WRITTEN[question] ?? 200);
}

export async function balance(person: Member): Promise<unknown> {
  const { status, body } = await readOnPage(person, "ai_balance.read", {});
  expect(status, JSON.stringify(body)).toBe(200);
  return isRecord(body) ? body.view : null;
}

/** Asks in the chat and gives the words that the chat shows for the refusal. */
export async function refusedTurn(
  person: Member,
  chat: ConversationId,
  requestId: string,
): Promise<string> {
  const stored = await storedConversation(person, chat);
  const started = await post(person, controlPaths(person.organisationId).chat, {
    kind: "message",
    conversationId: chat,
    requestId,
    model: stored?.conversation.modelRoute.model,
    text: SHORT_QUESTION,
    browserContext: { kind: "unavailable" },
  });
  expect(started.status, await started.clone().text()).toBe(200);
  const work = async () =>
    (await storedConversation(person, chat))?.conversation.work;
  await expect.poll(work, { timeout: 25_000 }).toMatchObject({
    kind: "failed",
  });
  return JSON.stringify(await work());
}
