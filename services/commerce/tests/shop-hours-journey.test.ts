import type {
  CommerceAdminClient,
  CommerceStorefrontClient,
  ShopHours,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  Buyer,
  STOREFRONT,
  catalogFor,
  merchantId,
  pickupTimes,
  rejectionOf,
  republishCafeMenu,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const LATTE = {
  kind: "menu" as const,
  menuId: "menu_cafe_main",
  menuEntryId: "menu_entry_sesame_latte",
  modifierOptionIds: [],
  quantity: 1,
};
const WEEKDAY = {
  closed: false,
  opensAtMinute: 8 * 60,
  closesAtMinute: 18 * 60,
};
const SATURDAY = {
  closed: false,
  opensAtMinute: 9 * 60,
  closesAtMinute: 17 * 60,
};
const SUNDAY = { closed: true, opensAtMinute: 9 * 60, closesAtMinute: 17 * 60 };
const CAFE_HOURS: ShopHours = {
  timeZone: "Asia/Tokyo",
  week: [WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, SATURDAY, SUNDAY],
  specialDays: [
    { date: "2026-08-13", ...SUNDAY, reason: "Staff training" },
    { date: "2026-08-15", ...SATURDAY, closed: true, reason: "Obon" },
  ],
};
const NIGHT_MARKET = {
  date: "2026-08-14",
  ...WEEKDAY,
  closesAtMinute: 22 * 60,
  reason: "Night market",
};
const FRIDAY_1759 = Date.parse("2026-08-14T08:59:00.000Z");
const FRIDAY_1800 = Date.parse("2026-08-14T09:00:00.000Z");

it(
  "takes no pickup while the shop is closed, and takes one when it opens",
  { timeout: 60_000 },
  shopHoursJourney,
);

it(
  "takes an order ahead while the shop is closed now, for a time when it is open",
  { timeout: 60_000 },
  orderAheadJourney,
);

const FRIDAY_2100 = Date.parse("2026-08-14T12:00:00.000Z");
const SATURDAY_1000 = "2026-08-15T01:00:00.000Z";
const MONDAY_0800 = "2026-08-16T23:00:00.000Z";
const MONDAY_0830 = "2026-08-16T23:30:00.000Z";

async function orderAheadJourney(): Promise<void> {
  const backend = await startBackend({
    now: () => new Date(FRIDAY_2100).toISOString(),
  });
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };
  try {
    expect(
      await republishCafeMenu(admin, "monday_to_saturday", {
        kind: "schedule",
        timeZone: "Asia/Tokyo",
        slots: [
          {
            days: ["mon", "tue", "wed", "thu", "fri", "sat"],
            startsAt: "08:00",
            endsAt: "18:00",
          },
        ],
      }),
    ).toMatchObject({ outcome: "applied" });
    const ahead = await required(
      admin.readStorefrontPickupAhead(merchantId, STOREFRONT),
    );
    await required(
      admin.setStorefrontPickupAhead(merchantId, STOREFRONT, {
        expectedRevision: ahead.revision,
        policy: {
          state: "on",
          daysAhead: 3,
          slotMinutes: 15,
          slotCapacity: null,
          cutoff: null,
          pausedUntil: null,
        },
      }),
    );
    await required(admin.setShopHours(merchantId, { hours: CAFE_HOURS }));

    const times = await pickupTimes(buyer);
    expect(times.days.map((day) => day.date)).toEqual(["2026-08-17"]);
    expect(times.days[0]?.slots[0]?.at).toBe(MONDAY_0800);

    const orderFor = async (name: string, pickupAt: string | undefined) => {
      const person = await Buyer.start(buyer, name);
      person.pickupAt = pickupAt;
      const quote = await person.tryQuote([LATTE]);
      if (quote.kind === "refused") return quote.error;
      await person.pay(quote.checkout);
      return "paid";
    };
    const now = await orderFor("ana_now", undefined);
    const obon = await orderFor("ben_obon", SATURDAY_1000);
    const monday = await orderFor("cai_monday", MONDAY_0830);
    expect(now).toEqual({
      code: "shop_closed",
      nextOpening: { date: "2026-08-17", minute: 8 * 60 },
    });
    expect(obon).toEqual({
      code: "shop_closed",
      nextOpening: { date: "2026-08-17", minute: 8 * 60 },
    });
    expect(monday).toBe("paid");

    Object.assign(evidence, {
      offeredDays: times.days.map((day) => day.date),
      asSoonAsPossible: now,
      obonSaturday: obon,
      mondayMorning: monday,
    });
  } finally {
    writeEvidence(
      "SHOP_HOURS_ARTIFACT_DIR",
      "shop-hours-order-ahead",
      evidence,
    );
    backend.close();
  }
}

