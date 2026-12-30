import type {
  CommerceAdminClient,
  CommerceShopDayCloseV1,
  ShopHours,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  NOW,
  jpy,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  DAY,
  HOUR,
  MINUTE,
  WEBHOOK_SECRET,
  admin,
  later,
  notify,
  quoteTins,
  readySession,
  reconcile,
  sales,
  startKomojuCafe,
  startPayment,
  type KomojuCafe,
} from "./komoju-desk.ts";
import {
  DOMESTIC_SHOP,
  ParcelBuyer,
  openDomesticShop,
} from "./parcel-buyer.ts";

const OPEN = { closed: false, opensAtMinute: 0, closesAtMinute: 1440 };
const HOURS: ShopHours = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
  specialDays: [],
};

it(
  "counts an order shipped to Singapore as an export sale with its foreign tax apart",
  { timeout: 60_000 },
  exportDay,
);

it(
  "gives the disputes and the captures with no order that opened or ended in each day",
  { timeout: 60_000 },
  disputeAndCaptureDays,
);

async function exportDay(): Promise<void> {
  let clock = Date.parse(NOW);
  const backend = await startBackend({
    now: () => new Date(clock).toISOString(),
  });
  const evidence: Evidence = { merchantId };
  try {
    const { admin: staff, buyer } = backend;
    await required(staff.setShopHours(merchantId, { hours: HOURS }));
    await openDomesticShop(staff);

    const mei = await ParcelBuyer.start(buyer, "mei");
    const abroad = await mei.quote();
    if (abroad.outcome !== "quoted") throw new Error("Mei has no quote");
    const abroadTotals = abroad.checkout.quote.totals;
    expect(await mei.pay(abroad.checkout)).toMatchObject({ state: "placed" });
    clock += MINUTE;
    const ken = await ParcelBuyer.start(buyer, "ken", DOMESTIC_SHOP);
    const home = await ken.quote(undefined, {
      countryCode: "JP",
      recipientName: "Ken Sato",
      addressLine1: "1-1 Marunouchi",
      locality: "Chiyoda-ku",
      administrativeArea: "Tokyo",
      postalCode: "100-0005",
    });
    if (home.outcome !== "quoted") throw new Error("Ken has no quote");
    const homeTotals = home.checkout.quote.totals;
    expect(await ken.pay(home.checkout)).toMatchObject({ state: "placed" });
    expect(abroadTotals.tax.amountMinor).toBeGreaterThan(0);
    expect(abroadTotals.duty.amountMinor).toBeGreaterThan(0);
    expect(homeTotals.duty.amountMinor).toBe(0);

    clock += MINUTE;
    const day = await required(staff.readShopDay(merchantId));
    const { summary } = day;
    const box = abroadTotals.subtotal.amountMinor;
    const homeBox = homeTotals.subtotal.amountMinor;
    const homeTax = homeTotals.tax.amountMinor;
    expect(homeTax).toBe((homeBox + homeTotals.shipping.amountMinor) / 10);
    expect(summary.orderCount).toBe(2);
    expect(summary.exceptions).toEqual([]);
    expect(summary.sales).toEqual([
      {
        channel: "online",
        ratePercent: 0,
        export: true,
        amount: jpy(box),
        tax: jpy(0),
      },
      {
        channel: "online",
        ratePercent: 10,
        export: false,
        amount: jpy(homeBox + homeTax),
        tax: jpy(homeTax),
      },
    ]);
    expect(summary.charges).toEqual([
      {
        kind: "duty",
        channel: "online",
        export: true,
        amount: abroadTotals.duty,
        tax: jpy(0),
      },
      {
        kind: "foreign_tax",
        channel: "online",
        export: true,
        amount: abroadTotals.tax,
        tax: jpy(0),
      },
      {
        kind: "shipping",
        channel: "online",
        export: false,
        amount: homeTotals.shipping,
        tax: jpy(0),
      },
      {
        kind: "shipping",
        channel: "online",
        export: true,
        amount: abroadTotals.shipping,
        tax: jpy(0),
      },
    ]);
    const sum = (rows: readonly { amount: { amountMinor: number } }[]) =>
      rows.reduce((total, row) => total + row.amount.amountMinor, 0);
    const paid = abroadTotals.total.amountMinor + homeTotals.total.amountMinor;
    expect(sum(summary.sales) + sum(summary.charges)).toBe(paid);
    expect(sum(summary.tenders)).toBe(paid);
    expect(summary.disputes).toEqual([]);
    expect(summary.unplacedCaptures).toEqual([]);
    expect(await required(staff.readShopDay(merchantId))).toEqual(day);

    Object.assign(evidence, {
      abroad: { destination: "SG", totals: abroadTotals },
      home: { destination: "JP", totals: homeTotals },
      summary,
    });
  } finally {
    writeEvidence(
      "SHOP_DAY_PAYMENTS_ARTIFACT_DIR",
      "shop-day-export",
      evidence,
    );
    backend.close();
  }
}

