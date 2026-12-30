import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { CommerceStorefrontClient } from "@kiji-kinetics/commerce-client";
import { newConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import {
  placePickupOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { connectCommerceFixture } from "./commerce-support";
import { send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  post,
  type Member,
} from "./memory-support";
import { toolValue } from "./bake-support";
import { network } from "./network";
import { providerClient } from "./pi-sdk-effect-support";
import { chatDirect } from "./chat-journey-support";
import {
  activityCounts,
  allowWaitingOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  chatThrough,
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";

const MERCHANT_ID = "merchant_order_ahead";
const BUYER_EMAIL = "buyer-private@example.test";
const TIME_ZONE = "Asia/Tokyo";
const ORIGIN = "https://localhost";
const DAY = 86_400_000;
const JAPAN_OFFSET = 9 * 3_600_000;

function japanDate(days: number): string {
  return new Date(Date.now() + JAPAN_OFFSET + days * DAY)
    .toISOString()
    .slice(0, 10);
}

function tomorrowAt(clock: string): string {
  return new Date(
    Date.parse(`${japanDate(1)}T${clock}:00.000Z`) - JAPAN_OFFSET,
  ).toISOString();
}

function change(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    state: null,
    daysAhead: null,
    slotMinutes: null,
    slotCapacity: null,
    cutoff: null,
    expectedRevision: null,
    ...fields,
  };
}

const SCRIPTS: Readonly<Record<string, ChatScript>> = {
  READAHEAD: { tool: "order_ahead_read", args: {} },
  PAUSEAHEAD: {
    tool: "order_ahead_pause",
    args: { paused: true },
    ask: {
      capabilityIds: ["commerce.order_ahead.manage"],
      entityTypeReads: [],
    },
  },
  FIVEINASLOT: {
    tool: "order_ahead_set",
    args: change({ slotCapacity: 5 }),
  },
  NINETYDAYS: { tool: "order_ahead_set", args: change({ daysAhead: 90 }) },
};

it(
  "takes two orders for a slot after the owner turns order ahead on, lets staff pause it, and lets the chat agent read tomorrow's orders and pause it with the person's checks",
  { timeout: 480_000 },
  orderAheadJourney,
);

async function orderAheadJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, viewer, paths } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "order-ahead-staff",
    "operator",
  );
  await connectCommerceFixture(owner.organisationId, owner.userId, MERCHANT_ID);
  const demo = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: owner.organisationId,
    merchantId: MERCHANT_ID,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!demo.ok) throw new Error(JSON.stringify(demo.error));
  await publishCafeMenu(MERCHANT_ID, {
    kind: "schedule",
    timeZone: TIME_ZONE,
    slots: [
      {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        startsAt: "00:00",
        endsAt: "24:00",
      },
    ],
  });
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0 };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, SCRIPTS),
    ),
  );

  const settingsUrl = `${ORIGIN}${paths.organisation}/commerce/order-ahead`;
  const readSettings = (person: Member) =>
    send(settingsUrl, person.session, "GET");
  const save = async (
    person: Member,
    body: Record<string, unknown>,
  ): Promise<Readonly<{ status: number; body: unknown }>> => {
    const { pause, slotCapacity, cutoff, ...settings } = body;
    const changed =
      pause === undefined
        ? await operate(fixture, person, "order_ahead.set", {
            ...change(settings),
            ...(slotCapacity === undefined
              ? {}
              : { slotCapacity: slotCapacity ?? 0 }),
            ...(cutoff === undefined ? {} : { cutoff: cutoff ?? "none" }),
          })
        : await operate(fixture, person, "order_ahead.pause", {
            paused: pause === "today",
          });
    return changed.status === 200 ? readSettings(person) : changed;
  };
  const order = async (
    key: string,
    clock: string,
    entries: readonly string[],
  ): Promise<string> => {
    try {
      await placePickupOrder(
        MERCHANT_ID,
        CAFE_STOREFRONT_ID,
        entries.map((menuEntryId) => ({
          kind: "menu" as const,
          menuId: "menu_cafe_main",
          menuEntryId,
          modifierOptionIds: [],
          quantity: 1,
        })),
        { key, email: BUYER_EMAIL, pickupAt: tomorrowAt(clock) },
      );
      return "paid";
    } catch (error) {
      const field = /checkout\.[A-Za-z]+/u.exec(String(error));
      if (field === null) throw error;
      return field[0];
    }
  };

  const unset = await readSettings(owner);
  expect(unset.status, JSON.stringify(unset.body)).toBe(200);
  expect(unset.body).toMatchObject({
    revision: 0,
    policy: { state: "off" },
    timeZone: TIME_ZONE,
    paused: false,
  });
  expect((await orderPage()).state).toBe("off");

  const viewerRead = await readSettings(viewer);
  expect(viewerRead.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const twoInASlot = {
    expectedRevision: 0,
    state: "on",
    daysAhead: 2,
    slotMinutes: 30,
    slotCapacity: 2,
    cutoff: null,
  };
  const staffSave = await save(staff, twoInASlot);
  expect(staffSave.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  expect((await orderPage()).state).toBe("off");

  const saved = await save(owner, twoInASlot);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(saved.body).toMatchObject({
    revision: 1,
    policy: { state: "on", slotMinutes: 30, slotCapacity: 2, cutoff: null },
  });
  const staleSave = await save(owner, { ...twoInASlot, slotCapacity: 9 });
  expect(staleSave.status).toBe(409);
  expect(staleSave.body).toMatchObject({ error: "order_ahead_changed" });
  const invalidSave = await save(owner, { expectedRevision: 1, daysAhead: 90 });
  expect(invalidSave.status).toBe(422);
  expect(invalidSave.body).toMatchObject({ error: "operation_input_invalid" });
  const emptySave = await save(owner, { expectedRevision: 1 });
  expect(emptySave.body).toMatchObject({ error: "order_ahead_invalid" });
  const sameSave = await save(owner, { ...twoInASlot, expectedRevision: 1 });
  expect(sameSave.body).toMatchObject({ revision: 1 });

  const offered = await orderPage();
  expect(offered).toMatchObject({
    state: "open",
    timeZone: TIME_ZONE,
    slotMinutes: 30,
  });
  expect(offered.days.map((day) => day.date)).toContain(japanDate(1));
  const slot = {
    "first buyer, 10:00": await order("first", "10:00", [
      "item_taro",
      "item_cookie",
    ]),
    "second buyer, 10:00": await order("second", "10:00", ["item_taro"]),
    "third buyer, 10:00": await order("third", "10:00", ["item_taro"]),
    "third buyer, 10:30": await order("third-later", "10:30", ["item_cookie"]),
  };
  expect(slot).toEqual({
    "first buyer, 10:00": "paid",
    "second buyer, 10:00": "paid",
    "third buyer, 10:00": "checkout.pickupFull",
    "third buyer, 10:30": "paid",
  });

  await chatThrough(fixture, owner, "GETREADY");
  await chatThrough(fixture, owner, "READAHEAD", "Read customer orders");
  const read = journey.outputs.READAHEAD?.replaceAll("\\", "") ?? "";
  expect(read).not.toContain(BUYER_EMAIL);
  expect(read).toContain(
    `"days":[{"date":"${japanDate(1)}","orders":3,"items":[{"title":"Taro Cookie","quantity":2},{"title":"Taro Milk Tea","quantity":2}],"times":[{"at":"${tomorrowAt("10:00")}","orders":2},{"at":"${tomorrowAt("10:30")}","orders":1}]}]`,
  );
  expect(read).toContain('"slotCapacity":2');

  await chatThrough(
    fixture,
    owner,
    "PAUSEAHEAD",
    "Change the order-ahead settings",
  );
  expect(toolValue(journey.outputs.PAUSEAHEAD ?? "")).toMatchObject({
    kind: "operation_done",
    outcome: { paused: true, changed: true },
    undo: { tool: "order_ahead_pause", input: { paused: false } },
  });
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  const paused = await readSettings(staff);
  expect(paused.body).toMatchObject({ paused: true, policy: { state: "on" } });
  if (!isRecord(paused.body) || !isRecord(paused.body.policy))
    throw new Error("No settings");
  expect(paused.body.policy.pausedUntil).not.toBeNull();
  const whilePaused = {
    orderPage: (await orderPage()).state,
    order: await order("paused", "11:00", ["item_taro"]),
  };
  expect(whilePaused).toEqual({
    orderPage: "paused",
    order: "checkout.pickupAt",
  });

  const resumed = await save(staff, { pause: "none" });
  expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
  expect(resumed.body).toMatchObject({ paused: false });
  expect(await order("resumed", "11:00", ["item_taro"])).toBe("paid");
  const ownerPause = await save(owner, { pause: "today" });
  expect(ownerPause.body).toMatchObject({ paused: true });
  const again = await save(staff, { pause: "none" });
  const twice = await save(staff, { pause: "none" });
  expect(twice.body).toMatchObject({
    paused: false,
    revision: isRecord(again.body) ? again.body.revision : null,
  });

  const fiveChat = await chatDirect(fixture, owner, "FIVEINASLOT");
  expect(toolValue(journey.outputs.FIVEINASLOT ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "order_ahead.set",
    facts: [{ label: "Orders in one slot", before: "2", after: "5" }],
  });
  expect(await readSettings(owner)).toMatchObject({
    body: { policy: { slotCapacity: 2 } },
  });
  const allowed = await allowWaitingOperation(fixture, owner, fiveChat);
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  await chatDirect(fixture, owner, "NINETYDAYS");
  expect(journey.outputs.NINETYDAYS).toContain("daysAhead");
  expect(journey.outputs.NINETYDAYS).not.toContain("operation_staged");
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  const afterAgent = await readSettings(owner);
  expect(allowed.body).toMatchObject({
    outcome: {
      changed: true,
      revision: isRecord(afterAgent.body) ? afterAgent.body.revision : null,
      replaced: { slotCapacity: 2 },
    },
  });
  expect(afterAgent.body).toMatchObject({
    policy: {
      state: "on",
      daysAhead: 2,
      slotMinutes: 30,
      slotCapacity: 5,
      cutoff: null,
      pausedUntil: null,
    },
  });
  expect(await order("third-now-fits", "10:00", ["item_taro"])).toBe("paid");

  const receipts = await activityCounts(fixture, "agent");
  expect(receipts).toEqual(
    expect.arrayContaining([
      { operation: "order_ahead.pause", status: "done", n: 1 },
      { operation: "order_ahead.set", status: "done", n: 1 },
    ]),
  );
  const replaced =
    isRecord(allowed.body) && isRecord(allowed.body.outcome)
      ? allowed.body.outcome.replaced
      : null;
  const undone = await operate(fixture, owner, "order_ahead.set", {
    ...(isRecord(replaced) ? replaced : {}),
    expectedRevision: null,
  });
  expect(undone.status, JSON.stringify(undone.body)).toBe(200);
  expect(await readSettings(owner)).toMatchObject({
    body: { policy: { state: "on", daysAhead: 2, slotCapacity: 2 } },
  });

  const spentBeforeViewer = journey.modelRequests;
  const viewerChat = await post(viewer, paths.chat, {
    kind: "message",
    conversationId: newConversationId(),
    requestId: "request_viewer_order_ahead",
    model: fixture.route.model,
    text: "PAUSEAHEAD now.",
    browserContext: { kind: "unavailable" },
  });
  expect(await viewerChat.json()).toMatchObject({
    error: "organisation_role_insufficient",
  });
  expect(journey.modelRequests).toBe(spentBeforeViewer);
  const viewerPause = await save(viewer, { pause: "today" });
  expect(viewerPause.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  expect((await orderPage()).state).toBe("open");

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-104/order-ahead.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          refusals: {
            viewerRead: "organisation_role_insufficient",
            staffSettings: "organisation_role_insufficient",
            staleSave: "order_ahead_changed",
            invalidSave: "order_ahead_invalid",
            viewerPause: "organisation_role_insufficient",
          },
          slot,
          agentRead: { orders: 3, tomorrow: true, namesNoBuyer: true },
          whilePaused,
          afterAgent: isRecord(afterAgent.body) ? afterAgent.body.policy : null,
          agentReceipts: receipts,
          viewerModelSteps: journey.modelRequests - spentBeforeViewer,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}

async function orderPage() {
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const session = await required(
    buyer.createSession(MERCHANT_ID, CAFE_STOREFRONT_ID, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  return required(
    buyer.readPickupTimes(MERCHANT_ID, CAFE_STOREFRONT_ID, session.token),
  );
}
