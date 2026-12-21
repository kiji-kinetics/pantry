// Plan 190 phase 2: a gift with a card message and a noshi. A café sells tea
// tins for pickup, and its second shop ships cookies inside Japan. Before the
// owner offers gifts, a gift is refused, also with a design from before gifts
// existed. With a card message only, a noshi is refused. With both, Hana orders a year-end gift (御歳暮) for pickup, with a
// card and the name 田中 on the noshi, and Ken ships a return gift (内祝) with a
// card. A new quote keeps the gift, and it takes another gift or none. The
// engine stores the text as NFC with no space at a line end, and refuses a
// text that is too long, has too many lines or has a control character. The
// shop reads each gift on the order, on the pickup ticket, in the order list
// and in the feed, also after staff change the order or hand it over.
// Set GIFT_ARTIFACT_DIR to keep the run's evidence; the file repeats byte for
// byte for the same commit.
import type {
  CommerceAdminClient,
  CommerceBuyerQuotedCheckoutV1,
} from "@kiji-kinetics/commerce-client";
import {
  GIFT_MESSAGE_MAX_CHARACTERS,
  GIFT_MESSAGE_MAX_LINES,
  NOSHI_NAME_MAX_CHARACTERS,
  type OrderDetails,
} from "@kiji-kinetics/commerce-contracts/records/order-details";
import { expect, it } from "vitest";

