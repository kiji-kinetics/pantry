// Plan 190 phase 3: the code FREEJP gives free shipping inside Japan from
// 1,000 yen. A buyer in Tokyo pays no shipping and no tax on it; the quote
// keeps the carrier's price, which the shop pays. The code holds through a
// new quote, and one buyer uses it one time. It gives nothing to Singapore or
// at a pickup, and an automatic free shipping needs no code.
// Set FREE_SHIPPING_ARTIFACT_DIR to keep the run's evidence; the file repeats
// byte for byte for the same commit.
import type { CreateCommerceDiscountV1 } from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  Buyer,
  NOW,
  catalogLine,
  jpy,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { OrderDesk } from "./order-desk.ts";
import {
  DOMESTIC_SHOP,
  ParcelBuyer,
  openDomesticShop,
  type ParcelAddress,
} from "./parcel-buyer.ts";

const TOKYO: ParcelAddress = {
  countryCode: "JP",
  recipientName: "Ken Sato",
  addressLine1: "1-1 Marunouchi",
  locality: "Chiyoda-ku",
  administrativeArea: "Tokyo",
  postalCode: "100-0005",
};

it(
  "gives free shipping inside Japan with a code or by itself, and nowhere else",
  { timeout: 60_000 },
  freeShipping,
);

async function freeShipping(): Promise<void> {
  const backend = await startBackend({ customers: true });
  const evidence: Evidence = { clock: NOW, merchantId };
  try {
    const { admin, buyer } = backend;
    const staff = new FreeShippingDesk(admin, "free_shipping");
    await staff.createTea();
    await openDomesticShop(admin);
    await staff.offer(
      "discount_free_jp",
      { kind: "code", codes: ["FREEJP"] },
      1_000,
    );

    const ken = await ParcelBuyer.start(buyer, "ken", DOMESTIC_SHOP);
    const full = await quoted(ken, TOKYO);
    const carrierPrice = full.quote.totals.shipping;
    expect(carrierPrice.amountMinor).toBeGreaterThan(0);
    expect(full.quote.shipping.waivedShipping).toBeUndefined();

    const aki = await ParcelBuyer.start(buyer, "aki", DOMESTIC_SHOP);
    aki.discountCodes = ["freejp"];
    const akiCart = await aki.prepare(TOKYO);
    const first = await aki.checkout(akiCart);
    if (first.outcome !== "quoted") throw new Error("Aki has no quote");
    const free = first.checkout;
    const box = full.quote.totals.subtotal;
    expect(free.quote.totals).toEqual({
      subtotal: box,
      tax: jpy(box.amountMinor / 10),
      duty: jpy(0),
      shipping: jpy(0),
      total: jpy((box.amountMinor * 11) / 10),
    });
    expect(free.quote.shipping.waivedShipping).toEqual(carrierPrice);

    // A new quote keeps the code, and the order has no shipping charge.
    const renewed = await aki.refresh(free, akiCart);
    expect(renewed.quote.totals).toEqual(free.quote.totals);
    const placed = await aki.pay(renewed);
    if (placed.state !== "placed") throw new Error("Aki has no order");
    const order = await staff.order(placed.orderId);
    expect(order.totals).toMatchObject({
      shipping: jpy(0),
      total: free.quote.totals.total,
    });

    // The same buyer, Singapore and a pickup get nothing from the code.
    const refusals: Record<string, unknown> = {};
    const akiAgain = await ParcelBuyer.start(buyer, "aki", DOMESTIC_SHOP);
    akiAgain.discountCodes = ["FREEJP"];
    refusals.usedBefore = await akiAgain.quote(undefined, TOKYO);
    const mei = await ParcelBuyer.start(buyer, "mei");
    mei.discountCodes = ["FREEJP"];
    refusals.singapore = await mei.quote();
    const pat = await Buyer.start(buyer, "pat");
    pat.discountCodes = ["FREEJP"];
    await pat.fillCart([catalogLine("variant_tea_small_sencha")]);
    refusals.pickup = await pat.tryCheckout();
    expect(refusals).toMatchObject({
      usedBefore: { error: { field: "discount.code.used" } },
      singapore: { error: { field: "discount.code.conditions" } },
      pickup: { field: "discount.code.conditions" },
    });

    // An automatic offer needs no code. A basket below its minimum pays.
    await staff.offer("discount_free_big", { kind: "automatic" }, 1_000_000);
    const rin = await ParcelBuyer.start(buyer, "rin", DOMESTIC_SHOP);
    expect((await quoted(rin, TOKYO)).quote.totals.shipping).toEqual(
      carrierPrice,
    );
    await staff.offer("discount_free_all", { kind: "automatic" }, null);
    const sho = await ParcelBuyer.start(buyer, "sho", DOMESTIC_SHOP);
    expect((await quoted(sho, TOKYO)).quote.totals.shipping).toEqual(jpy(0));

    const discounts = await required(admin.listDiscounts(merchantId));
    expect(
      discounts.map((discount) => [discount.id, discount.redeemed]),
    ).toEqual([
      ["discount_free_all", 0],
      ["discount_free_big", 0],
      ["discount_free_jp", 1],
    ]);
    Object.assign(evidence, {
      fullTotals: full.quote.totals,
      freeTotals: free.quote.totals,
      waivedShipping: free.quote.shipping.waivedShipping,
      orderTotals: order.totals,
      refusals,
      discounts,
    });
  } finally {
    writeEvidence("FREE_SHIPPING_ARTIFACT_DIR", "free-shipping", evidence);
    backend.close();
  }
}

async function quoted(buyer: ParcelBuyer, address: ParcelAddress) {
  const quote = await buyer.quote(undefined, address);
  if (quote.outcome !== "quoted") throw new Error(JSON.stringify(quote.error));
  return quote.checkout;
}

class FreeShippingDesk extends OrderDesk {
  async offer(
    discountId: string,
    method: CreateCommerceDiscountV1["method"],
    minimumMinor: number | null,
  ): Promise<void> {
    await this.apply(
      this.admin.createDiscount({
        ...this.editBase(`create_${discountId}`),
        discountId,
        title: "Free shipping in Japan",
        method,
        rule: { kind: "free_shipping", countryCodes: ["JP"] },
        conditions: {
          minimumSubtotal: minimumMinor === null ? null : jpy(minimumMinor),
          startsAt: NOW,
          endsAt: null,
          usageLimit: null,
          oncePerCustomer: method.kind === "code",
        },
      }),
    );
  }
}
