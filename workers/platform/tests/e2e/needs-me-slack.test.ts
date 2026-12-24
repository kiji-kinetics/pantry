// "What needs me?" in Slack (FND-12). An operator asks in a channel that other
// people read. The answer has what each member's pages show, such as an item
// that runs low. The orders of customers and the operator's own chats are not
// in it, and the answer says so with no count. In a direct message the same
// person gets the orders too. The agent needs no Portal sign-in for it.
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { placeCafeOrder } from "./cafe-order-support";
import { activateOrganisation } from "./kitchen-slack-support";
import { network } from "./network";
import {
  askInSlack,
  DM_CHANNEL_ID,
  openReadShop,
  ReadAgent,
} from "./read-journey-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  ROOT_TS,
  discoverSlackChannel,
  installSlackActorFixture,
  slackSimulator,
} from "./slack-journey-support";

const DM_ROOT_TS = "1787500200.000001";
const TOOL = "needs_me_read";

it(
  "answers what needs a person in a Slack channel without the parts that its readers may not see, and gives them in a direct message",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installSlackActorFixture();
    await activateOrganisation();
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const shop = await openReadShop({
      organisationId: ORGANISATION_ID,
      userId: fixture.ownerSession.session.userId,
      session: fixture.ownerSession,
    });
    const orderId = await placeCafeOrder(shop.merchantId, ["item_cookie"]);
    await shop.countOatMilk(7_000);

    const slack = slackSimulator();
    const agent = new ReadAgent();
    agent.listen();
    network.use(
      slack.handler,
      http.get("https://slack.com/api/conversations.info", () =>
        HttpResponse.json({
          ok: true,
          channel: { is_private: false, is_ext_shared: false },
        }),
      ),
    );

    const answered = (channelId: string) =>
      expect
        .poll(
          () =>
            slack.messages.filter(
              ({ channel, text }) =>
                channel === channelId && text === "Here is what I read.",
            ).length,
          { timeout: 20_000 },
        )
        .toBe(1);

    // 1. In the channel: the low stock, and one sentence for what stays out.
    const inChannel = agent.expectQuestion({
      question: "what needs me today?",
      tool: TOOL,
    });
    await askInSlack(
      "Ev_NEEDS_CHANNEL",
      CHANNEL_ID,
      ROOT_TS,
      "what needs me today?",
    );
    await answered(CHANNEL_ID);
    const channel = inChannel.outcome();
    expect(channel.found[0]).toBe(TOOL);
    expect(kindsOf(channel.answer)).toContain("low_stock");
    expect(kindsOf(channel.answer)).not.toContain("order_to_pack");
    expect(channel.text).not.toContain(orderId);
    expect(channel.answer).toMatchObject({
      notRead: [],
      notShownHere: expect.stringContaining("other people read this chat"),
    });

    // 2. In a direct message only the operator reads, so the order is there.
    const inMessage = agent.expectQuestion({
      question: "and what waits for me now?",
      tool: TOOL,
    });
    await askInSlack(
      "Ev_NEEDS_DM",
      DM_CHANNEL_ID,
      DM_ROOT_TS,
      "and what waits for me now?",
    );
    await answered(DM_CHANNEL_ID);
    const message = inMessage.outcome();
    expect(kindsOf(message.answer)).toEqual(
      expect.arrayContaining(["low_stock", "order_to_pack"]),
    );
    expect(message.text).toContain(orderId);
    expect(message.answer).toMatchObject({ notRead: [], notShownHere: null });

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/needs-me-slack.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          channel: channel.answer,
          directMessage: message.answer,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

function kindsOf(answer: unknown): readonly string[] {
  if (!isRecord(answer) || !Array.isArray(answer.waiting))
    throw new Error(`No list in ${JSON.stringify(answer)}`);
  return answer.waiting.filter(isRecord).map(({ kind }) => String(kind));
}