async function disputeAndCaptureDays(): Promise<void> {
  const cafe = await startKomojuCafe(["card"]);
  const { backend } = cafe;
  const staff = backend.admin;
  const evidence: Evidence = { merchantId };
  try {
    await required(staff.setShopHours(merchantId, { hours: HOURS }));

    const aki = await cardOrder(cafe, "aki");
    const bo = await cardOrder(cafe, "bo");
    const chika = await cardOrder(cafe, "chika");
    cafe.advance(10 * MINUTE);
    await chargeback(cafe, "created", "cb_chika", chika.komojuPayment, "open");
    cafe.advance(MINUTE);
    const friday = await closeDay(staff, "close_friday");
    const disputeOf = async (reference: string) => {
      const listed = await required(staff.listPaymentDisputes(merchantId));
      const found = listed.disputes.find(
        (each) => each.providerDisputeReference === reference,
      );
      if (found === undefined) throw new Error(`No dispute ${reference}`);
      return found.disputeId;
    };
    const card = (
      order: Readonly<{ orderId: string; amountMinor: number }>,
      disputeId: string,
      change: "opened" | "won" | "lost",
    ) => ({
      disputeId,
      orderId: order.orderId,
      change,
      provider: "komoju_online",
      method: "card",
      amount: jpy(order.amountMinor),
    });
    const chikaDispute = await disputeOf("cb_chika");
    expect(friday.summary.disputes).toEqual([
      card(chika, chikaDispute, "opened"),
    ]);
    expect(friday.summary.unplacedCaptures).toEqual([]);
    expect(friday.summary.orderCount).toBe(3);

    cafe.advance(
      Date.parse("2026-08-15T01:00:00.000Z") - Date.parse(cafe.now()),
    );
    await chargeback(cafe, "created", "cb_aki", aki.komojuPayment, "open");
    cafe.advance(MINUTE);
    await chargeback(cafe, "created", "cb_bo", bo.komojuPayment, "open");
    cafe.advance(MINUTE);
    await chargeback(cafe, "updated", "cb_chika", chika.komojuPayment, "won");
    cafe.advance(MINUTE);
    const dai = await unplacedCapture(cafe, "dai");
    cafe.advance(MINUTE);
    const emi = await unplacedCapture(cafe, "emi");
    cafe.advance(HOUR);
    await resolveCapture(cafe, dai.paymentAttemptId, "refunded");
    cafe.advance(8 * HOUR);
    const saturday = await closeDay(staff, "close_saturday");
    const akiDispute = await disputeOf("cb_aki");
    const boDispute = await disputeOf("cb_bo");
    const capture = (
      item: Readonly<{ paymentAttemptId: string; amountMinor: number }>,
      change: "opened" | "refunded" | "placed_by_hand",
    ) => ({
      paymentAttemptId: item.paymentAttemptId,
      change,
      provider: "komoju_online",
      amount: jpy(item.amountMinor),
    });
    expect(saturday.summary.disputes).toEqual(
      sortedBy("disputeId", [
        card(aki, akiDispute, "opened"),
        card(bo, boDispute, "opened"),
        card(chika, chikaDispute, "won"),
      ]),
    );
    expect(saturday.summary.unplacedCaptures).toEqual(
      sortedBy("paymentAttemptId", [
        capture(dai, "opened"),
        capture(dai, "refunded"),
        capture(emi, "opened"),
      ]),
    );
    expect(saturday.summary.orderCount).toBe(0);
    expect(saturday.summary.tenders).toEqual([]);

    cafe.advance(
      Date.parse("2026-08-16T01:00:00.000Z") - Date.parse(cafe.now()),
    );
    await chargeback(cafe, "updated", "cb_bo", bo.komojuPayment, "lost");
    cafe.advance(MINUTE);
    await resolveCapture(cafe, emi.paymentAttemptId, "placed_by_hand");
    cafe.advance(MINUTE);
    const sunday = await required(staff.readShopDay(merchantId));
    expect(sunday.summary.businessDate).toBe("2026-08-16");
    expect(sunday.summary.disputes).toEqual([card(bo, boDispute, "lost")]);
    expect(sunday.summary.unplacedCaptures).toEqual([
      capture(emi, "placed_by_hand"),
    ]);
    expect(await required(staff.readShopDay(merchantId))).toEqual(sunday);
    expect(
      await required(staff.readShopDayClose(merchantId, saturday.closeId)),
    ).toEqual(saturday);

    const plan = (column: "opened_at" | "resolved_at") =>
      backend.database
        .prepare(
          `EXPLAIN QUERY PLAN SELECT dispute_id FROM payment_dispute
           WHERE merchant_id = ? AND ${column} >= ? AND ${column} < ?`,
        )
        .all<Readonly<{ detail: string }>>(merchantId, "a", "b")
        .map((row) => row.detail)
        .join("\n");
    expect(plan("opened_at")).toContain(
      "USING INDEX payment_dispute_opened_at",
    );
    expect(plan("resolved_at")).toContain(
      "USING INDEX payment_dispute_resolved_at",
    );

    Object.assign(evidence, {
      friday: friday.summary.disputes,
      saturday: {
        disputes: saturday.summary.disputes,
        unplacedCaptures: saturday.summary.unplacedCaptures,
      },
      sunday: {
        disputes: sunday.summary.disputes,
        unplacedCaptures: sunday.summary.unplacedCaptures,
      },
    });
  } finally {
    writeEvidence(
      "SHOP_DAY_PAYMENTS_ARTIFACT_DIR",
      "shop-day-disputes",
      evidence,
    );
    backend.close();
  }
}

