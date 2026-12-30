// Sell-outs (Plan 106) on the production Worker and Commerce. A pâtisserie
// with costed recipes, and a second location for its online orders, sells its
// six hotcake financiers through the QR order page. Staff tap "Customer
// asked" on the Register's sold-out key; a repeated request counts once, Undo
// takes a wrong tap back, a viewer records nothing and an item on sale is
// refused. The Portal chat agent records an ask for a pie that staff marked
// sold out, and takes a second one back. Staff close the day with the houjicha financiers left on the
// counter as waste; a count that changed since the person looked is refused,
// and a viewer cannot. Every member then reads the sell-outs, the asks, the
// pieces lost and the waste, in yen, and so does the agent. Only the model
// answers from a script. The artifact is `output/plan-106/sell-outs.json`.
import { http } from "msw";
import { expect, it } from "vitest";
import { parseSoldOutItems } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  parseSellOutBoard,
  type SellOutBoard,
  type SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";

import {
  chatDirect,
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
import { required } from "./cafe-order-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  operate,
  waitingOperations,
} from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";
import {
  countedProduct,
  openPatisserie,
  orderFromMenu,
  PATISSERIE_TIME_ZONE as TIME_ZONE,
  variantOf,
} from "./sell-out-support";

const MERCHANT_ID = "merchant_sell_outs";
const HOTCAKE = "Hotcake financier";
const HOUJICHA = "Houjicha financier";
const PIE = "Steak and pepper pie";

type SellOutJourney = Journey & { pieVariantId: string };

/** The ids that the agent makes for its asks. */
const AGENT_ASK = "ask_agent_pie_customer_1";
const WRONG_ASK = "ask_agent_pie_customer_2";

function scripts(journey: SellOutJourney): Readonly<Record<string, Script>> {
  return {
    READSOLDOUT: {
      tool: "sold_out_read",
      args: () => ({}),
      ask: ["commerce.entity_plane.context"],
      reads: ["product"],
    },
    PIEASK: {
      tool: "sell_out_ask_record",
      args: () => ({ variantId: journey.pieVariantId, askId: AGENT_ASK }),
      ask: ["commerce.sold_out.mark"],
    },
    // The agent heard one customer two times, and takes the second ask back.
    PIETWICE: {
      tool: "sell_out_ask_record",
      args: () => ({ variantId: journey.pieVariantId, askId: WRONG_ASK }),
    },
    PIEUNDO: {
      tool: "sell_out_ask_withdraw",
      args: () => ({ variantId: journey.pieVariantId, askId: WRONG_ASK }),
    },
    READSELLOUTS: {
      tool: "sell_out_report_read",
      args: () => ({ days: 7, timeZone: TIME_ZONE }),
      ask: ["kitchen.bake.read"],
    },
  };
}

