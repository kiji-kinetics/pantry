import { runInDurableObject } from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";

import { network } from "./network";
import {
  connectorOf,
  readReceipt,
  replyQueued,
} from "./slack-follow-up-support";
import {
  ROOT_TS,
  installSlackActorFixture,
  openRouterText,
  sendSlack,
  slackSimulator,
  threadAndText,
} from "./slack-journey-support";

const REPLY_EVENT = "Ev_STEER_FAILED_REPLY";
const REPLY_TEXT = "Only the flour supplier, please.";
const ANSWER = "The flour supplier delivers on Friday.";

it(
  "tells the thread when the model fails on a reply that joined the turn",
  failedReplyJourney,
  120_000,
);

const UNANSWERED_NOTICE =
  "The model provider failed before Sous Chef answered your last message. Ask again to continue.";

async function failedReplyJourney(): Promise<void> {
  const fixture = await installSlackActorFixture();
  const answering = Promise.withResolvers<void>();
  const releaseAnswer = Promise.withResolvers<void>();
  const requests: unknown[] = [];
  const slack = slackSimulator();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      async ({ request }) => {
        requests.push(await request.json());
        if (requests.length === 1) {
          answering.resolve();
          await releaseAnswer.promise;
          return openRouterText(ANSWER, "first_answer");
        }
        if (requests.length === 2)
          return new HttpResponse("Provider down", { status: 500 });
        return openRouterText("FOLLOW_UP_ANSWER", "follow_up_answer");
      },
    ),
    slack.handler,
  );

  await sendSlack(
    "Ev_STEER_FAILED_ROOT",
    ROOT_TS,
    "<@U0PANTRY> when does the next supplier deliver",
  );
  await answering.promise;
  await sendSlack(REPLY_EVENT, "1787500000.000002", REPLY_TEXT);
  await replyQueued();
  releaseAnswer.resolve();

  const connector = await connectorOf(fixture.connectorId);
  await expect
    .poll(
      () => runInDurableObject(connector, readReceipt.bind(null, REPLY_EVENT)),
      { timeout: 30_000 },
    )
    .toBe("completed");
  await expect
    .poll(() => slack.messages.map(threadAndText), { timeout: 15_000 })
    .toEqual([{ thread: ROOT_TS, text: `${ANSWER}\n\n${UNANSWERED_NOTICE}` }]);
  expect(requests).toHaveLength(2);

  await sendSlack(
    "Ev_STEER_FAILED_FOLLOW",
    "1787500000.000003",
    "Please try again.",
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 30_000 }).toBe(2);
  expect(JSON.stringify(requests[2])).toContain(REPLY_TEXT);
}
