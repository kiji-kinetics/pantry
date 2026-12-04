// Plan 104: order ahead and pick up. A café serves Monday to Saturday, 08:00
// to 18:00 in Tokyo, and takes two orders in each 15 minutes. On Friday
// evening the shop is closed and the orders for Saturday are closed too, so
// the first day on offer is Monday. Two buyers take Monday 08:00, the third is
// told that the time is full, and a latte that staff marked sold out today is
// on sale for Monday. A pause stops every later time. Set
// ORDER_AHEAD_ARTIFACT_DIR to keep the run's evidence; the file repeats byte
// for byte for the same commit.
import type { CommerceStorefrontClient } from "@kiji-kinetics/commerce-client";
import type { CommercePickupAheadPolicyV1 } from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import { expect, it } from "vitest";

import {
  Buyer,
  LOCATION,
  STOREFRONT,
  catalogFor,
  merchantId,
  republishCafeMenu,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const MENU = "menu_cafe_main";
const LATTE = {
  kind: "menu" as const,
  menuId: MENU,
  menuEntryId: "menu_entry_sesame_latte",
  modifierOptionIds: [],
  quantity: 1,
};
// Tokyo is nine hours ahead of UTC, with no clock change.
const FRIDAY_2100 = "2026-08-14T12:00:00.000Z";
const SATURDAY_0900 = "2026-08-15T00:00:00.000Z";
const SATURDAY_1000 = "2026-08-15T01:00:00.000Z";
const SUNDAY_0900 = "2026-08-16T00:00:00.000Z";
const MONDAY_0800 = "2026-08-16T23:00:00.000Z";
const MONDAY_0805 = "2026-08-16T23:05:00.000Z";
const MONDAY_0815 = "2026-08-16T23:15:00.000Z";
const MONDAY_0830 = "2026-08-16T23:30:00.000Z";
const MONDAY_1800 = "2026-08-17T09:00:00.000Z";
const TWO_IN_A_SLOT: CommercePickupAheadPolicyV1 = {
  state: "on",
  daysAhead: 3,
  slotMinutes: 15,
  slotCapacity: 2,
  cutoff: "18:00",
  pausedUntil: null,
};

it(
  "offers the open pickup times of a shop and refuses a closed day, a late order and a full slot",
  { timeout: 60_000 },
  orderAheadJourney,
);

async function orderAheadJourney(): Promise<void> {
  let clock = Date.parse(FRIDAY_2100);
  const backend = await startBackend({
    now: () => new Date(clock).toISOString(),
  });
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };

  const setPolicy = async (policy: CommercePickupAheadPolicyV1) => {
    const current = await required(
      admin.readStorefrontPickupAhead(merchantId, STOREFRONT),
    );
    return required(
      admin.setStorefrontPickupAhead(merchantId, STOREFRONT, {
        expectedRevision: current.revision,
        policy,
      }),
    );
  };
  // Each buyer starts a session at the time of the shop's clock.
  const orderFor = async (name: string, pickupAt: string | undefined) => {
    const person = await Buyer.start(buyer, name);
    person.pickupAt = pickupAt;
    const quote = await person.tryQuote([LATTE]);
    if (quote.kind === "refused")
      return quote.error !== undefined && "field" in quote.error
        ? quote.error.field
        : "refused";
    await person.pay(quote.checkout);
    return "paid";
  };
  const menuServing = async () =>
    (await catalogFor(buyer)).menus.find((menu) => menu.menuId === MENU)
      ?.serving ?? "no menu";

  try {
    const published = await republishCafeMenu(admin, "monday_to_saturday", {
      kind: "schedule",
      timeZone: "Asia/Tokyo",
      slots: [
        {
          days: ["mon", "tue", "wed", "thu", "fri", "sat"],
          startsAt: "08:00",
          endsAt: "18:00",
        },
      ],
    });
    expect(published).toMatchObject({ outcome: "applied" });

    // The shop is closed, and it takes no order ahead yet.
    expect(await menuServing()).toBe("no menu");
    expect((await pickupTimes(buyer)).state).toBe("off");
    const unset = await required(
      admin.readStorefrontPickupAhead(merchantId, STOREFRONT),
    );
    expect(unset).toMatchObject({ revision: 0, policy: { state: "off" } });

    // The owner turns order ahead on. The menu is back on the page.
    expect(await setPolicy(TWO_IN_A_SLOT)).toMatchObject({
      outcome: "set",
      pickupAhead: { revision: 1 },
    });
    expect(await menuServing()).toBe("later");

    // Friday 21:00: Saturday is past the cut-off and Sunday is closed.
    const fridayEvening = await pickupTimes(buyer);
    expect(fridayEvening).toMatchObject({
      state: "open",
      timeZone: "Asia/Tokyo",
      slotMinutes: 15,
    });
    expect(fridayEvening.days.map((day) => day.date)).toEqual(["2026-08-17"]);
    const monday = fridayEvening.days[0]?.slots ?? [];
    expect(monday).toHaveLength(40);
    expect(monday[0]).toEqual({ at: MONDAY_0800, state: "open" });
    expect(monday.at(-1)?.at).toBe("2026-08-17T08:45:00.000Z");

    const refusals = {
      "as soon as possible, shop closed": await orderFor("ana_now", undefined),
      "Saturday, after the cut-off": await orderFor("ben_sat", SATURDAY_0900),
      "Sunday, closed": await orderFor("cai_sun", SUNDAY_0900),
      "Monday at closing time": await orderFor("dee_late", MONDAY_1800),
    };
    expect(refusals).toEqual({
      "as soon as possible, shop closed": "checkout.menu",
      "Saturday, after the cut-off": "checkout.pickupAt",
      "Sunday, closed": "checkout.menu",
      "Monday at closing time": "checkout.menu",
    });

    // Staff marked the latte sold out today. It is on sale for Monday.
    const snapshot = await required(admin.readStockSnapshot(merchantId));
    await required(
      admin.markSoldOut({
        merchantId,
        expectedMerchantRevision: snapshot.commerce.merchantRevision,
        idempotencyKey: "latte_sold_out_friday",
        locationId: LOCATION,
        variantId: "variant_sesame_latte",
        mark: { kind: "today", timeZone: "Asia/Tokyo" },
      }),
    );
    const slot = {
      "first buyer, Monday 08:00": await orderFor("eri_first", MONDAY_0800),
      "second buyer, Monday 08:05": await orderFor("fay_second", MONDAY_0805),
      "third buyer, Monday 08:00": await orderFor("gus_third", MONDAY_0800),
      "third buyer, Monday 08:15": await orderFor("gus_next", MONDAY_0815),
    };
    expect(slot).toEqual({
      "first buyer, Monday 08:00": "paid",
      "second buyer, Monday 08:05": "paid",
      "third buyer, Monday 08:00": "checkout.pickupFull",
      "third buyer, Monday 08:15": "paid",
    });
    const afterOrders = (await pickupTimes(buyer)).days[0]?.slots.slice(0, 3);
    expect(afterOrders).toEqual([
      { at: MONDAY_0800, state: "full" },
      { at: MONDAY_0815, state: "open" },
      { at: MONDAY_0830, state: "open" },
    ]);

    // The kitchen sees each order with the time that its buyer chose.
    const queue = (await required(admin.readPickupQueue(merchantId))).entries
      .map((entry) => ({
        pickupChosen: entry.pickupChosen,
        expectedBy: entry.expectedBy,
      }))
      .sort((first, second) =>
        String(first.expectedBy).localeCompare(String(second.expectedBy)),
      );
    expect(queue).toEqual([
      { pickupChosen: true, expectedBy: MONDAY_0800 },
      { pickupChosen: true, expectedBy: MONDAY_0805 },
      { pickupChosen: true, expectedBy: MONDAY_0815 },
    ]);

    // A change that was read before another change is refused.
    const stale = await required(
      admin.setStorefrontPickupAhead(merchantId, STOREFRONT, {
        expectedRevision: 0,
        policy: { ...TWO_IN_A_SLOT, slotCapacity: 9 },
      }),
    );
    expect(stale).toEqual({
      schemaVersion: "commerce.storefront-pickup-ahead-change.v1",
      outcome: "stale",
      actualRevision: 1,
    });

    // The owner pauses order ahead until Saturday midnight.
    await setPolicy({
      ...TWO_IN_A_SLOT,
      pausedUntil: "2026-08-15T15:00:00.000Z",
    });
    const paused = {
      state: (await pickupTimes(buyer)).state,
      order: await orderFor("hal_paused", MONDAY_0815),
    };
    expect(paused).toEqual({ state: "paused", order: "checkout.pickupAt" });
    await setPolicy(TWO_IN_A_SLOT);

    // Saturday 10:00: the shop serves. Today, Monday and Tuesday are on offer.
    clock = Date.parse(SATURDAY_1000);
    expect(await menuServing()).toBe("now");
    const saturday = await pickupTimes(buyer);
    expect(saturday.days.map((day) => day.date)).toEqual([
      "2026-08-15",
      "2026-08-17",
      "2026-08-18",
    ]);
    // The first time of today is after the lead time of 15 minutes.
    expect(saturday.days[0]?.slots[0]?.at).toBe("2026-08-15T01:15:00.000Z");
    expect(await orderFor("ivy_now", undefined)).toBe("paid");

    // A buyer reviews an order for now, then moves it to Monday 08:30.
    const kai = await Buyer.start(buyer, "kai_moves");
    const forNow = await kai.tryQuote([LATTE]);
    if (forNow.kind === "refused") throw new Error("kai has no quote");
    const moved = await kai.refresh(forNow.checkout, [LATTE], MONDAY_0830);
    const changedTime = {
      before: forNow.checkout.quote.pickup.readyAt,
      after: moved.quote.pickup.readyAt,
      paid: await kai.pay(moved).then(() => "paid"),
    };
    expect(changedTime).toEqual({
      before: "2026-08-15T01:15:00.000Z",
      after: MONDAY_0830,
      paid: "paid",
    });

    // With the policy off, the lead time is the only rule, as before.
    await setPolicy({ ...TWO_IN_A_SLOT, state: "off" });
    const off = {
      state: (await pickupTimes(buyer)).state,
      "a fourth order in the full slot": await orderFor("jon_off", MONDAY_0800),
    };
    expect(off).toEqual({
      state: "off",
      "a fourth order in the full slot": "paid",
    });

    Object.assign(evidence, {
      fridayEvening: {
        days: fridayEvening.days.map((day) => ({
          date: day.date,
          first: day.slots[0]?.at,
          last: day.slots.at(-1)?.at,
          slots: day.slots.length,
        })),
      },
      refusals,
      slot,
      afterOrders,
      queue,
      stale: stale.outcome,
      paused,
      saturdayDays: saturday.days.map((day) => day.date),
      changedTime,
      off,
    });
  } finally {
    writeEvidence("ORDER_AHEAD_ARTIFACT_DIR", "order-ahead", evidence);
    backend.close();
  }
}

async function pickupTimes(buyer: CommerceStorefrontClient) {
  const session = await required(
    buyer.createSession(merchantId, STOREFRONT, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  return required(buyer.readPickupTimes(merchantId, STOREFRONT, session.token));
}
