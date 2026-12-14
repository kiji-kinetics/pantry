// Plan 110 phase 3, slice 3: the month-end stock. A café whose books begin
// with the business year last month has the demo stock of August, priced
// three ways: flour has invoiced lots, sugar, butter and ginger have only
// a standing pack price, the ginger cookie takes the cost of its recipe from
// those prices, and salt has no cost. The stock moves on both sides of the
// month end. Before it: a delivery note of the 10th through the receipt
// route, which takes the time of the paper, and a discard of cookies on the
// 20th, which the fixture writes (the discard route stamps the time of its
// commit, so no product route makes a past discard). After it, through the
// product routes today: a delivery, a discard and a sale that staff hand
// over at the order queue. The admin posts the
// stock of the last month: the quantities are the stock of the month end
// (today's movements go back out), the flour takes its newest invoiced lot
// before the month end and not today's, the entries balance, the opening
// stock of the setup goes to 期首棚卸高 one time, a second post writes
// nothing, the month of today is refused, and the pack of the month has
// `stock-value.csv` with the same rows. The chat agent reads the same list.
//
// A second café keeps books that start in the middle of a business year,
// two months ago. The admin posts the stock of last month first, by
// mistake: the earlier month is refused, because the later month took out
// its balance. The admin reverses both entries of last month; the first
// month of the books then posts, and its opening stock goes to 期首棚卸高.
// Last month posts again: each step replaces its reversed entry, and the
// stock that it takes out is the closing stock of the first month.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  CommerceAdminClient,
  commercePickupCode,
} from "@kiji-kinetics/commerce-client";
import { parseOrderQueueEntries } from "@kiji-kinetics/control-api";
import {
  ledgerLocalDate,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksMonthStockView } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  parseInventoryReceiptContext,
  scaledQuantityAmount,
  type InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import { openCounterShop, reconcileFeed, writeArtifact } from "./bake-support";
import { books, documentFile, month, row, toolValue } from "./books-support";
import {
  csvRows,
  packOf,
  previousMonth,
  readZip,
  text,
} from "./books-pack-support";
import { placePickupOrder, required } from "./cafe-order-support";
import { fetchCosts, readPortalCosts, standingPrice } from "./costs-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const FLOUR = "inventory_flour";
const BUTTER = "inventory_butter";
const SUGAR = "inventory_sugar";
const GINGER = "inventory_ginger";
const SALT = "inventory_salt";
const COOKIE = "inventory_ginger_cookie";

