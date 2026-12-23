// The read gate (FND-12): one read, `order_times.read`, for a page and for an
// agent. Staff and administrators may read how long the orders took, and a
// viewer may not. The page and the agent get the same answer. In a public
// Slack channel, where viewers read too, the answer waits for a person who
// may read it. In a direct message it goes to the person who asked, and the
// same question one more time gives the same answer.
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { placeCafeOrder } from "./cafe-order-support";
import { controlBase, send } from "./device-fleet-support";
import { joiner, member, pendingOf } from "./held-exit-support";
import { activateOrganisation } from "./kitchen-slack-support";
import { network } from "./network";
import { givePortalHandles } from "./permission-request-support";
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

const TOOL = "order_times_read";
const ANSWER = "Here is what I read.";
const HOUR = 60 * 60 * 1000;

it(
  "gives one read to a page and to an agent, refuses a viewer, and holds the answer in a channel that viewers read",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const joining = await joiner();
    const fixture = await installSlackActorFixture();
    const owner = fixture.ownerSession;
    const viewer = await member(joining, "Weekend helper", "viewer");
    await activateOrganisation();
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const shop = await openReadShop({
      organisationId: ORGANISATION_ID,
      userId: owner.session.userId,
      session: owner,
    });
    const orderId = await placeCafeOrder(shop.merchantId, ["item_cookie"]);
    const input = {
      start: new Date(Date.now() - HOUR).toISOString(),
      end: new Date(Date.now() + HOUR).toISOString(),
    };
    const page = (
      session: typeof owner,
      asked: Readonly<Record<string, string>> = input,
    ) =>
      send(
        `${controlBase(ORGANISATION_ID)}/reads/order_times.read?${new URLSearchParams({ input: JSON.stringify(asked) })}`,
        session,
        "GET",
      );

    // 1. The page of the owner has the order. A viewer gets a refusal with
    //    no word of it, and a closed window is refused.
    const read = await page(owner);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body).toMatchObject({
      view: {
        summary: { orders: 1, completed: 0, averageMinutes: null },
        orders: [{ orderId, stage: "preparing", channel: "online" }],
        more: false,
      },
    });
    const refused = await page(viewer.session);
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).not.toContain(orderId);
    expect(
      (await page(owner, { start: input.end, end: input.start })).status,
    ).toBe(422);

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
    const postsIn = (channelId: string): string[] =>
      slack.messages.flatMap(({ channel, text }) =>
        channel === channelId && text !== undefined ? [text] : [],
      );
    const ask = async (question: string, channelId: string, ts: string) => {
      const script = agent.expectQuestion({ question, tool: TOOL, input });
      const before = postsIn(channelId).length;
      await askInSlack(`Ev_${ts.replace(".", "_")}`, channelId, ts, question);
      await expect
        .poll(() => script.output, { timeout: 20_000 })
        .not.toBeNull();
      await expect
        .poll(() => postsIn(channelId).length, { timeout: 20_000 })
        .toBeGreaterThan(before);
      return script.outcome();
    };

    // 2. A member of staff asks in a direct message. The agent finds the read
    //    and gets the answer of the page.
    const direct = await ask(
      "how long did the orders take today?",
      DM_CHANNEL_ID,
      "1787500200.000001",
    );
    expect(direct.offeredFirst).not.toContain(TOOL);
    expect(direct.found[0]).toBe(TOOL);
    expect(ordersOf(direct.answer)).toEqual(ordersOf(viewOf(read.body)));
    expect(postsIn(DM_CHANNEL_ID).at(-1)).toBe(ANSWER);

    // 3. The same question one more time gives the same orders.
    const again = await ask(
      "one more time: were the orders late?",
      DM_CHANNEL_ID,
      "1787500300.000001",
    );
    expect(ordersOf(again.answer)).toEqual(ordersOf(direct.answer));

    // 4. In the public channel the answer waits, and the thread gets a
    //    notice with no word of it. The owner may decide.
    const channel = await ask(
      "which orders were slow today?",
      CHANNEL_ID,
      ROOT_TS,
    );
    expect(ordersOf(channel.answer)).toEqual(ordersOf(direct.answer));
    const notices = postsIn(CHANNEL_ID).filter((text) =>
      text.includes("private content"),
    );
    expect(notices).toHaveLength(1);
    expect(postsIn(CHANNEL_ID)).not.toContain(ANSWER);
    const waiting = await pendingOf({ session: owner });
    expect(waiting).toHaveLength(1);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/read-gate.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          page: read.body,
          viewer: refused,
          directMessage: direct.answer,
          channel: { read: channel.answer, posted: notices },
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

function viewOf(body: unknown): unknown {
  return isRecord(body) ? body.view : null;
}

/** The orders without the minutes, which go on while an order waits. */
function ordersOf(view: unknown): readonly unknown[] {
  if (!isRecord(view) || !Array.isArray(view.orders))
    throw new Error(`No orders in ${JSON.stringify(view)}`);
  return view.orders.filter(isRecord).map(({ minutes, ...order }) => {
    expect(minutes).toEqual(expect.any(Number));
    return order;
  });
}
