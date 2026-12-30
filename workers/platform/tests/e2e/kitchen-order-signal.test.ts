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

const TARGET_MEDIAN_MS = 3_000;
const TARGET_WORST_MS = 10_000;
const QUIET_MS = 7_000;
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
  await runScheduledCommerceOutboxReconciliation(env, Date.now());
  const organisation = await requireActiveOrganisationActor<OrganisationDO>({
    env,
    organisationId,
    now: Date.now(),
  });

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
    const waits: number[] = [];
    for (let order = 0; order < 10; order += 1) {
      tablet.clear();
      const orderId = await pay(`order-${order}`);
      const paidAt = Date.now();
      await tablet.next("orders");
      let entries = await read();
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

    await runScheduledCommerceOutboxReconciliation(env, Date.now());
    await quiet([tablet]);
    const prototype = await runInDurableObject(
      organisation,
      (instance) => Object.getPrototypeOf(instance) as OrganisationDO,
    );
    const signalOrderQueue = prototype.signalOrderQueue;
    let hung = 0;
    prototype.signalOrderQueue = () => {
      hung += 1;
      return new Promise((done) => setTimeout(done, 60_000, 0));
    };
    try {
      await pay("signal-hangs");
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

    await evictDurableObject(organisation);
    await expectPong(tablet.socket);
    tablet.clear();
    const afterSleep = await pay("after-sleep");
    await tablet.next("orders");
    expect((await read()).map((open) => open.orderId)).toContain(afterSleep);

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

async function quiet(logs: readonly SignalLog[]): Promise<void> {
  await new Promise((done) => setTimeout(done, QUIET_MS));
  for (const log of logs) log.clear();
}
