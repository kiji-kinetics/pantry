import type { CommerceDeliverySchedulePolicyV1 } from "@kiji-kinetics/commerce-client";
import type { ShopHours } from "@kiji-kinetics/contract-schema/shop-hours";
import { expect, it } from "vitest";

import {
  merchantId,
  orderAttributes,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  DOMESTIC_SHOP,
  PARCEL_SHOP,
  ParcelBuyer,
  TOKYO,
  buyLabel,
  openDomesticShop,
  quotedParcel,
  type ParcelQuote,
} from "./parcel-buyer.ts";
import { OrderDesk } from "./order-desk.ts";

const THURSDAY_1155 = "2026-08-13T02:55:00.000Z";
const THURSDAY_1205 = "2026-08-13T03:05:00.000Z";
const OPEN = { closed: false, opensAtMinute: 540, closesAtMinute: 1_140 };
const HOURS: ShopHours = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, { ...OPEN, closed: true }],
  specialDays: [
    { ...OPEN, date: "2026-08-15", closed: true, reason: "Obon holiday" },
  ],
};
const ONE_PARCEL_A_DAY: CommerceDeliverySchedulePolicyV1 = {
  state: "on",
  preparationDays: 1,
  cutoff: "12:00",
  shipWeekdays: null,
  daysAhead: 10,
  shipDayCapacity: 1,
  timeSlots: true,
};

it(
  "ships each parcel for the date that the buyer chose, on a day that the shop works and has room",
  { timeout: 60_000 },
  deliveryDates,
);

