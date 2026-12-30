// The signal of the order queue pages (Plan 97 phase 2), on the production
// Worker and Commerce: a paid order reaches each open page at once, and a page
// hears nothing about a change that is not for it. A socket survives a sleeping
// Organisation, and it ends when its person loses the role.
import { env, exports } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import {
  parseOrderQueueEntries,
  parseOrderQueueSignal,
  parseSoldOutItems,
  type OrderQueueChange,
  type OrderQueueEntry,
} from "@kiji-kinetics/control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { runScheduledCommerceOutboxReconciliation } from "@kiji-kinetics/area-commerce/server/outbox-worker";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { isRecord } from "@kiji-kinetics/std";

import type { OrganisationDO } from "../../src/actors/organisation";
import { placePickupOrder } from "./cafe-order-support";
import { commerceWebhookPosts } from "./commerce-network";
import {
  DRINK_ENTRY,
  MENU_ID,
  OAT_MILK_MOD,
  setupRegisterShop,
} from "./counter-register-support";
import { send } from "./device-fleet-support";
import { runArmedAlarm } from "./durable-object-alarm-support";
import {
  closeSocket,
  controlReadHeaders,
  dueSocketSweepNow,
  expectPong,
  nextCloseCode,
  openSocket,
  PUBLIC_ORIGIN,
} from "./hibernatable-socket-support";
import { operate } from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";
import { PlanJourney } from "./production-plan-support";
import { WriteMeter } from "./write-meter";

/** The plan's target for the median and for the worst order. */
const TARGET_MEDIAN_MS = 3_000;
const TARGET_WORST_MS = 10_000;
/** A signal that has not come within this time does not come. */
const QUIET_MS = 7_000;
/** One sweep each five minutes while a page is open. */
const SWEEPS_PER_HOUR = 12;

it(
  "signals each open order queue page at once when an order is paid, moves or an item sells out, stays quiet for a catalogue change and a viewer, and ends with the role",
  { timeout: 300_000 },
  orderQueueSignalJourney,
);