async function cardOrder(
  cafe: KomojuCafe,
  name: string,
): Promise<
  Readonly<{ orderId: string; komojuPayment: string; amountMinor: number }>
> {
  const before = new Set((await sales(cafe)).orders.map((order) => order.id));
  const { buyer, checkout } = await quoteTins(cafe, name, 1);
  const session = await readySession(startPayment(cafe, buyer, checkout, name));
  cafe.advance(MINUTE);
  const komojuPayment = cafe.komoju.cardPayment(
    session.session.providerSessionReference,
    "captured",
  );
  expect(
    await notify(
      cafe,
      cafe.komoju.webhook("payment.captured", komojuPayment, WEBHOOK_SECRET),
    ),
  ).toMatchObject({ body: { state: "placed" } });
  const order = (await sales(cafe)).orders.find((each) => !before.has(each.id));
  if (order === undefined) throw new Error(`${name} has no order`);
  return {
    orderId: order.id,
    komojuPayment,
    amountMinor: order.totals.total.amountMinor,
  };
}

async function chargeback(
  cafe: KomojuCafe,
  event: "created" | "updated",
  reference: string,
  komojuPayment: string,
  status: "open" | "won" | "lost",
): Promise<void> {
  expect(
    await notify(
      cafe,
      cafe.komoju.chargeback(
        `chargeback_request.${event}`,
        reference,
        komojuPayment,
        WEBHOOK_SECRET,
        {
          reason: "fraudulent",
          status,
          ...(status === "open"
            ? { response_due_at: later(cafe, 7 * DAY) }
            : {}),
        },
      ),
    ),
  ).toMatchObject({ status: 200, body: { state: "recorded" } });
}

async function unplacedCapture(
  cafe: KomojuCafe,
  name: string,
): Promise<Readonly<{ paymentAttemptId: string; amountMinor: number }>> {
  const { buyer, checkout } = await quoteTins(cafe, name, 1);
  const session = await readySession(startPayment(cafe, buyer, checkout, name));
  cafe.advance(MINUTE);
  expect((await reconcile(cafe, buyer, checkout, name)).state).toBe("declined");
  const paid = cafe.komoju.cardPayment(
    session.session.providerSessionReference,
    "captured",
  );
  expect(
    await notify(
      cafe,
      cafe.komoju.webhook("payment.captured", paid, WEBHOOK_SECRET),
    ),
  ).toMatchObject({ body: { state: "unplaced" } });
  const open = await required(
    cafe.backend.admin.listUnplacedCaptures(merchantId),
  );
  const item = open.captures.find(
    (each) => each.checkoutId === checkout.checkoutId,
  );
  if (item === undefined) throw new Error(`${name} has no staff item`);
  return {
    paymentAttemptId: item.paymentAttemptId,
    amountMinor: item.amount.amountMinor,
  };
}

async function resolveCapture(
  cafe: KomojuCafe,
  paymentAttemptId: string,
  resolution: "refunded" | "placed_by_hand",
): Promise<void> {
  const resolved = await admin(
    cafe.backend,
    "POST",
    `unplaced-captures/${paymentAttemptId}/resolution`,
    {
      schemaVersion: "commerce.resolve-unplaced-capture.v1",
      expectedRevision: 1,
      resolution,
    },
  );
  expect(resolved.status).toBe(200);
}

async function closeDay(
  staff: CommerceAdminClient,
  key: string,
): Promise<CommerceShopDayCloseV1> {
  const closed = await required(
    staff.closeShopDay({
      merchantId,
      idempotencyKey: key,
      countedCash: jpy(0),
      cashPaidOut: jpy(0),
      nextFloat: jpy(0),
    }),
  );
  if (closed.outcome !== "applied") throw new Error(JSON.stringify(closed));
  return required(
    staff.readShopDayClose(merchantId, closed.receipt.resource.id),
  );
}

function sortedBy<
  Key extends string,
  Row extends Readonly<Record<Key, string>>,
>(key: Key, rows: readonly Row[]): readonly Row[] {
  return [...rows].sort((left, right) =>
    left[key] < right[key] ? -1 : left[key] > right[key] ? 1 : 0,
  );
}