async function deliveryDates(): Promise<void> {
  let clock = THURSDAY_1155;
  const labels: NonNullable<
    NonNullable<Parameters<typeof startBackend>[0]>["labels"]
  > = [];
  const backend = await startBackend({ now: () => clock, labels });
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };
  const setSchedule = async (
    shop: string,
    expectedRevision: number,
    policy: CommerceDeliverySchedulePolicyV1,
  ) =>
    required(
      admin.setStorefrontDeliverySchedule(merchantId, shop, {
        expectedRevision,
        policy,
      }),
    );
  const refusal = (quote: ParcelQuote) =>
    quote.outcome === "rejected" ? quote.error : "quoted";

  try {
    const desk = new OrderDesk(admin, "delivery_date");
    await desk.createTea();
    await openDomesticShop(admin);
    await required(admin.setShopHours(merchantId, { hours: HOURS }));

    const ken = await ParcelBuyer.start(buyer, "ken", DOMESTIC_SHOP);
    const kenCart = await ken.prepare(TOKYO);
    expect((await ken.deliveryDates(kenCart)).state).toBe("off");
    const plain = quotedParcel(await ken.checkout(kenCart));
    expect(plain.quote.shipping.deliveryPlan).toBeUndefined();
    const wish = { date: "2026-08-20", slot: "14_16" } as const;
    expect(refusal(await ken.refresh(plain, kenCart, wish))).toMatchObject({
      field: "checkout.deliveryDate",
    });

    expect(await setSchedule(DOMESTIC_SHOP, 0, ONE_PARCEL_A_DAY)).toMatchObject(
      { outcome: "set", deliverySchedule: { revision: 1 } },
    );
    expect(
      await setSchedule(DOMESTIC_SHOP, 0, {
        ...ONE_PARCEL_A_DAY,
        preparationDays: 3,
      }),
    ).toMatchObject({ outcome: "stale", actualRevision: 1 });

    const offered = await ken.deliveryDates(kenCart);
    expect(offered).toEqual({
      schemaVersion: "commerce.delivery-dates.v1",
      state: "open",
      soonest: { shipOn: "2026-08-14", deliveredBy: "2026-08-16" },
      slots: ["morning", "14_16", "16_18", "18_20", "19_21"],
      days: [16, 17, 18, 19, 20, 21, 22, 23].map((day) => ({
        date: `2026-08-${day}`,
        state: "open",
      })),
    });
    for (const [delivery, field] of [
      [{ date: "2026-08-15", slot: null }, "checkout.deliveryDate"],
      [{ date: "2026-08-24", slot: null }, "checkout.deliveryDate"],
      [{ date: "2026-08-20", slot: "12_14" }, "checkout.deliverySlot"],
    ] as const) {
      const change = await ken.refresh(plain, kenCart, delivery);
      expect(refusal(change)).toMatchObject({ field });
    }

    const kenQuote = quotedParcel(await ken.refresh(plain, kenCart, wish));
    const kenDelivery = {
      deliveryPlan: { shipOn: "2026-08-18", date: "2026-08-20", slot: "14_16" },
      estimatedDelivery: {
        kind: "window",
        earliest: "2026-08-19T15:00:00.000Z",
        latest: "2026-08-20T14:59:59.000Z",
      },
    };
    expect(kenQuote.quote.shipping).toMatchObject(kenDelivery);
    const kenOrder = await ken.pay(kenQuote);
    if (kenOrder.state !== "placed" || kenOrder.shipping === undefined)
      throw new Error("Ken has no order");
    expect(kenOrder.shipping).toMatchObject(kenDelivery);

    const aki = await ParcelBuyer.start(buyer, "aki", DOMESTIC_SHOP);
    const akiCart = await aki.prepare(TOKYO);
    const afterKen = await aki.deliveryDates(akiCart);
    expect(afterKen.days.filter((day) => day.state === "full")).toEqual([
      { date: "2026-08-20", state: "full" },
    ]);
    aki.delivery = { date: "2026-08-20", slot: null };
    expect(refusal(await aki.checkout(akiCart))).toMatchObject({
      field: "checkout.deliveryFull",
    });
    aki.delivery = { date: "2026-08-17", slot: "morning" };
    const akiQuote = quotedParcel(await aki.checkout(akiCart));
    expect(akiQuote.quote.shipping.deliveryPlan?.shipOn).toBe("2026-08-14");

    clock = THURSDAY_1205;
    expect(refusal(await aki.refresh(akiQuote, akiCart))).toMatchObject({
      field: "checkout.deliveryDate",
    });
    const akiSoon = quotedParcel(await aki.refresh(akiQuote, akiCart, null));
    expect(akiSoon.quote.shipping).toMatchObject({
      deliveryPlan: { shipOn: "2026-08-17", date: null, slot: null },
      estimatedDelivery: {
        kind: "window",
        earliest: "2026-08-18T03:05:00.000Z",
        latest: "2026-08-19T03:05:00.000Z",
      },
    });
    const akiOrder = await aki.pay(akiSoon);
    if (akiOrder.state !== "placed") throw new Error("Aki has no order");

    const rin = await ParcelBuyer.start(buyer, "rin", DOMESTIC_SHOP);
    const rinDates = await rin.deliveryDates(await rin.prepare(TOKYO));
    expect(rinDates.soonest).toEqual({
      shipOn: "2026-08-19",
      deliveredBy: "2026-08-21",
    });

    if (kenOrder.shipmentId === undefined) throw new Error("No shipment");
    await buyLabel(admin, kenOrder.shipmentId);
    expect(labels.map((label) => label.requestedDelivery)).toEqual([
      { date: "2026-08-20", slot: "14_16" },
    ]);

    const list = await orderAttributes(backend.fetch, /^(ship_on|delivery_)/u);
    expect(list).toEqual({
      [kenOrder.orderId]: {
        ship_on: "2026-08-18",
        delivery_date: "2026-08-20",
        delivery_slot: "14-16",
      },
      [akiOrder.orderId]: { ship_on: "2026-08-17" },
    });

    await setSchedule(PARCEL_SHOP, 0, {
      ...ONE_PARCEL_A_DAY,
      shipWeekdays: [2],
    });
    const mei = await ParcelBuyer.start(buyer, "mei");
    const meiCart = await mei.prepare();
    const abroad = await mei.deliveryDates(meiCart);
    expect(abroad).toMatchObject({
      state: "no_dates",
      soonest: { shipOn: "2026-08-19" },
      slots: [],
      days: [],
    });
    mei.delivery = { date: "2026-08-28", slot: null };
    expect(refusal(await mei.checkout(meiCart))).toMatchObject({
      field: "checkout.deliveryDate",
    });
    Object.assign(evidence, {
      offered,
      kenDelivery: kenOrder.shipping,
      afterKen,
      akiDelivery: akiOrder.shipping,
      rinDates,
      labels: labels.map((label) => label.requestedDelivery),
      list: Object.values(list),
      abroad,
    });
  } finally {
    writeEvidence("DELIVERY_DATE_ARTIFACT_DIR", "delivery-date", evidence);
    backend.close();
  }
}