async function shopHoursJourney(): Promise<void> {
  let clock = FRIDAY_1759;
  const backend = await startBackend({
    now: () => new Date(clock).toISOString(),
  });
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };
  try {
    expect((await catalogFor(buyer)).shopHours).toBeUndefined();
    expect((await readHours(admin)).revision).toBe(0);

    const first = await required(
      admin.setShopHours(merchantId, { hours: CAFE_HOURS }),
    );
    const stored = await readHours(admin);
    expect(first.outcome).toBe("set");
    expect(stored).toMatchObject({
      revision: 1,
      hours: { timeZone: "Asia/Tokyo" },
    });
    expect(stored.hours?.specialDays.map((day) => day.date)).toEqual([
      "2026-08-15",
    ]);
    expect((await catalogFor(buyer)).shopHours).toEqual(stored.hours);

    const cai = await Buyer.start(buyer, "cai_at_1759");
    const caiQuote = await cai.quote([LATTE]);
    const eri = await RetryingBuyer.start(buyer, "eri_at_1759");
    const eriCheckout = await eri.checkout();

    clock = FRIDAY_1800;
    const ben = await Buyer.start(buyer, "ben_at_1800");
    const refused = await ben.tryQuote([LATTE]);
    expect(refused).toEqual({
      kind: "refused",
      error: {
        code: "shop_closed",
        nextOpening: { date: "2026-08-17", minute: 8 * 60 },
      },
    });
    const eriRetry = await eri.checkout();
    expect(eriRetry.checkoutId).toBe(eriCheckout.checkoutId);
    const caiOrder = await cai.pay(caiQuote);
    expect(caiOrder.length).toBeGreaterThan(0);

    const again = await required(
      admin.setShopHours(merchantId, { hours: CAFE_HOURS }),
    );
    expect(again).toEqual({ ...first, outcome: "unchanged" });

    const invalid = await admin.setShopHours(merchantId, {
      hours: {
        ...CAFE_HOURS,
        timeZone: "Mars/Olympus",
      },
    });
    expect(invalid.ok).toBe(false);
    expect((await readHours(admin)).revision).toBe(1);

    const lateFriday: ShopHours = {
      ...CAFE_HOURS,
      specialDays: [...CAFE_HOURS.specialDays, NIGHT_MARKET].sort(
        (left, right) => left.date.localeCompare(right.date),
      ),
    };
    const opened = await required(
      admin.setShopHours(merchantId, { hours: lateFriday }),
    );
    expect(opened).toMatchObject({
      outcome: "set",
      shopHours: { revision: 2 },
    });
    expect((await catalogFor(buyer)).shopHours?.specialDays).toEqual([
      NIGHT_MARKET,
      CAFE_HOURS.specialDays[1],
    ]);
    const benOrder = await ben.buyLines([LATTE]);
    expect(benOrder.length).toBeGreaterThan(0);

    Object.assign(evidence, {
      storedHours: stored,
      refused,
      eriCheckoutReplayed: eriRetry.checkoutId === eriCheckout.checkoutId,
      caiPaidAfterClosing: caiOrder.length > 0,
      sameHoursAgain: again.outcome,
      invalidTimeZone: invalid.ok ? "accepted" : "refused",
      openedLate: opened.shopHours,
      benOrderedAfterOpening: benOrder.length > 0,
    });
  } finally {
    writeEvidence("SHOP_HOURS_ARTIFACT_DIR", "shop-hours", evidence);
    backend.close();
  }
}

async function readHours(admin: CommerceAdminClient) {
  return required(admin.readShopHours(merchantId));
}

class RetryingBuyer {
  readonly #client: CommerceStorefrontClient;
  readonly #token: string;
  readonly #cart: Readonly<{ cartId: string; revision: number }>;
  readonly #name: string;

  private constructor(
    client: CommerceStorefrontClient,
    token: string,
    cart: Readonly<{ cartId: string; revision: number }>,
    name: string,
  ) {
    this.#client = client;
    this.#token = token;
    this.#cart = cart;
    this.#name = name;
  }

  static async start(
    client: CommerceStorefrontClient,
    name: string,
  ): Promise<RetryingBuyer> {
    const session = await required(
      client.createSession(merchantId, STOREFRONT, {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      }),
    );
    const cart = await required(
      client.createCart(merchantId, STOREFRONT, session.token, {
        schemaVersion: "commerce.create-buyer-cart.v1",
        idempotencyKey: `${name}_cart`,
        lines: [LATTE],
      }),
    );
    return new RetryingBuyer(client, session.token, cart, name);
  }

  async checkout() {
    const result = await this.#client.createPickupCheckout(
      merchantId,
      STOREFRONT,
      this.#token,
      {
        schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
        idempotencyKey: `${this.#name}_checkout`,
        cartId: this.#cart.cartId,
        cartRevision: this.#cart.revision,
        buyer: {
          kind: "guest",
          contact: { kind: "email", email: `${this.#name}@example.test` },
        },
      },
    );
    if (!result.ok) throw new Error(JSON.stringify(rejectionOf(result)));
    return result.value;
  }
}