async function orderQueueSignalJourney(): Promise<void> {
  const { organisationId, merchantId, base, owner, staff, viewer } =
    await setupRegisterShop("kitchen-signal");
  const queuePath = `${base}/commerce/order-queue`;
  const socketPath = `${queuePath}/socket`;
  // Pantry becomes a webhook subscriber of the shop and reads its setup.
  await runScheduledCommerceOutboxReconciliation(env, Date.now());
  const organisation = await requireActiveOrganisationActor<OrganisationDO>({
    env,
    organisationId,
    now: Date.now(),
  });

  // 1. A viewer, a page of another site and a plain read get no socket.
  const refused = async (headers: Record<string, string>): Promise<number> =>
    (await exports.default.fetch(socketPath, { headers })).status;
  const upgrade = { Upgrade: "websocket", Origin: PUBLIC_ORIGIN };
  const viewerStatus = await refused({
    ...controlReadHeaders(viewer.session),
    ...upgrade,
  });
  expect(viewerStatus).toBe(404);
  expect(
    await refused({
      ...controlReadHeaders(staff.session),
      ...upgrade,
      Origin: "https://elsewhere.example",
    }),
  ).toBe(403);
  expect(await refused(controlReadHeaders(staff.session))).toBe(426);

  const tablet = new SignalLog(await openSocket(socketPath, staff.session));
  const counter = new SignalLog(await openSocket(socketPath, owner.session));
  const read = async (): Promise<readonly OrderQueueEntry[]> => {
    const answer = await send(queuePath, staff.session, "GET");
    const entries = parseOrderQueueEntries(
      isRecord(answer.body) ? answer.body.entries : null,
    );
    if (entries === null) throw new Error(JSON.stringify(answer.body));
    return entries;
  };
  const pay = async (key: string): Promise<string> =>
    (
      await placePickupOrder(
        merchantId,
        CAFE_STOREFRONT_ID,
        [
          {
            kind: "menu",
            menuId: MENU_ID,
            menuEntryId: DRINK_ENTRY,
            modifierOptionIds: [OAT_MILK_MOD],
            quantity: 1,
          },
        ],
        { key, email: "buyer-private@example.test" },
      )
    ).orderId;

  try {
    // 2. Ten customers pay, some close together. After each payment the first
    //    signal comes, and the read that it starts shows the order.
    const waits: number[] = [];
    for (let order = 0; order < 10; order += 1) {
      tablet.clear();
      const orderId = await pay(`order-${order}`);
      const paidAt = Date.now();
      await tablet.next("orders");
      let entries = await read();
      // The payment commits in steps; a later signal brings its last one.
      while (!entries.some((entry) => entry.orderId === orderId)) {
        await tablet.next("orders");
        entries = await read();
      }
      waits.push(Date.now() - paidAt);
      if (order % 3 === 0) await new Promise((done) => setTimeout(done, 1_500));
    }
    const sorted = [...waits].sort((first, second) => first - second);
    const median = sorted[Math.floor(sorted.length / 2)] ?? Infinity;
    const worst = sorted.at(-1) ?? Infinity;
    expect(median, JSON.stringify(waits)).toBeLessThan(TARGET_MEDIAN_MS);
    expect(worst, JSON.stringify(waits)).toBeLessThan(TARGET_WORST_MS);

    // 2b. The queue holds its messages, as a batch that waits does in
    //     production. The pages hear the post itself.
    await quiet([tablet]);
    const sendMessage = env.EVENT_Q.send;
    let held = 0;
    env.EVENT_Q.send = (() => {
      held += 1;
      return Promise.resolve();
    }) as unknown as typeof sendMessage;
    try {
      const orderId = await pay("queue-held");
      const paidAt = Date.now();
      await tablet.next("orders");
      while (!(await read()).some((entry) => entry.orderId === orderId))
        await tablet.next("orders");
      expect(Date.now() - paidAt).toBeLessThan(TARGET_MEDIAN_MS);
      expect(held).toBeGreaterThan(0);
    } finally {
      env.EVENT_Q.send = sendMessage;
    }

    // 2c. The signal hangs in the Organisation Actor. The post does not wait
    //     for it, so the engine's posts still arrive.
    // The messages that 2b held are lost: the five-minute run reads for them.
    await runScheduledCommerceOutboxReconciliation(env, Date.now());
    await quiet([tablet]);
    const prototype = await runInDurableObject(
      organisation,
      (instance) => Object.getPrototypeOf(instance) as OrganisationDO,
    );
    const signalOrderQueue = prototype.signalOrderQueue;
    // A pending timer: the runtime ends a call whose promise can never settle.
    let hung = 0;
    prototype.signalOrderQueue = () => {
      hung += 1;
      return new Promise((done) => setTimeout(done, 60_000, 0));
    };
    try {
      await pay("signal-hangs");
      // A post that waited until the engine gave it up stays pending for the
      // engine's retry a minute later, and holds the shop's other posts.
      await expect
        .poll(
          async () => {
            const listed =
              await providerClient().listWebhookSubscriptions(merchantId);
            return listed.ok ? listed.value[0]?.pending : null;
          },
          { timeout: 25_000, interval: 500 },
        )
        .toBe(0);
      expect(hung).toBeGreaterThan(0);
    } finally {
      prototype.signalOrderQueue = signalOrderQueue;
    }

    // 2d. Pantry loses its secret, so it refuses the next posts. No page hears
    //     the order; the five-minute run takes a new secret, reads the feed and
    //     tells the pages.
    await runScheduledCommerceOutboxReconciliation(env, Date.now());
    await organisationDatabase(organisationId)
      .prepare(
        "UPDATE commerce_webhook_subscription SET sealed_secret = ? WHERE organisation_id = ?",
      )
      .bind("AAAAAAAAAAAAAAAA.AAAA", organisationId)
      .run();
    await quiet([tablet]);
    const lostPost = await pay("post-lost");
    await new Promise((done) => setTimeout(done, 3_000));
    expect(tablet.changes).toEqual([]);
    await runScheduledCommerceOutboxReconciliation(env, Date.now());
    await tablet.next("orders");
    expect((await read()).map((open) => open.orderId)).toContain(lostPost);

    // 3. A move on one tablet reaches the other, with no order in the signal.
    const entry = (await read())[0];
    if (entry === undefined) throw new Error("No open order");
    await quiet([tablet, counter]);
    const moved = await send(
      `${base}/operations/order_queue.advance`,
      staff.session,
      "POST",
      { input: { fulfillmentId: entry.fulfillmentId, action: "ready" } },
    );
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    await counter.next("orders");
    expect(counter.frames.join()).not.toContain(entry.orderId);
    expect(counter.frames.join()).not.toContain(entry.code);

    // 4. A sold-out mark reaches the pages as its own change.
    await quiet([tablet, counter]);
    const items = await send(`${base}/commerce/sold-out`, staff.session, "GET");
    const item = parseSoldOutItems(
      isRecord(items.body) ? items.body.items : null,
    )?.[0];
    if (item === undefined) throw new Error(JSON.stringify(items.body));
    const marked = await operate({ organisationId }, staff, "sold_out.mark", {
      variantId: item.variantId,
      soldOut: true,
      deviceTimeZone: "Asia/Tokyo",
    });
    expect(marked.status, JSON.stringify(marked.body)).toBe(200);
    await counter.next("sold_out");
    await quiet([tablet, counter]);
    expect(counter.changes).not.toContain("orders");

    // 5. Staff change a product. Its post reaches Pantry, and no page hears it.
    tablet.clear();
    counter.clear();
    const posts = commerceWebhookPosts.length;
    const shop = new PlanJourney(organisationId, merchantId, owner.session);
    await shop.describeProduct("taro_cookie");
    await expect
      .poll(() => commerceWebhookPosts.length, { timeout: 10_000 })
      .toBeGreaterThan(posts);
    await new Promise((done) => setTimeout(done, QUIET_MS));
    expect(tablet.changes).toEqual([]);
    expect(counter.changes).toEqual([]);

    // 5b. What two open pages cost the shop in one quiet hour: twelve sweeps
    //     of their sockets. A sweep stores its next time and its alarm. The
    //     journey itself writes two of the five rows, to make the sweep due.
    const meter = new WriteMeter({ commerceMerchantId: merchantId });
    const quietHour = await meter.during(async () => {
      for (let sweep = 0; sweep < SWEEPS_PER_HOUR; sweep += 1) {
        await runInDurableObject(organisation, dueSocketSweepNow);
        await runArmedAlarm(organisation);
      }
    });
    expect(quietHour, "writes of one quiet hour with two open pages").toEqual({
      "rows ORGANISATION": 5 * SWEEPS_PER_HOUR,
    });

    // 6. The Organisation leaves memory. The sockets stay, and the next paid
    //    order wakes it and reaches them.
    await evictDurableObject(organisation);
    await expectPong(tablet.socket);
    tablet.clear();
    const afterSleep = await pay("after-sleep");
    await tablet.next("orders");
    expect((await read()).map((open) => open.orderId)).toContain(afterSleep);

    // 7. The staff member becomes a viewer. The next sweep closes the tablet's
    //    socket for good and keeps the owner's.
    await organisationDatabase(organisationId)
      .prepare(
        `UPDATE service_role_grant SET role = 'viewer'
         WHERE organisation_id = ? AND user_id = ? AND role = 'operator'`,
      )
      .bind(organisationId, staff.identity.userId)
      .run();
    const closed = nextCloseCode(tablet.socket);
    await runInDurableObject(organisation, dueSocketSweepNow);
    await runArmedAlarm(organisation);
    expect(await closed).toBe(4403);
    await expectPong(counter.socket);

    // 8. The last page closes. One more sweep finds no socket, and the sweeps
    //    end: an Organisation with no open page pays nothing.
    await closeSocket(counter.socket);
    await runInDurableObject(organisation, dueSocketSweepNow);
    await runArmedAlarm(organisation);
    const sweepsLeft = await runInDurableObject(
      organisation,
      (_instance, state) =>
        state.storage.sql
          .exec("SELECT due_at FROM hibernatable_socket_sweep")
          .toArray().length,
    );
    expect(sweepsLeft, "sweeps that stay due with no open page").toBe(0);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-97/kitchen-order-signal.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          paymentToReadMs: { waits, median, worst },
          refusals: { viewer: viewerStatus, otherSite: 403, noUpgrade: 426 },
          // Two of the five rows of a sweep are the journey's own.
          quietHourWithTwoPages: quietHour,
          sweepsWithNoPage: sweepsLeft,
          catalogueChange: { posts: "reached Pantry", signals: 0 },
        }),
      },
    );
    expect(written.status, await written.clone().text()).toBe(200);
  } finally {
    await Promise.all([tablet.socket, counter.socket].map(closeSocket));
  }
}

/** What one open page heard. */
class SignalLog {
  readonly socket: WebSocket;
  readonly frames: string[] = [];
  readonly changes: OrderQueueChange[] = [];
  #waiting: (() => void)[] = [];

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const change = parseOrderQueueSignal(event.data);
      if (change === null) return;
      this.frames.push(String(event.data));
      this.changes.push(change);
      for (const wake of this.#waiting.splice(0)) wake();
    });
  }

  clear(): void {
    this.changes.length = 0;
  }

  /** Takes the next signal of this kind, one that came already included. */
  async next(wanted: OrderQueueChange): Promise<void> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const index = this.changes.indexOf(wanted);
      if (index >= 0) {
        this.changes.splice(index, 1);
        return;
      }
      if (Date.now() > deadline) throw new Error(`No ${wanted} signal came`);
      await Promise.race([
        new Promise<void>((wake) => this.#waiting.push(wake)),
        new Promise((done) => setTimeout(done, 1_000)),
      ]);
    }
  }
}

/** Waits until the signals of earlier events are over, and forgets them. */
async function quiet(logs: readonly SignalLog[]): Promise<void> {
  await new Promise((done) => setTimeout(done, QUIET_MS));
  for (const log of logs) log.clear();
}
