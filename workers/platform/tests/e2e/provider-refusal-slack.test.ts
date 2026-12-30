import { expect, it, type TestContext } from "vitest";

import { anthropicToolOutput, FakeAnthropicApi } from "./anthropic-support";
import {
  connectAnthropicApiKey,
  sendMention,
  sendReply,
  textAnswer,
  type ChatGptAnswer,
} from "./chatgpt-subscription-support";
import { network } from "./network";
import {
  installDiscoveryActorFixture,
  slackSimulator,
  threadAnswers,
} from "./slack-journey-support";

it(
  "answers the next message of a Slack thread after Anthropic refuses the organisation's API key at the rate limit",
  refusalSlackJourney,
  120_000,
);

const THREAD_ROOT = "1787501300.000001";
const THREAD_REPLY = "1787501300.000002";
const ORGANISATION_ANTHROPIC_KEY =
  "sk-ant-api03-e2e-organisation-anthropic-0001";
const ANSWER = "Two integrations answer here.";

async function refusalSlackJourney(test: TestContext): Promise<void> {
  await installDiscoveryActorFixture();
  const provider = new FakeAnthropicApi(ORGANISATION_ANTHROPIC_KEY);
  provider.answer = answerFromIntegrationList;
  provider.install();
  const slack = slackSimulator();
  network.use(slack.handler);
  await connectAnthropicApiKey(ORGANISATION_ANTHROPIC_KEY);

  provider.rateLimitRefusals = 1;
  expect(await sendMention("Ev_anthropic_LIMITED", THREAD_ROOT)).toBe(
    "case_accepted",
  );
  await expect
    .poll(threadAnswers.bind(null, slack.messages, THREAD_ROOT), {
      timeout: 30_000,
    })
    .toHaveLength(1);
  const limitNotice = threadAnswers(slack.messages, THREAD_ROOT);
  expect(provider.refusedRequests).toBe(1);
  expect(provider.requests).toHaveLength(0);
  expect(
    await sendReply("Ev_anthropic_LIMITED_AGAIN", THREAD_REPLY, THREAD_ROOT),
  ).toBe("case_accepted");
  await expect
    .poll(threadAnswers.bind(null, slack.messages, THREAD_ROOT), {
      timeout: 30_000,
    })
    .toEqual([...limitNotice, ANSWER]);

  const requests = [...provider.requests];
  expect(requests).toHaveLength(2);
  expect(anthropicToolOutput(requests[0]!)).toBeNull();
  expect(anthropicToolOutput(requests[1]!)).toContain("integration_ref_");

  Object.assign(test.task.meta, {
    providerRefusalSlack: {
      route: "anthropic",
      refusedRequests: provider.refusedRequests,
      modelRequests: requests.map((body) => ({
        model: body.model,
        toolOutput: anthropicToolOutput(body) !== null,
      })),
      answers: threadAnswers(slack.messages, THREAD_ROOT),
    },
  });
}

function answerFromIntegrationList(
  request: Record<string, unknown>,
  index: number,
): ChatGptAnswer {
  return anthropicToolOutput(request) === null
    ? {
        kind: "tool_call",
        name: "integration_list",
        arguments: {},
        callId: `toolu_e2e_refusal_${String(index + 1)}`,
      }
    : textAnswer(ANSWER);
}
