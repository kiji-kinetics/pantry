import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { network } from "./network";
import { operate } from "./operation-support";
import { givePortalHandles } from "./permission-request-support";
import {
  OFFER,
  installEffectAuthority,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  slackSimulator,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    slackToolCallBudget?: Record<string, unknown>;
  }
}

it(
  "lets the agent report when a request reaches its limit of tool calls or tokens, and then closes the thread",
  { timeout: 240_000 },
  toolCallBudgetJourney,
);

const REPORT = "The box costs 24 euros. I did not check the box of six.";
const TOKEN_REPORT = "I found the price tool, and I read no price yet.";
const TOKEN_THREAD = "1787500300.000001";
const STUBBORN_THREAD = "1787500400.000001";
const UNFINISHED_NOTICE =
  "Sous Chef could not finish this answer. Ask again to continue.";
const BUDGET_NOTICE =
  "This thread used its budget of tool calls, so Sous Chef cannot answer here any more.";

async function toolCallBudgetJourney({ task }: TestContext): Promise<void> {
  const fixture = await installSlackActorFixture();
  await givePortalHandles(ORGANISATION_ID);
  const owner = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "listing",
  );
  await setToolCalls(owner, 4);
  const model = new BudgetModel();
  const slack = slackSimulator();
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      model.respond.bind(model),
    ),
  );

  await sendListingMessage(
    "app_mention",
    "EvToolBudget",
    ROOT_TS,
    "<@U0PANTRY> What does the cookie box cost?",
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(1);
  expect(model.scriptOutput).toContain("used its budget of tool calls");
  expect(model.scriptOutput).not.toContain("retry once");
  expect(slack.messages.map(textOf)).toEqual([REPORT]);
  expect(model.reportRequests).toEqual([
    {
      toolChoice: "none",
      note: expect.stringContaining("used its budget of tool calls"),
    },
  ]);

  const calls = model.calls;
  await sendListingMessage(
    "message",
    "EvToolBudgetAgain",
    "1787500000.000900",
    "<@U0PANTRY> and the box of six?",
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(2);
  expect(slack.messages.map(textOf)).toEqual([
    REPORT,
    expect.stringContaining(BUDGET_NOTICE),
  ]);
  expect(slack.messages[1]?.text).not.toContain("https:");
  expect(slack.messages[1]?.blocks).toContain("Raise in Portal");
  expect(slack.messages[1]?.blocks).toContain("access?aiBudget=raise");
  expect(model.calls).toBe(calls);

  await sendListingMessage(
    "app_mention",
    "EvTokenBudget",
    TOKEN_THREAD,
    "<@U0PANTRY> What does the cake box cost?",
    TOKEN_THREAD,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(3);
  await expect.poll(() => slack.messages.map(textOf)[2]).toBe(TOKEN_REPORT);
  expect(model.reportRequests[1]).toEqual({
    toolChoice: "none",
    note: expect.stringContaining("near the end of its AI token budget"),
  });

  await sendListingMessage(
    "app_mention",
    "EvStubborn",
    STUBBORN_THREAD,
    "<@U0PANTRY> What does the bread box cost?",
    STUBBORN_THREAD,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(4);
  await expect
    .poll(() => slack.messages.map(textOf)[3])
    .toBe(UNFINISHED_NOTICE);
  expect(model.reportRequests).toHaveLength(4);

  task.meta.slackToolCallBudget = {
    substituted: [
      "model provider (deterministic OpenRouter transport)",
      "Slack (signed events)",
    ],
    toolCallLimit: 4,
    scriptOutput: model.scriptOutput,
    reportRequests: model.reportRequests,
    slackMessages: slack.messages.map(textOf),
    modelCalls: model.calls,
  };
}

class BudgetModel {
  calls = 0;
  scriptOutput = "";
  readonly reportRequests: Readonly<{ toolChoice: unknown; note: string }>[] =
    [];

  async respond({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    this.calls += 1;
    if (body.tool_choice !== undefined)
      this.reportRequests.push({
        toolChoice: body.tool_choice,
        note: requireLastToolOutput(body),
      });
    switch (this.calls) {
      case 1:
        return openRouterToolCall(
          "tool_search",
          { query: "commerce_entity_context", limit: 1 },
          "budget_discover",
        );
      case 2:
        return openRouterToolCall(
          "codemode",
          { code: sixPriceReads() },
          "budget_reads",
        );
      case 3:
        this.scriptOutput = requireLastToolOutput(body);
        return openRouterText(REPORT, "budget_answer");
      case 4:
        return openRouterToolCall(
          "tool_search",
          { query: "commerce_entity_context", limit: 1 },
          "token_discover",
          {
            prompt_tokens: 299_900,
            completion_tokens: 100,
            total_tokens: 300_000,
          },
        );
      case 5:
        return openRouterText(TOKEN_REPORT, "token_answer");
      case 6:
        return openRouterToolCall(
          "tool_search",
          { query: "commerce_entity_context", limit: 1 },
          "stubborn_discover",
        );
      case 7:
        return openRouterToolCall(
          "codemode",
          { code: sixPriceReads() },
          "stubborn_reads",
        );
      case 8:
      case 9:
        return openRouterToolCall(
          "tool_search",
          { query: "price" },
          `stubborn_again_${String(this.calls)}`,
        );
      default:
        throw new Error("Unexpected model request");
    }
  }
}

function sixPriceReads(): string {
  const request = {
    selection: {
      kind: "entity_seeds",
      seeds: [{ origin: "system", typeId: "offer", entityId: OFFER }],
    },
    traversal: { maxDepth: 0, resultLimit: 1 },
    allowedSensitivity: "internal",
    allowedAttributeIds: [],
    freshnessRequirement: "current_only",
  };
  return `const errors = [];
for (let i = 0; i < 6; i += 1) {
  const read = await tools.commerce_entity_context({ request: ${JSON.stringify(request)} });
  if (!read.ok) errors.push(read.error.message);
}
text(JSON.stringify(errors));`;
}

async function setToolCalls(
  owner: Awaited<ReturnType<typeof installEffectAuthority>>,
  toolCalls: number,
): Promise<void> {
  const saved = await operate(
    { organisationId: ORGANISATION_ID },
    { session: owner },
    "ai_budget.set",
    { tokens: 500_000, seconds: 180, toolCalls },
  );
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

function textOf(message: Record<string, string>): string {
  return message.text ?? "";
}