import {
  BASE_URL,
  Buyer,
  STOREFRONT,
  catalogLine,
  merchantId,
  offerGift,
  orderAttributes,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { LARGE_SENCHA, OrderDesk, SMALL_SENCHA } from "./order-desk.ts";
import {
  DOMESTIC_SHOP,
  ParcelBuyer,
  TOKYO,
  openDomesticShop,
  quotedParcel,
} from "./parcel-buyer.ts";

const TIN = [catalogLine(SMALL_SENCHA)];
const CARD = "いつもお世話になっております。\nどうぞお召し上がりください。";
const YEAR_END: OrderDetails = {
  gift: { message: CARD, noshi: { omotegaki: "oseibo", name: "田中" } },
};
const WRAPPED: OrderDetails = { gift: { message: null, noshi: null } };
const GIFT_REFUSED = { field: "checkout.gift" };

it(
  "takes a gift with a card and a noshi where the shop offers them, and shows it to the shop",
  { timeout: 60_000 },
  gifts,
);

async function gifts(): Promise<void> {
  const backend = await startBackend();
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };
  try {
    const desk = new OrderDesk(admin, "gift");
    await desk.createTea();
    await openDomesticShop(admin);

    // The shop offers no gift yet: wrapping alone is refused.
    const early = await Buyer.start(buyer, "early");
    early.orderDetails = WRAPPED;
    expect(await early.tryQuote(TIN)).toMatchObject({ error: GIFT_REFUSED });

    // A design that the owner saved before gifts existed has no `gift` field.
    // Its shop still sells, and it offers no gift.
    await offerGift(admin, STOREFRONT, "off");
    backend.database
      .prepare(
        `UPDATE checkout_profile_revision
         SET configuration_json = json_remove(
           configuration_json,
           '$.presentationPolicy.design.gift',
           '$.presentationPolicy.design.discountCode'
         )
         WHERE checkout_profile_id = ?`,
      )
      .run(`checkout_profile_${STOREFRONT}_gift_off`);
    const { profile: older } = await required(
      admin.readActiveCheckoutProfile(merchantId, STOREFRONT),
    );
    expect(older.configuration.presentationPolicy.design).toMatchObject({
      gift: "off",
      discountCode: false,
    });
    const before = await Buyer.start(buyer, "before");
    before.orderDetails = WRAPPED;
    expect(await before.tryQuote(TIN)).toMatchObject({ error: GIFT_REFUSED });
    before.orderDetails = undefined;
    expect(await before.tryQuote(TIN)).toMatchObject({ kind: "quoted" });

    // The owner offers a card message. A noshi is still refused.
    await offerGift(admin, STOREFRONT, "message");
    const mio = await Buyer.start(buyer, "mio");
    mio.orderDetails = YEAR_END;
    expect(await mio.tryQuote(TIN)).toMatchObject({ error: GIFT_REFUSED });
    mio.orderDetails = { gift: { message: CARD, noshi: null } };
    const mioQuote = await mio.quote(TIN);
    expect(mioQuote.quote.orderDetails).toEqual(mio.orderDetails);
    expect(
      await mio.refreshWith(mioQuote, TIN, { orderDetails: YEAR_END }),
    ).toMatchObject(GIFT_REFUSED);

    // The owner offers the noshi too, in both shops.
    await offerGift(admin, STOREFRONT, "message_and_noshi");
    await offerGift(admin, DOMESTIC_SHOP, "message_and_noshi");

    // Hana orders a wrapped tin, then asks for the card and the noshi.
    const hana = await Buyer.start(buyer, "hana");
    hana.orderDetails = WRAPPED;
    const wrapped = await hana.quote(TIN);
    expect(wrapped.quote.orderDetails).toEqual(WRAPPED);
    const asked = await hana.refresh(wrapped, TIN);
    expect(asked.quote.orderDetails).toEqual(WRAPPED);

    // A text that breaks a rule changes nothing.
    const refresh = (
      checkout: CommerceBuyerQuotedCheckoutV1,
      key: string,
      gift: unknown,
    ) => refreshAsTyped(backend.fetch, hana.token, checkout, key, gift);
    const longest = "あ".repeat(GIFT_MESSAGE_MAX_CHARACTERS);
    const lines = Array.from({ length: GIFT_MESSAGE_MAX_LINES }, () => "🎁");
    // Each line but the last is an emoji and a line end: two characters.
    const lastLine = GIFT_MESSAGE_MAX_CHARACTERS - 2 * (lines.length - 1);
    const named = (name: string) => ({
      message: null,
      noshi: { omotegaki: "oseibo", name },
    });
    const refusedTexts = {
      "a bell character": { message: "Ring\u0007", noshi: null },
      "a tab inside a line": { message: "To\tMr Tanaka", noshi: null },
      "one character too many": { message: `${longest}あ`, noshi: null },
      "one line too many": {
        message: [...lines, "🎁"].join("\n"),
        noshi: null,
      },
      "a name that is too long": named(
        "田".repeat(NOSHI_NAME_MAX_CHARACTERS + 1),
      ),
      "a name of two lines": named("田中\n太郎"),
      "words that no noshi has": {
        message: null,
        noshi: { omotegaki: "kekkon", name: null },
      },
    };
    for (const [why, gift] of Object.entries(refusedTexts)) {
      const answer = await refresh(asked, `refused_${why}`, gift);
      expect(answer.status, why).toBe(400);
    }

    // The limits count characters as a person does: 200 kanji fit, and so do
    // eight lines of an emoji that takes two code units.
    const kanji = await refresh(asked, "kanji", {
      message: longest,
      noshi: null,
    });
    expect(kanji.status).toBe(200);
    const fullCard = [...lines.slice(1), "🎁".repeat(lastLine)].join("\n");
    const full = await refresh(
      kanji.body as CommerceBuyerQuotedCheckoutV1,
      "emoji",
      { message: fullCard, noshi: null },
    );
    expect(full.status).toBe(200);
    const packed = full.body as CommerceBuyerQuotedCheckoutV1;
    expect(packed.quote.orderDetails?.gift?.message).toBe(fullCard);

    // The page of another browser sends the text as it was typed: decomposed
    // letters, a Windows line end, spaces at the line ends and around the
    // name. The engine keeps one form of it.
    const typed = {
      message: `  ${CARD.normalize("NFD").replace("\n", " \u3000\r\n")}\n \n`,
      noshi: { omotegaki: "oseibo", name: " 田中\u3000" },
    };
    // The typed text has no composed ど; the stored text has.
    expect(typed.message).not.toContain("ど");
    const kept = await refresh(packed, "year_end", typed);
    expect(kept.status).toBe(200);
    const hanaQuote = kept.body as CommerceBuyerQuotedCheckoutV1;
    expect(hanaQuote.quote.orderDetails).toEqual(YEAR_END);

    // The same request again answers the same quote. Under its key, another
    // gift is another request.
    expect((await refresh(packed, "year_end", typed)).body).toEqual(hanaQuote);
    expect(
      (await refresh(packed, "year_end", { message: null, noshi: null })).body,
    ).toMatchObject({ error: { code: "idempotency_conflict" } });

    // A new quote keeps the gift. Hana pays, and her order page has it.
    const hanaFinal = await hana.refresh(hanaQuote, TIN);
    expect(hanaFinal.quote.orderDetails).toEqual(YEAR_END);
    const hanaOrder = await hana.pay(hanaFinal);
    const hanaPage = await required(
      buyer.readOrder(merchantId, STOREFRONT, hanaFinal.checkoutId, hana.token),
    );
    expect(hanaPage.orderDetails).toEqual(YEAR_END);

    // Aki starts a gift and then keeps the tin for herself.
    const aki = await Buyer.start(buyer, "aki");
    aki.orderDetails = YEAR_END;
    const akiGift = await aki.quote(TIN);
    const akiOwn = await aki.refresh(akiGift, TIN);
    expect(akiOwn.quote.orderDetails).toEqual(YEAR_END);
    const akiPlain = await aki.refreshWith(akiOwn, TIN, { orderDetails: null });
    if (akiPlain === undefined || "code" in akiPlain)
      throw new Error("Aki has no quote");
    expect(akiPlain.quote).not.toHaveProperty("orderDetails");
    const akiOrder = await aki.pay(akiPlain);

    // Rin asks for wrapping only.
    const rin = await Buyer.start(buyer, "rin");
    rin.orderDetails = WRAPPED;
    const rinOrder = await rin.buyLines(TIN);

    // Ken ships a return gift with a card. The noshi has no name.
    const returnGift: OrderDetails = {
      gift: {
        message: "内祝いの品をお贈りします。",
        noshi: { omotegaki: "uchiiwai", name: null },
      },
    };
    const ken = await ParcelBuyer.start(buyer, "ken", DOMESTIC_SHOP);
    const kenCart = await ken.prepare(TOKYO);
    ken.orderDetails = { gift: { message: "Enjoy!", noshi: null } };
    const kenFirst = quotedParcel(await ken.checkout(kenCart));
    expect(kenFirst.quote.orderDetails).toEqual(ken.orderDetails);
    const kenQuote = quotedParcel(
      await ken.refresh(kenFirst, kenCart, undefined, returnGift),
    );
    const kenFinal = quotedParcel(await ken.refresh(kenQuote, kenCart));
    expect(kenFinal.quote.orderDetails).toEqual(returnGift);
    const kenOrder = await ken.pay(kenFinal);
    if (kenOrder.state !== "placed") throw new Error("Ken has no order");
    expect(kenOrder.orderDetails).toEqual(returnGift);

    // The shop reads each gift on its order, and none on Aki's.
    const shopOrder = async (orderId: string) =>
      (await required(admin.readOrderRecord(merchantId, orderId))).order
        .orderDetails;
    expect(await shopOrder(hanaOrder)).toEqual(YEAR_END);
    expect(await shopOrder(kenOrder.orderId)).toEqual(returnGift);
    expect(await shopOrder(akiOrder)).toBeUndefined();

    // The pickup tickets: Hana's says what to wrap, Aki's says nothing.
    const tickets = async () =>
      Object.fromEntries(
        (await required(admin.readPickupQueue(merchantId))).entries.map(
          (entry) => [entry.orderId, entry.orderDetails],
        ),
      );
    expect(await tickets()).toEqual({
      [hanaOrder]: YEAR_END,
      [akiOrder]: undefined,
      [rinOrder]: WRAPPED,
    });

    // The order list has a gift column, the noshi and the card.
    const list = await orderAttributes(backend.fetch, /^gift/u);
    expect(list).toEqual({
      [hanaOrder]: {
        gift: true,
        gift_message: CARD,
        gift_noshi: "oseibo",
        gift_noshi_name: "田中",
      },
      [kenOrder.orderId]: {
        gift: true,
        gift_message: "内祝いの品をお贈りします。",
        gift_noshi: "uchiiwai",
      },
      [akiOrder]: {},
      [rinOrder]: { gift: true },
    });

    // The feed tells Pantry of each new order, with its gift.
    expect(await feedOrders(admin)).toEqual(
      new Map([
        [hanaOrder, YEAR_END],
        [akiOrder, undefined],
        [rinOrder, WRAPPED],
        [kenOrder.orderId, returnGift],
      ]),
    );

    // Hana phones for a second tin. The changed order is still her gift.
    expect(await desk.editOrder(hanaOrder, LARGE_SENCHA)).toMatchObject({
      outcome: "applied",
    });
    const edited = await desk.order(hanaOrder);
    expect(edited.lineItems.length).toBe(2);
    expect(edited.orderDetails).toEqual(YEAR_END);
    expect((await tickets())[hanaOrder]).toEqual(YEAR_END);

    // Rin collects her tin. The closed order still says that it was a gift.
    await desk.markReady(rinOrder);
    expect(await desk.completePickup(rinOrder)).toMatchObject({
      outcome: "applied",
    });
    const collected = await desk.order(rinOrder);
    expect(collected.lifecycle.state).toBe("fulfilled");
    expect(collected.orderDetails).toEqual(WRAPPED);

    Object.assign(evidence, {
      hanaQuote: hanaFinal.quote.orderDetails,
      hanaPage: hanaPage.orderDetails,
      kenOrder: kenOrder.orderDetails,
      shopOrders: {
        hana: await shopOrder(hanaOrder),
        ken: await shopOrder(kenOrder.orderId),
      },
      tickets: Object.values(await tickets()).filter(Boolean),
      list: Object.values(list),
      refusedTexts: Object.keys(refusedTexts),
    });
  } finally {
    writeEvidence("GIFT_ARTIFACT_DIR", "gift", evidence);
    backend.close();
  }
}