it(
  "posts the stock of an ended month at the last purchase cost, from the movements replayed back to its end, one time",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const operator = await joinMember(
      organisationId,
      "stock-operator",
      "operator",
    );
    const shop = await openCounterShop(organisationId, owner.userId);
    const admin = new CommerceAdminClient({
      baseUrl: "http://commerce.test",
      serviceToken: "commerce-e2e-token",
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });
    const demo = await required(admin.readStockSnapshot(shop.merchantId));
    const demoStock = (itemId: string) => {
      const position = demo.commerce.resources.inventoryPositions.find(
        (each) => each.inventoryItemId === itemId,
      );
      if (position?.balance.kind !== "accounted")
        throw new Error(`No counted stock of ${itemId}`);
      return scaledQuantityAmount(position.balance.onHand);
    };

    // The last month on the clock of the books has ended; it is the first
    // month of the business year and of the books.
    const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
    const thisMonth = today.slice(0, 7);
    const ended = previousMonth(thisMonth);
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: Number(ended.slice(5)),
      firstMonth: ended,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
        { accountCode: "raw_materials", side: "debit", amount: 50_000 },
        { accountCode: "finished_goods", side: "debit", amount: 8_000 },
        { accountCode: "capital_stock", side: "credit", amount: 1_058_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    // 1. The prices: standing pack prices for the cookie's inputs, which
    //    give its recipe cost; salt has none.
    for (const [itemId, packQuantity, packPriceMinor] of [
      [FLOUR, 1_000, 300],
      [BUTTER, 450, 900],
      [SUGAR, 1_000, 250],
      [GINGER, 100, 120],
    ] as const)
      await standingPrice(fixture, owner, itemId, packQuantity, packPriceMinor);

    // 2. The stock of the ended month: a delivery of flour on the 10th
    //    through the receipt route, with the time of its paper, and a
    //    discard of three cookies on the 20th, which the fixture writes as a
    //    past stock change.
    const tenth = `${ended}-10T03:00:00.000Z`;
    const twentieth = `${ended}-20T03:00:00.000Z`;
    const kitchen = inventory(organisationId, owner, shop.merchantId);
    await kitchen.receive(FLOUR, "flour-tenth", 2_000, tenth);
    const pastDiscard = await env.COMMERCE.fetch(
      `http://commerce.test/v1/admin/merchants/${shop.merchantId}/test-fixture`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer commerce-e2e-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "past_stock_movements",
          movements: [
            {
              inventoryItemId: COOKIE,
              kind: "waste",
              pieces: 3,
              at: twentieth,
            },
          ],
        }),
      },
    );
    expect(pastDiscard.status, await pastDiscard.clone().text()).toBe(200);

    // 3. Today: a delivery of flour, a discard of flour and a sale of two
    //    cookies that staff hand over at the queue.
    const now = new Date().toISOString();
    await kitchen.receive(FLOUR, "flour-today", 1_000, now);
    await kitchen.discard(FLOUR, "lot_flour-today", 50);
    await sellCookies(organisationId, owner, shop.merchantId, 2);
    await reconcileFeed();

    // 4. The invoices of three flour lots: August at 0.28 yen a gram, the
    //    10th at 0.32 and today at 0.40. The last purchase before the month
    //    end is the 10th.
    for (const [lotId, quantity, total] of [
      [`lot_${FLOUR}`, 1_000, 280],
      ["lot_flour-tenth", 2_000, 640],
      ["lot_flour-today", 1_000, 400],
    ] as const)
      await lotInvoice(fixture, owner, lotId, quantity, total);

    // 5. Only an admin posts the stock, and only of a month that has ended.
    const byOperator = await books(
      fixture,
      operator,
      "POST",
      `/months/${ended}/stock`,
      {},
    );
    expect(byOperator.status).not.toBe(200);
    const notEnded = await books(
      fixture,
      owner,
      "POST",
      `/months/${thisMonth}/stock`,
      {},
    );
    expect(notEnded).toMatchObject({
      status: 409,
      body: { error: "stock_month_not_ended" },
    });

    // 6. The admin posts the stock of the ended month.
    const first = await books(
      fixture,
      owner,
      "POST",
      `/months/${ended}/stock`,
      {},
    );
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const posted = stockView(first.body);

    // The quantities at the month end: today's movements went back out, and
    // the movements of the month stay in.
    const flourAtEnd = demoStock(FLOUR) + 2_000;
    const cookiesAtEnd = demoStock(COOKIE);
    const cookieCost = (900 * 0.3 + 480 * 2 + 360 * 0.25 + 90 * 1.2) / 24;
    const expected = {
      [FLOUR]: { quantity: flourAtEnd, unitCost: 0.32, basis: "lot" },
      [BUTTER]: { quantity: demoStock(BUTTER), unitCost: 2, basis: "standing" },
      [SUGAR]: {
        quantity: demoStock(SUGAR),
        unitCost: 0.25,
        basis: "standing",
      },
      [GINGER]: {
        quantity: demoStock(GINGER),
        unitCost: 1.2,
        basis: "standing",
      },
      [COOKIE]: {
        quantity: cookiesAtEnd,
        unitCost: cookieCost,
        basis: "recipe",
      },
      [SALT]: { quantity: demoStock(SALT), unitCost: null, basis: null },
    } as const;
    const names = new Map(
      demo.commerce.resources.inventoryItems.map((item) => [
        item.id,
        item.name,
      ]),
    );
    const listFile = await documentText(fixture, owner, posted.documentId);
    const list = csvRows(listFile);
    expect(list[0]).toEqual([
      "区分",
      "品目",
      "数量",
      "単位",
      "単価",
      "金額",
      "単価の根拠",
      "最終棚卸日",
    ]);
    const listRow = (itemId: string) => {
      const found = list.find((each) => each[1] === names.get(itemId));
      if (found === undefined) throw new Error(`No row of ${itemId}`);
      return found;
    };
    const basisWords = {
      lot: "仕入ロットの請求額",
      standing: "標準の仕入単価",
      recipe: "レシピ原価",
    } as const;
    for (const [itemId, want] of Object.entries(expected)) {
      const cells = listRow(itemId);
      expect(Number(cells[2]), itemId).toBe(want.quantity);
      if (want.unitCost === null) {
        expect(cells.slice(4, 7), itemId).toEqual(["", "0", ""]);
      } else {
        expect(Number(cells[4]), itemId).toBeCloseTo(want.unitCost, 4);
        expect(Number(cells[5]), itemId).toBe(
          Math.round(want.quantity * Number(cells[4])),
        );
        expect(cells[6], itemId).toBe(basisWords[want.basis]);
      }
    }
    expect(listRow(COOKIE)[0]).toBe("製品");
    expect(listRow(FLOUR)[0]).toBe("原材料");
    const value = (kind: string) =>
      list
        .slice(1, -1)
        .filter((cells) => cells[0] === kind)
        .reduce((sum, cells) => sum + Number(cells[5]), 0);
    const ingredients = value("原材料");
    const finished = value("製品");
    expect(ingredients).toBeGreaterThan(0);
    expect(finished).toBe(
      Math.round(cookiesAtEnd * Number(listRow(COOKIE)[4])),
    );
    expect(list.at(-1)?.slice(0, 1)).toEqual(["合計"]);
    expect(Number(list.at(-1)?.[5])).toBe(ingredients + finished);
    expect(posted.closingValue).toBe(ingredients + finished);

    // The entries: the opening stock of the setup to 期首棚卸高, and the
    // closing stock from 期末棚卸高. Each balances and keeps the list.
    const bySource = (step: string) => {
      const entry = posted.entries.find(
        (each) => each.source.id === `${ended}/${step}`,
      );
      if (entry === undefined) throw new Error(`No ${step} entry`);
      return entry;
    };
    const opening = bySource("opening");
    const closing = bySource("closing");
    expect(posted.entries).toHaveLength(2);
    for (const entry of [opening, closing]) {
      expect(entry.source.kind).toBe("pantry.stock");
      expect(entry.documentIds).toEqual([posted.documentId]);
      expect(total(entry, "debit")).toBe(total(entry, "credit"));
    }
    expect(opening.bookDate).toBe(`${ended}-01`);
    expect(lines(opening)).toEqual([
      ["opening_inventory", "debit", 58_000],
      ["raw_materials", "credit", 50_000],
      ["finished_goods", "credit", 8_000],
    ]);
    expect(lines(closing)).toEqual([
      ["raw_materials", "debit", ingredients],
      ["finished_goods", "debit", finished],
      ["closing_inventory", "credit", ingredients + finished],
    ]);
    const monthView = await month(fixture, owner, ended);
    expect(row(monthView, "raw_materials")?.closing).toBe(ingredients);
    expect(row(monthView, "finished_goods")?.closing).toBe(finished);
    expect(row(monthView, "opening_inventory")?.closing).toBe(58_000);
    expect(row(monthView, "closing_inventory")?.closing).toBe(
      ingredients + finished,
    );

    // 7. A second post writes nothing: the same entries and the same list,
    //    also after the stock moved again; the opening posts one time.
    await kitchen.discard(FLOUR, "lot_flour-today", 10);
    const second = await books(
      fixture,
      owner,
      "POST",
      `/months/${ended}/stock`,
      {},
    );
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(stockView(second.body)).toEqual(posted);
    const stockEntries = (await month(fixture, owner, ended)).entries.filter(
      (entry) => entry.source.kind === "pantry.stock",
    );
    expect(stockEntries.map((entry) => entry.source.id).sort()).toEqual([
      `${ended}/closing`,
      `${ended}/opening`,
    ]);

    // 8. The pack of the month has the kept list as `stock-value.csv`.
    const download = await packOf(organisationId, owner.session, ended);
    expect(download.status, await download.clone().text()).toBe(200);
    const files = readZip(new Uint8Array(await download.arrayBuffer()));
    expect([...files.keys()].slice(0, 5)).toEqual([
      "journal.csv",
      "trial-balance.csv",
      "documents.csv",
      "waste.csv",
      "stock-value.csv",
    ]);
    const packed = text(files, "stock-value.csv");
    expect(packed).toBe(listFile);
    const waste = csvRows(text(files, "waste.csv"));
    expect(waste.map((cells) => cells[1]).slice(1)).toEqual([
      names.get(COOKIE),
    ]);

    // 9. The chat agent reads the same list.
    const chat = installScriptedModel({
      STOCKREAD: {
        tool: "ledger_read",
        args: {
          view: "stock",
          month: ended,
          accountCode: null,
          sourceKind: null,
          sourceId: null,
          from: null,
          to: null,
          minAmount: null,
          maxAmount: null,
          counterparty: null,
        },
        ask: ["books.ledger.read"],
      },
    });
    await scriptedChat(fixture, owner, "STOCKREAD");
    const agentStock = toolValue(lastScriptedOutput(chat, "STOCKREAD"));
    expect(agentStock).toMatchObject({
      month: ended,
      closingValue: ingredients + finished,
      stockList: packed.replace(/^﻿/u, ""),
    });

    await writeArtifact("plan-110/month-stock.json", {
      month: ended,
      monthEnd: `${thisMonth}-01T00:00:00+09:00`,
      movements: {
        beforeMonthEnd: [
          `receipt ${FLOUR} 2000 g at ${tenth} (receipt route)`,
          `waste ${COOKIE} 3 at ${twentieth} (fixture past_stock_movements)`,
        ],
        afterMonthEnd: [
          `receipt ${FLOUR} 1000 g at ${now}`,
          `waste ${FLOUR} 50 g at ${now}`,
          `sale ${COOKIE} 2 (order queue hand-over)`,
          `waste ${FLOUR} 10 g after the post`,
        ],
      },
      expected,
      stockList: list,
      entries: posted.entries.map((entry) => ({
        source: entry.source,
        bookDate: entry.bookDate,
        lines: lines(entry),
      })),
      closingValue: posted.closingValue,
      secondPostSame: true,
      refusals: {
        operator: byOperator.status,
        monthNotEnded: notEnded.body,
      },
      packFiles: [...files.keys()],
      agentStock,
    });
  },
);

