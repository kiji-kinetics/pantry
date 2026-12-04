// Sell-outs (Plan 106) on the production Worker and Commerce. A pâtisserie
// with costed recipes, and a second location for its online orders, sells its
// six hotcake financiers through the QR order page. Staff tap "Customer
// asked" on the Register's sold-out key; a repeated request counts once, Undo
// takes a wrong tap back, a viewer records nothing and an item on sale is
// refused. The Portal chat agent records an ask for a pie that staff marked
// sold out. Staff close the day with the houjicha financiers left on the
// counter as waste; a count that changed since the person looked is refused,
// and a viewer cannot. Every member then reads the sell-outs, the asks, the
// pieces lost and the waste, in yen, and so does the agent. Only the model
// answers from a script. The artifact is `output/plan-106/sell-outs.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import {
  CommerceEntityPlaneClient,
  configurePatisserieMenu,
} from "@kiji-kinetics/commerce-client";
import {
  parseSellOutBoard,
  type BakeBoard,
  type SellOutBoard,
  type SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import {
  chatThrough,
  lastOutput,
  readBoard,
  reconcileFeed,
  replyToModel,
  toolValue,
  writeArtifact,
  type Journey,
  type Script,
} from "./bake-support";
import {
  placePickupOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { agentReceipts } from "./chat-journey-support";
import { connectCommerceFixture } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_sell_outs";
const TIME_ZONE = "Asia/Tokyo";
const HOTCAKE = "Hotcake financier";
const HOUJICHA = "Houjicha financier";
const PIE = "Steak and pepper pie";

type SellOutJourney = Journey & { pieVariantId: string };

function scripts(journey: SellOutJourney): Readonly<Record<string, Script>> {
  return {
    PIEASK: {
      tool: "sell_out_ask_record",
      args: () => ({ variantId: journey.pieVariantId }),
      ask: ["commerce.sold_out.mark"],
      reads: ["product"],
    },
    READSELLOUTS: {
      tool: "sell_out_report_read",
      args: () => ({ days: 7, timeZone: TIME_ZONE }),
      ask: ["kitchen.bake.read"],
    },
  };
}

it(
  "counts a sell-out from QR orders, the asks after it and the waste at close in yen, and lets the chat agent record an ask and read the page with the person's checks",
  { timeout: 480_000 },
  sellOutJourney,
);

async function sellOutJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, viewer } = fixture;
  const staff = await joinMember(organisationId, "sell-out-staff", "operator");
  const journey: SellOutJourney = {
    outputs: {},
    offered: new Set(),
    inventoryItemId: "",
    proposalId: "",
    pieVariantId: "",
  };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts.bind(null, journey)),
    ),
  );
  await openPatisserie(organisationId, owner);
  const snapshot = await required(
    providerClient().readStockSnapshot(MERCHANT_ID),
  );
  const locations = snapshot.commerce.resources.locations.map(
    (location) => location.id,
  );
  expect(locations).toHaveLength(2);
  const variantOf = (title: string): string => {
    const product = snapshot.commerce.resources.products.find(
      (candidate) => candidate.title === title,
    );
    const variant = snapshot.commerce.resources.variants.find(
      (candidate) => candidate.productId === product?.id,
    );
    if (variant === undefined) throw new Error(`No variant of ${title}`);
    return variant.id;
  };
  const hotcake = variantOf(HOTCAKE);
  const houjicha = variantOf(HOUJICHA);
  journey.pieVariantId = variantOf(PIE);

  const base = controlBase(organisationId);
  const asksUrl = (variantId: string) =>
    `${base}/commerce/sold-out/${encodeURIComponent(variantId)}/asks`;
  const asksToday = async (variantId: string): Promise<unknown> =>
    (
      await send(
        `${asksUrl(variantId)}?timeZone=${encodeURIComponent(TIME_ZONE)}`,
        staff.session,
        "GET",
      )
    ).body;
  const ask = (
    person: Member,
    variantId: string,
    askId: string,
    key?: string,
  ) =>
    send(
      asksUrl(variantId),
      person.session,
      "POST",
      { askId, timeZone: TIME_ZONE },
      key,
    );
  const counter = async (title: string): Promise<number | null> =>
    countedProduct(await readBoard(organisationId, staff.session), title)
      .counterPieces;

  // 1. Two QR orders take the six hotcake financiers.
  await order("first", "hotcake_financier", 2);
  await order("second", "hotcake_financier", 4);
  await reconcileFeed();
  expect(await counter(HOTCAKE)).toBe(0);

  // 2. Three customers ask at the counter. A request that the tablet sends
  //    again counts once, and Undo takes a wrong tap back.
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 0 });
  const first = await ask(staff, hotcake, "ask_counter_first", "tap-first");
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body).toEqual({ ok: true, asksToday: 1 });
  const again = await ask(staff, hotcake, "ask_counter_first", "tap-first");
  expect(again.body).toEqual({ ok: true, asksToday: 1 });
  expect((await ask(staff, hotcake, "ask_counter_second")).body).toEqual({
    ok: true,
    asksToday: 2,
  });
  expect((await ask(staff, hotcake, "ask_counter_wrong_tap")).body).toEqual({
    ok: true,
    asksToday: 3,
  });
  const withdraw = () =>
    send(
      `${asksUrl(hotcake)}/ask_counter_wrong_tap/withdraw`,
      staff.session,
      "POST",
      { timeZone: TIME_ZONE },
    );
  expect((await withdraw()).body).toEqual({ ok: true, asksToday: 2 });
  const undoAgain = await withdraw();
  expect(undoAgain.status).toBe(404);

  // 3. A viewer records nothing, and the shop refuses an ask for an item on
  //    sale.
  const viewerAsk = await ask(viewer, hotcake, "ask_viewer_tap");
  expect(viewerAsk.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const onSale = await ask(staff, houjicha, "ask_houjicha_on_sale");
  expect(onSale.status, JSON.stringify(onSale.body)).toBe(409);
  expect(onSale.body).toMatchObject({ error: "sell_out_ask_on_sale" });
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 2 });

  // 4. Staff mark the pie sold out. The agent records one ask for it after
  //    the owner allows the commerce context and the mark's capability.
  const marked = await send(
    `${base}/commerce/sold-out/${encodeURIComponent(journey.pieVariantId)}`,
    staff.session,
    "POST",
    { soldOut: true, timeZone: TIME_ZONE },
  );
  expect(marked.status, JSON.stringify(marked.body)).toBe(200);
  await chatThrough(fixture, owner, "GETREADY");
  await chatThrough(fixture, owner, "PIEASK");
  expect(lastOutput(journey, "PIEASK")).toContain("receiptId");
  expect(await asksToday(journey.pieVariantId)).toEqual({
    ok: true,
    asksToday: 1,
  });
  const askReceipts = await agentReceipts(
    fixture,
    `/v1/control/organisations/${organisationId}/commerce/sold-out/${journey.pieVariantId}/asks`,
  );
  expect(askReceipts).toEqual([{ operation: "sell_out.ask", n: 1 }]);

  // 5. Staff close the day with the houjicha financiers on the counter. A
  //    discard from a page that shows one more is refused, and a viewer
  //    cannot close the day.
  const left = (await counter(HOUJICHA)) ?? 0;
  expect(left).toBeGreaterThan(0);
  const { inventoryItemId } = countedProduct(
    await readBoard(organisationId, staff.session),
    HOUJICHA,
  );
  const closeDay = (person: Member, pieces: number) =>
    send(`${base}/bakes/close-day`, person.session, "POST", {
      inventoryItemId,
      pieces,
    });
  const stale = await closeDay(staff, left + 1);
  expect(stale.status).toBe(409);
  expect(stale.body).toMatchObject({ error: "close_day_changed" });
  const viewerClose = await closeDay(viewer, left);
  expect(viewerClose.status).toBe(403);
  const closed = await closeDay(staff, left);
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  expect(closed.body).toMatchObject({ discarded: left });
  await reconcileFeed();
  expect(await counter(HOUJICHA)).toBe(0);

  // 6. Every member reads the sell-outs of the last 7 days, in yen.
  const readSellOuts = async (person: Member): Promise<SellOutBoard> => {
    const read = await send(
      `${base}/bakes/sell-outs?days=7&timeZone=${encodeURIComponent(TIME_ZONE)}`,
      person.session,
      "GET",
    );
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    try {
      return parseSellOutBoard(read.body);
    } catch {
      throw new Error(`The board is not valid: ${JSON.stringify(read.body)}`);
    }
  };
  const board = await readSellOuts(owner);
  const row = (variantId: string): SellOutBoardProduct => {
    const product = board.products.find(
      (candidate) => candidate.variantId === variantId,
    );
    if (product === undefined) throw new Error(`No row for ${variantId}`);
    return product;
  };
  expect(board.currency).toBe("JPY");
  const hotcakeRow = row(hotcake);
  expect(hotcakeRow).toMatchObject({ soldPieces: 6, asks: 2, wastePieces: 0 });
  expect(hotcakeRow.sellOuts).toEqual([
    expect.objectContaining({ source: "stock", backAt: null }),
  ]);
  // At least the asks, at most the pieces it sold before the sell-out.
  expect(hotcakeRow.lostPieces).toBeGreaterThanOrEqual(2);
  expect(hotcakeRow.lostPieces).toBeLessThanOrEqual(6);
  const hotcakeMoney = hotcakeRow.money;
  if (hotcakeMoney === null) throw new Error("The hotcake has no price");
  expect(hotcakeMoney.costSource).toBe("recipe");
  expect(hotcakeMoney.costMinor).toBeGreaterThan(0);
  expect(hotcakeMoney.lostProfitMinor).toBe(
    hotcakeRow.lostPieces * (hotcakeMoney.priceMinor - hotcakeMoney.costMinor),
  );
  const houjichaRow = row(houjicha);
  expect(houjichaRow).toMatchObject({ wastePieces: left, sellOuts: [] });
  expect(houjichaRow.money?.wasteMinor).toBe(
    left * (houjichaRow.money?.costMinor ?? 0),
  );
  const pieRow = row(journey.pieVariantId);
  expect(pieRow).toMatchObject({ soldPieces: 0, asks: 1 });
  expect(pieRow.sellOuts).toEqual([
    expect.objectContaining({ source: "mark", backAt: null }),
  ]);
  expect(board.totals).toMatchObject({
    sellOuts: 2,
    asks: 3,
    wastePieces: left,
    wasteMinor: houjichaRow.money?.wasteMinor,
  });
  expect(await readSellOuts(viewer)).toEqual(board);

  // 7. The agent reads the page that the person sees.
  await chatThrough(fixture, owner, "READSELLOUTS");
  expect(toolValue(lastOutput(journey, "READSELLOUTS"))).toMatchObject({
    currency: "JPY",
    totals: board.totals,
    products: expect.arrayContaining([
      expect.objectContaining({
        variantId: hotcake,
        asks: 2,
        lostPieces: hotcakeRow.lostPieces,
      }),
    ]),
  });

  await writeArtifact("plan-106/sell-outs.json", {
    locations,
    refusals: {
      repeatedRequest: again.body,
      secondUndo: undoAgain.status,
      viewerAsk: viewerAsk.body,
      onSale: onSale.body,
      staleClose: stale.body,
      viewerClose: viewerClose.status,
    },
    agentAskReceipts: askReceipts,
    board,
  });
}