/**
 * A refresh of a pickup checkout as a page sends it, with the gift as the
 * buyer typed it. The storefront client would normalize the text first.
 */
async function refreshAsTyped(
  fetcher: typeof fetch,
  token: string,
  checkout: CommerceBuyerQuotedCheckoutV1,
  key: string,
  gift: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await fetcher(
    `${BASE_URL}/v1/public/merchants/${merchantId}/storefronts/${STOREFRONT}/checkouts/${checkout.checkoutId}/refresh`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        schemaVersion: "commerce.refresh-buyer-pickup-checkout.v1",
        idempotencyKey: key,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        lines: TIN,
        orderDetails: { gift },
      }),
    },
  );
  return { status: response.status, body: await response.json() };
}

/** The gift of each order in the event that told of the new order. */
async function feedOrders(
  admin: CommerceAdminClient,
): Promise<ReadonlyMap<string, OrderDetails | undefined>> {
  const orders = new Map<string, OrderDetails | undefined>();
  for (let after: string | undefined; ;) {
    const page = await required(
      admin.readEvents(merchantId, {
        ...(after === undefined ? {} : { after }),
        limit: 200,
      }),
    );
    for (const event of page.events)
      for (const observation of event.delivery.observations)
        if (
          observation.kind === "commerce_order" &&
          observation.resource.revision === 1
        )
          orders.set(
            observation.resource.id,
            observation.resource.orderDetails,
          );
    if (page.nextCursor === null || page.events.length < 200) return orders;
    after = page.nextCursor;
  }
}