/** The titles that no guest can buy now, from the page or from the agent. */
function soldOutTitles(answer: unknown): readonly string[] {
  const items = parseSoldOutItems(isRecord(answer) ? answer.items : null);
  if (items === null) throw new Error(JSON.stringify(answer));
  return items
    .filter((item) => item.outOfStock || item.soldOutUntil !== null)
    .map((item) => item.title)
    .sort();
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
  await openPatisserie(organisationId, owner, MERCHANT_ID);
  const snapshot = await required(
    providerClient().readStockSnapshot(MERCHANT_ID),
  );
  const locations = snapshot.commerce.resources.locations.map(
    (location) => location.id,
  );
  expect(locations).toHaveLength(2);
  const hotcake = variantOf(snapshot, HOTCAKE);
  const houjicha = variantOf(snapshot, HOUJICHA);
  journey.pieVariantId = variantOf(snapshot, PIE);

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
  /** One tap on "Customer asked": the operation `sell_out_ask.record`. */
  const ask = (
    person: Member,
    variantId: string,
    askId: string,
    key?: string,
  ) =>
    operate(fixture, person, "sell_out_ask.record", { variantId, askId }, key);
  const counter = async (title: string): Promise<number | null> =>
    countedProduct(await readBoard(organisationId, staff.session), title)
      .counterPieces;

  // 1. Two QR orders take the six hotcake financiers.
  await orderFromMenu(MERCHANT_ID, "first", "hotcake_financier", 2);
  await orderFromMenu(MERCHANT_ID, "second", "hotcake_financier", 4);
  await reconcileFeed();
  expect(await counter(HOTCAKE)).toBe(0);

  // 2. Three customers ask at the counter. A request that the tablet sends
  //    again counts once, and Undo takes a wrong tap back.
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 0 });
  const first = await ask(staff, hotcake, "ask_counter_first", "tap-first");
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body).toMatchObject({ outcome: { recorded: true } });
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 1 });
  const again = await ask(staff, hotcake, "ask_counter_first", "tap-first");
  expect(again.body).toMatchObject({ outcome: { recorded: true } });
  // A new request with the id of that tap finds the ask, and adds none.
  const sameId = await ask(staff, hotcake, "ask_counter_first", "tap-later");
  expect(sameId.body).toMatchObject({ outcome: { recorded: false } });
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 1 });
  await ask(staff, hotcake, "ask_counter_second");
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 2 });
  await ask(staff, hotcake, "ask_counter_wrong_tap");
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 3 });
  const withdraw = () =>
    operate(fixture, staff, "sell_out_ask.withdraw", {
      variantId: hotcake,
      askId: "ask_counter_wrong_tap",
    });
  expect((await withdraw()).body).toMatchObject({
    outcome: { withdrawn: true },
  });
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 2 });
  // A second Undo finds no ask, and the count stays.
  const undoAgain = await withdraw();
  expect(undoAgain).toMatchObject({
    status: 200,
    body: { outcome: { withdrawn: false } },
  });
  expect(await asksToday(hotcake)).toEqual({ ok: true, asksToday: 2 });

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
  const marked = await operate(fixture, staff, "sold_out.mark", {
    variantId: journey.pieVariantId,
    soldOut: true,
    deviceTimeZone: TIME_ZONE,
  });
  expect(marked.status, JSON.stringify(marked.body)).toBe(200);
  await chatThrough(fixture, owner, "GETREADY");
  // The agent and the page both see the pie with its mark and the hotcake
  // with no stock as sold out, and the houjicha financier on sale.
  await chatThrough(fixture, owner, "READSOLDOUT");
  const shown = await send(`${base}/commerce/sold-out`, staff.session, "GET");
  for (const answer of [
    toolValue(lastOutput(journey, "READSOLDOUT")),
    shown.body,
  ])
    expect(soldOutTitles(answer)).toEqual([HOTCAKE, PIE]);
  await chatThrough(fixture, owner, "PIEASK");
  expect(toolValue(lastOutput(journey, "PIEASK"))).toMatchObject({
    kind: "operation_done",
    outcome: {
      askId: AGENT_ASK,
      variantId: journey.pieVariantId,
      recorded: true,
    },
  });
  expect(await asksToday(journey.pieVariantId)).toEqual({
    ok: true,
    asksToday: 1,
  });
  // The agent records a second ask by mistake, and takes it back with the
  // undo that the answer names. Nobody decides these steps: a card waits
  // for no one.
  await chatDirect(fixture, owner, "PIETWICE");
  expect(toolValue(lastOutput(journey, "PIETWICE"))).toMatchObject({
    kind: "operation_done",
    undo: { tool: "sell_out_ask_withdraw" },
  });
  expect(await asksToday(journey.pieVariantId)).toEqual({
    ok: true,
    asksToday: 2,
  });
  await chatDirect(fixture, owner, "PIEUNDO");
  expect(toolValue(lastOutput(journey, "PIEUNDO"))).toMatchObject({
    kind: "operation_done",
    outcome: { askId: WRONG_ASK, withdrawn: true },
  });
  expect(await asksToday(journey.pieVariantId)).toEqual({
    ok: true,
    asksToday: 1,
  });
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  const askReceipts = await activityCounts(fixture, "agent");
  expect(askReceipts).toEqual(
    expect.arrayContaining([
      { operation: "sell_out_ask.record", status: "done", n: 2 },
      { operation: "sell_out_ask.withdraw", status: "done", n: 1 },
    ]),
  );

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
    send(
      `${base}/operations/counter_leftovers.discard`,
      person.session,
      "POST",
      {
        input: { inventoryItemId, pieces },
      },
    );
  const stale = await closeDay(staff, left + 1);
  expect(stale.status).toBe(409);
  expect(stale.body).toMatchObject({ error: "close_day_changed" });
  const viewerClose = await closeDay(viewer, left);
  expect(viewerClose.status).toBe(404);
  expect(viewerClose.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const closed = await closeDay(staff, left);
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  expect(closed.body).toMatchObject({ outcome: { discardedPieces: left } });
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
      secondUndo: undoAgain.body,
      viewerAsk: viewerAsk.body,
      onSale: onSale.body,
      staleClose: stale.body,
      viewerClose: viewerClose.status,
    },
    agentAskReceipts: askReceipts,
    board,
  });
}