it(
  "opens the stock in the first month of books that start in the middle of a year, and a reversed later month blocks nothing",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    await openCounterShop(organisationId, owner.userId);
    const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
    const thisMonth = today.slice(0, 7);
    const ended = previousMonth(thisMonth);
    const first = previousMonth(ended);
    // The business year starts this month, so the first month of the books
    // is in the middle of the year before.
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: Number(thisMonth.slice(5)),
      firstMonth: first,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
        { accountCode: "raw_materials", side: "debit", amount: 40_000 },
        { accountCode: "finished_goods", side: "debit", amount: 6_000 },
        { accountCode: "capital_stock", side: "credit", amount: 1_046_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    for (const [itemId, packQuantity, packPriceMinor] of [
      [FLOUR, 1_000, 300],
      [BUTTER, 450, 900],
    ] as const)
      await standingPrice(fixture, owner, itemId, packQuantity, packPriceMinor);
    const postStock = (value: string) =>
      books(fixture, owner, "POST", `/months/${value}/stock`, {});

    // 1. Last month first, by mistake: the first month is then refused.
    const mistake = await postStock(ended);
    expect(mistake.status, JSON.stringify(mistake.body)).toBe(200);
    const wrong = stockView(mistake.body);
    expect(wrong.entries.map((entry) => entry.source.id).sort()).toEqual([
      `${ended}/closing`,
      `${ended}/take_out`,
    ]);
    const blocked = await postStock(first);
    expect(blocked).toMatchObject({
      status: 409,
      body: { error: "stock_later_month_posted" },
    });

    // 2. The admin reverses both entries of last month. The first month of
    //    the books posts: its opening stock goes to 期首棚卸高.
    for (const entry of wrong.entries) {
      const reversed = await books(
        fixture,
        owner,
        "POST",
        `/entries/${entry.entryId}/reverse`,
        { memo: "Posted before the month before" },
        crypto.randomUUID(),
      );
      expect(reversed.status, JSON.stringify(reversed.body)).toBe(200);
    }
    const opened = await postStock(first);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const firstStock = stockView(opened.body);
    const step = (view: typeof firstStock, name: string) => {
      const entry = view.entries.find(
        (each) => each.source.id === `${view.month}/${name}`,
      );
      if (entry === undefined) throw new Error(`No ${name} of ${view.month}`);
      return entry;
    };
    expect(firstStock.entries).toHaveLength(2);
    expect(lines(step(firstStock, "opening"))).toEqual([
      ["opening_inventory", "debit", 46_000],
      ["raw_materials", "credit", 40_000],
      ["finished_goods", "credit", 6_000],
    ]);
    expect(firstStock.closingValue).toBeGreaterThan(0);
    const firstView = await month(fixture, owner, first);
    expect(row(firstView, "opening_inventory")?.closing).toBe(46_000);
    expect(row(firstView, "closing_inventory")?.closing).toBe(
      firstStock.closingValue,
    );

    // 3. Last month posts again: each step replaces its reversed entry, and
    //    the stock that it takes out is the closing stock of the first month.
    const again = await postStock(ended);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const endedStock = stockView(again.body);
    const takeOut = step(endedStock, "take_out");
    const closing = step(endedStock, "closing");
    const wrongTakeOut = step(wrong, "take_out");
    const wrongClosing = step(wrong, "closing");
    expect(takeOut.replacesEntryId).toBe(wrongTakeOut.entryId);
    expect(closing.replacesEntryId).toBe(wrongClosing.entryId);
    expect(total(takeOut, "debit")).toBe(firstStock.closingValue);
    expect(lines(takeOut)[0]).toEqual([
      "closing_inventory",
      "debit",
      firstStock.closingValue,
    ]);
    expect(total(closing, "debit")).toBe(endedStock.closingValue);
    const repeat = await postStock(ended);
    expect(stockView(repeat.body)).toEqual(endedStock);
    const endedView = await month(fixture, owner, ended);
    expect(row(endedView, "opening_inventory")?.closing).toBe(46_000);
    expect(row(endedView, "closing_inventory")?.closing).toBe(
      endedStock.closingValue,
    );

    await writeArtifact("plan-110/month-stock-mid-year.json", {
      firstMonth: first,
      businessYearStartMonth: Number(thisMonth.slice(5)),
      mistake: wrong.entries.map((entry) => ({
        source: entry.source,
        lines: lines(entry),
      })),
      blocked: blocked.body,
      firstMonthEntries: firstStock.entries.map((entry) => ({
        source: entry.source,
        lines: lines(entry),
      })),
      lastMonthEntries: endedStock.entries.map((entry) => ({
        source: entry.source,
        replacesEntryId: entry.replacesEntryId,
        lines: lines(entry),
      })),
    });
  },
);

