import { expect, it, type TestContext } from "vitest";

import { anthropicTurnEffort, FakeAnthropicApi } from "./anthropic-support";
import { preparePortalChatJourney } from "./chat-journey-support";
import {
  connectAnthropicApiKey,
  textAnswer,
} from "./chatgpt-subscription-support";
import {
  effortOptionsByModel,
  modelIds,
  readChat,
  readWork,
  sendMessage,
} from "./chat-model-choice-support";

/**
 * An owner chats in Portal on the organisation's own Anthropic API key. The
 * model menu offers Claude Opus 5.5, Sonnet 5.5 and Sonnet 4.6, and a new
 * chat starts on Sonnet 5.5. Each model offers Anthropic's own effort tiers:
 * Opus 5.5 and Sonnet 5.5 go from low to max, and Sonnet 4.6 has no xhigh. A
 * message that names no effort runs at medium. A chat on Opus 5.5 at max
 * effort reaches Anthropic with that model and effort, and keeps Opus 5.5 in
 * its menu. A tier that the chosen model does not offer, and a model that
 * the menu does not offer, are refused before any request leaves.
 */
it(
  "offers Claude Opus 5.5 and Sonnet 5.5 in Portal chat and sends the chosen model and effort to Anthropic",
  claudeModelChoiceJourney,
  120_000,
);

const ANTHROPIC_KEY = "sk-ant-api03-e2e-claude-model-choice-0001";
const DEFAULT_CHAT = "conv_4f0c2d8e-2b7a-4c55-9a51-0d6c1c7e5a01";
const OPUS_CHAT = "conv_9b3e61f2-7c4d-4e8a-b0f5-3a2d9e1c6b02";
const UNOFFERED_CHAT = "conv_1d7a5c3b-8e2f-4a69-b4c0-6f5e2d9a8c03";
const UNOFFERED_TIER_CHAT = "conv_6a2e9f41-3d5b-4c7e-8a10-9b4f7c2e1d04";
const REPLY = "Today's pastry orders are summarised.";

async function claudeModelChoiceJourney(test: TestContext): Promise<void> {
  const { session } = await preparePortalChatJourney();
  const anthropic = new FakeAnthropicApi(ANTHROPIC_KEY);
  anthropic.answer = textAnswer.bind(
    null,
    JSON.stringify({ kind: "reply", text: REPLY }),
  );
  anthropic.install();
  // The chat fixture starts on the Pantry-funded OpenRouter route.
  await connectAnthropicApiKey(ANTHROPIC_KEY);

  const menu = (await readChat(session, null)).model;
  expect(menu).toMatchObject({
    kind: "ready",
    agent: "Claude",
    selected: "claude-sonnet-5-5",
    name: "Claude Sonnet 5.5",
  });
  expect(modelIds(menu)).toEqual([
    "claude-opus-5-5",
    "claude-sonnet-5-5",
    "claude-sonnet-4-6",
  ]);
  expect(effortOptionsByModel(menu)).toEqual({
    "claude-opus-5-5": ["low", "medium", "high", "xhigh", "max"],
    "claude-sonnet-5-5": ["low", "medium", "high", "xhigh", "max"],
    "claude-sonnet-4-6": ["low", "medium", "high", "max"],
  });

  // A new chat on the model that the menu selects. The message names no
  // effort, so the chat takes the default.
  expect(
    await sendMessage(session, {
      conversationId: DEFAULT_CHAT,
      requestId: "request_claude_default",
      model: String(menu.selected),
      text: "Summarise today's pastry orders.",
    }),
  ).toMatchObject({ status: 200 });
  await expect
    .poll(readWork.bind(null, session, DEFAULT_CHAT), { timeout: 30_000 })
    .toBe("ready");
  const defaultChat = await readChat(session, DEFAULT_CHAT);
  expect(JSON.stringify(defaultChat.conversation)).toContain(REPLY);
  expect(defaultChat.conversation).toMatchObject({ effort: "medium" });
  expect(anthropic.requests).toHaveLength(1);
  expect(anthropic.requests[0]?.model).toBe("claude-sonnet-5-5");
  expect(anthropicTurnEffort(anthropic.requests[0])).toBe("medium");

  // The owner picks Opus 5.5 and its deepest tier for a new chat.
  expect(
    await sendMessage(session, {
      conversationId: OPUS_CHAT,
      requestId: "request_claude_opus",
      model: "claude-opus-5-5",
      effort: "max",
      text: "Plan next week's croissant production.",
    }),
  ).toMatchObject({ status: 200 });
  await expect
    .poll(readWork.bind(null, session, OPUS_CHAT), { timeout: 30_000 })
    .toBe("ready");
  const opusChat = await readChat(session, OPUS_CHAT);
  expect(JSON.stringify(opusChat.conversation)).toContain(REPLY);
  expect(opusChat.model).toMatchObject({
    selected: "claude-opus-5-5",
    name: "Claude Opus 5.5",
  });
  expect(anthropic.requests).toHaveLength(2);
  expect(anthropic.requests[1]?.model).toBe("claude-opus-5-5");
  expect(anthropicTurnEffort(anthropic.requests[1])).toBe("max");
  expect(opusChat.conversation).toMatchObject({ effort: "max" });

  // Sonnet 4.6 has no xhigh tier.
  const unofferedTier = await sendMessage(session, {
    conversationId: UNOFFERED_TIER_CHAT,
    requestId: "request_claude_unoffered_tier",
    model: "claude-sonnet-4-6",
    effort: "xhigh",
    text: "Check the bakery stock.",
  });
  expect(unofferedTier).toMatchObject({
    status: 422,
    body: { error: "chat_effort_invalid" },
  });
  expect(anthropic.requests).toHaveLength(2);

  // A Claude model that the menu does not offer.
  const unoffered = await sendMessage(session, {
    conversationId: UNOFFERED_CHAT,
    requestId: "request_claude_unoffered",
    model: "claude-haiku-5-5",
    text: "Check the bakery stock.",
  });
  expect(unoffered).toMatchObject({
    status: 422,
    body: { error: "chat_model_invalid" },
  });
  expect(anthropic.requests).toHaveLength(2);

  Object.assign(test.task.meta, {
    claudeModelChoicePortal: {
      menu,
      providerRequests: anthropic.requests.map(requestSummary),
      defaultChatEffort: defaultChat.conversation.effort,
      effortOptions: effortOptionsByModel(menu),
      opusChatMenu: opusChat.model.selected,
      unofferedTier,
      unofferedModel: unoffered,
    },
  });
}

function requestSummary(body: Record<string, unknown>): unknown {
  return {
    model: body.model,
    turnEffort: anthropicTurnEffort(body),
    outputConfig: body.output_config ?? null,
    thinking: body.thinking ?? null,
  };
}