/**
 * The pâtisserie of the Costs journeys: 24 items with recipes and supply
 * prices, served all day. Its online orders ship from a second location.
 */
async function openPatisserie(
  organisationId: string,
  owner: Member,
): Promise<void> {
  await connectCommerceFixture(organisationId, owner.userId, MERCHANT_ID);
  const admin = providerClient();
  await required(
    admin.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    }),
  );
  // The journey gives the same result at any hour.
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
  await configurePatisserieMenu(admin, MERCHANT_ID, new Date(), 14, {
    entityPlane: {
      client: new CommerceEntityPlaneClient({
        baseUrl: "http://commerce.test",
        serviceToken: "commerce-e2e-token",
        fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
      }),
      organisationId,
      principalId: owner.userId,
    },
  });
  const opened = new Date().toISOString();
  const online = await required(
    admin.createLocation({
      merchantId: MERCHANT_ID,
      expectedMerchantRevision: (
        await required(admin.readStockSnapshot(MERCHANT_ID))
      ).commerce.merchantRevision,
      idempotencyKey: "sell_outs_online_location",
      location: {
        id: "location_online_orders",
        revision: 1,
        name: "Online orders",
        kind: "fulfillment_center",
        lifecycle: { state: "active", activeAt: opened },
        occurredAt: opened,
      },
    }),
  );
  expect(online.outcome).not.toBe("rejected");
  await reconcileFeed();
}

/** One paid QR pickup order for one item of the pâtisserie menu. */
async function order(key: string, slug: string, quantity: number) {
  await placePickupOrder(
    MERCHANT_ID,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: "menu_cafe_main",
        menuEntryId: `menu_entry_patisserie_${slug}`,
        modifierOptionIds: [],
        quantity,
      },
    ],
    { key, email: "sell-outs@example.test" },
  );
}

function countedProduct(
  board: BakeBoard,
  name: string,
): BakeBoard["products"][number] {
  const product = board.products.find((candidate) => candidate.name === name);
  if (product === undefined)
    throw new Error(
      `No counted ${name}: ${board.products.map((item) => item.name).join(", ")}`,
    );
  return product;
}