function stockView(body: unknown) {
  const parsed = parseBooksMonthStockView(body);
  if (!parsed.ok) throw new Error(`No stock: ${JSON.stringify(body)}`);
  return parsed.value;
}

function total(entry: LedgerEntry, side: "debit" | "credit"): number {
  return entry.lines
    .filter((line) => line.side === side)
    .reduce((sum, line) => sum + line.amount, 0);
}

function lines(entry: LedgerEntry) {
  return entry.lines.map((line) => [line.accountCode, line.side, line.amount]);
}

/** The text of a document of the books, as the Documents sheet opens it. */
async function documentText(
  fixture: Parameters<typeof books>[0],
  person: Member,
  documentId: string,
): Promise<string> {
  const facts = await books(fixture, person, "GET", `/documents/${documentId}`);
  expect(facts.body).toMatchObject({ kind: "stock_list" });
  const file = await documentFile(fixture, person, documentId);
  expect(file.status).toBe(200);
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    await file.arrayBuffer(),
  );
}

async function lotInvoice(
  fixture: Readonly<{ paths: { organisation: string } }>,
  owner: Member,
  lotId: string,
  invoicedQuantity: number,
  invoiceTotalMinor: number,
): Promise<void> {
  const costs = await readPortalCosts(owner, fixture.paths.organisation);
  const saved = await fetchCosts(owner, fixture.paths.organisation, "POST", {
    kind: "save_lot_cost",
    merchantRevision: costs.merchantRevision,
    requestedAt: new Date().toISOString(),
    lotId,
    inventoryItemId: FLOUR,
    expectedRevision: null,
    currency: "JPY",
    invoicedQuantity,
    invoicedUnit: "gram",
    invoiceTotalMinor,
    invoiceReference: `INV-${lotId}`,
    supplierId: null,
  });
  expect(saved.status, await saved.clone().text()).toBe(200);
}

/** The inventory routes of the Portal: a delivery and a discard. */
function inventory(organisationId: string, person: Member, merchantId: string) {
  const admin = new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const path = (suffix: string) =>
    `${controlBase(organisationId)}/commerce/inventory${suffix}`;
  const context = async (itemId: string): Promise<InventoryReceiptContext> => {
    const stock = await required(admin.readStockSnapshot(merchantId));
    const position = stock.commerce.resources.inventoryPositions.find(
      (each) => each.inventoryItemId === itemId,
    );
    if (position === undefined) throw new Error(`No position of ${itemId}`);
    const read = await send(
      path(`/receipts?position=${position.id}`),
      person.session,
      "GET",
    );
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    return parseInventoryReceiptContext(read.body);
  };
  const write = async (suffix: string, body: unknown) => {
    const written = await send(path(suffix), person.session, "POST", body);
    expect(written.status, JSON.stringify(written.body)).toBe(200);
    expect(written.body).toMatchObject({
      ok: true,
      result: { outcome: "applied" },
    });
  };
  return {
    async receive(itemId: string, key: string, grams: number, at: string) {
      const read = await context(itemId);
      await write("/receipts", {
        merchantRevision: read.merchantRevision,
        inventoryItemId: read.inventoryItemId,
        inventoryItemRevision: read.inventoryItemRevision,
        inventoryPositionId: read.inventoryPositionId,
        inventoryPositionRevision: read.inventoryPositionRevision,
        locationId: read.locationId,
        receivedQuantity: { amount: grams, scale: 0, unit: read.unit },
        purchase: { kind: "unlinked" },
        lot:
          read.tracking.kind === "aggregate"
            ? { kind: "untracked" }
            : {
                kind: "tracked",
                lotId: `lot_${key}`,
                lotCode: key,
                expiry: {
                  kind: "expires",
                  expiresAt: new Date(
                    Date.now() + 30 * 86_400_000,
                  ).toISOString(),
                },
              },
        receiptId: `receipt_${key}`,
        receiptLineId: "1",
        receivedAt: at,
      });
    },
    /** A discard now: the route stamps the time of its commit. */
    async discard(itemId: string, lotId: string, amount: number) {
      const read = await context(itemId);
      const lot = read.lots.find((each) => each.id === lotId);
      if (lot === undefined) throw new Error(`No lot ${lotId}`);
      await write("/reconciliations", {
        merchantRevision: read.merchantRevision,
        inventoryPositionId: read.inventoryPositionId,
        inventoryPositionRevision: read.inventoryPositionRevision,
        target: { kind: "lot", lotId: lot.id, lotRevision: lot.revision },
        change: {
          kind: "adjustment",
          direction: "decrease",
          reason: "waste",
          quantity: { amount, scale: 0, unit: read.unit },
          explanation: "Discarded at the close",
        },
        requestedAt: new Date().toISOString(),
      });
    },
  };
}

/**
 * A guest's paid pickup order of cookies, which staff mark ready and hand
 * over at the order queue: the hand-over takes the cookies out of the stock.
 */
async function sellCookies(
  organisationId: string,
  staff: Member,
  merchantId: string,
  quantity: number,
): Promise<void> {
  const placed = await placePickupOrder(
    merchantId,
    "storefront_cafe",
    [{ kind: "catalog", variantId: "variant_ginger_cookie", quantity }],
    { key: "stock-cookies", email: "stock@example.test" },
  );
  await reconcileFeed();
  const queue = `${controlBase(organisationId)}/commerce/order-queue`;
  const listed = await send(queue, staff.session, "GET");
  const entries = parseOrderQueueEntries(
    isRecord(listed.body) ? listed.body.entries : null,
  );
  const entry = entries?.find(
    (each) => each.code === commercePickupCode(placed.orderId),
  );
  if (entry === undefined)
    throw new Error(`No order in the queue: ${JSON.stringify(listed.body)}`);
  for (const action of ["ready", "hand_over"] as const) {
    const moved = await send(
      `${queue}/${encodeURIComponent(entry.fulfillmentId)}/advance`,
      staff.session,
      "POST",
      { action },
    );
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
  }
}
