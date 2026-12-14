// Plan 110 phase 3, slice 1: the bills of the shop's suppliers. An admin gives
// a supplier its T-number on the Suppliers route; a bad form is refused. A
// bill of that supplier with a file posts 仕入高 at 8% and 10% as 適格, with
// 買掛金 of the supplier, its name and its T-number, and it writes the invoice
// cost of the ingredient lot that it names. A second admin has Costs & margins
// open while the owner saves a recipe on the Recipes page, changes a price on
// the Products page and confirms the bill: the open page hears one `changed`
// frame for each request, and its read after it shows the new recipe, price
// and lot cost. A Costs page of an older
// bundle, which does not say in its socket URL that it reads signals, gets
// no such frame and stays open. A bill of a supplier with
// no T-number at ¥12,000 posts with 経過措置, and one under ¥10,000 with
// 少額特例. The agent lists the unpaid bills; a payment that clears one bill
// leaves the other open, and its reversal opens the bill again. The agent
// stages a bill on account as a row that waits. The agent corrects the
// mill's bill on a card with accounts and amounts only: the corrected entry
// keeps 8% and 10%, 適格, the mill's name and its T-number.
import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { COLLABORATION_SIGNALS_QUERY } from "@kiji-kinetics/collaboration";
import { isRecord } from "@kiji-kinetics/std";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";
import { parseBooksSupplierList } from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { RecipeWrite } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import {
  books,
  draftOf,
  entryId,
  month,
  photo,
  toolValue,
} from "./books-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import { fetchCosts, readPortalCosts } from "./costs-support";
import { CostsSheetRoomClient } from "./costs-sheet-room-support";
import { openSocket } from "./hibernatable-socket-support";
import { installMemoryFixture, type MemoryFixture } from "./memory-support";
import { providerClient } from "./pi-sdk-effect-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const MERCHANT_ID = "merchant_books_supplier_bills";
const MILL = "takanashi-mill";
const DAIRY = "corner-dairy";
const T_NUMBER = "T1234567890123";

it(
  "posts supplier bills with the invoice state of each supplier, writes the lot cost, and keeps the open items through a payment and its reversal",
  { timeout: 480_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    await connectCommerceFixture(
      owner.organisationId,
      owner.userId,
      MERCHANT_ID,
    );
    const demo = await providerClient().provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: owner.organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    });
    if (!demo.ok) throw new Error(JSON.stringify(demo.error));
    const now = new Date();
    const today = isoDate(now);

    // An ingredient with pack terms receives a lot with no invoice cost: the
    // mill sells it.
    const native = providerClient();
    const before = await readPortalCosts(owner, fixture.paths.organisation);
    const stock = await native.readStockSnapshot(MERCHANT_ID);
    if (!stock.ok) throw new Error("No stock snapshot");
    const positions = stock.value.commerce.resources.inventoryPositions;
    const ingredient = before.items.find(
      (item) =>
        item.category === "ingredient" &&
        positions.some((position) => position.inventoryItemId === item.id),
    );
    const stockItem = stock.value.commerce.resources.inventoryItems.find(
      (item) => item.id === ingredient?.id,
    );
    const position = positions.find(
      (each) => each.inventoryItemId === ingredient?.id,
    );
    if (
      ingredient === undefined ||
      stockItem === undefined ||
      position === undefined
    )
      throw new Error("The demo has no ingredient in stock");
    const received = await native.receiveInventory({
      merchantId: MERCHANT_ID,
      expectedMerchantRevision: stock.value.commerce.merchantRevision,
      idempotencyKey: "books_bill_lot_1",
      purchase: { kind: "unlinked" },
      receiptId: "receipt_books_bill_lot_1",
      receiptLineId: "receipt_line_books_bill_lot_1",
      inventoryItemId: stockItem.id,
      inventoryItemRevision: stockItem.revision,
      inventoryPositionId: position.id,
      inventoryPositionRevision: position.revision,
      locationId: position.locationId,
      receivedQuantity: { amount: 5, scale: 0, unit: ingredient.baseUnit },
      lot: {
        kind: "tracked",
        lotId: "lot_books_bill_1",
        lotCode: "BILL-LOT-1",
        expiry: {
          kind: "expires",
          expiresAt: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
        },
      },
      receivedAt: now.toISOString(),
    });
    expect(received, JSON.stringify(received)).toMatchObject({
      ok: true,
      value: { outcome: "applied" },
    });

    // 1. Purchasing on, two suppliers. An admin gives the mill its T-number
    //    in full-width digits with hyphens; the directory keeps the plain form.
    //    A number of the wrong form is refused.
    expect(
      (await commercePost(fixture, "commerce/purchasing/activate", {})).status,
    ).toBe(200);
    for (const [supplierId, displayName, items] of [
      [MILL, "Takanashi Mill", [ingredient.id]],
      [DAIRY, "Corner Dairy", [ingredient.id]],
    ] as const) {
      const created = await commercePost(fixture, "commerce/suppliers", {
        supplierId,
        displayName,
        legalName: `${displayName} KK`,
        countryCode: "JP",
        contactName: null,
        email: null,
        phone: null,
        leadTimeDays: 2,
        minimumOrderQuantity: null,
        minimumOrderUnit: null,
        purchasingNotes: null,
        inventoryItemIds: items,
      });
      expect(created.status, JSON.stringify(created.body)).toBe(200);
    }
    const badNumber = await setTNumber(fixture, MILL, "T12345");
    expect(badNumber.status).toBe(422);
    const tNumber = await setTNumber(
      fixture,
      MILL,
      "Ｔ１２３４-５６７８-９０１２３",
    );
    expect(tNumber.status, JSON.stringify(tNumber.body)).toBe(200);

    // 2. The books, and the ingredient's pack terms name the mill, so its
    //    lot with no invoice cost is a lot that a bill of the mill pays for.
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: isoDate(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1)),
      ).slice(0, 7),
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 500_000 },
        { accountCode: "capital_stock", side: "credit", amount: 500_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const costs = await readPortalCosts(owner, fixture.paths.organisation);
    const terms = await fetchCosts(owner, fixture.paths.organisation, "POST", {
      merchantRevision: costs.merchantRevision,
      requestedAt: new Date().toISOString(),
      inventoryItemId: ingredient.id,
      expectedEntryRevision: ingredient.costTerms?.entryRevision ?? null,
      currency: "JPY",
      packQuantity: 1_000,
      packUnit: ingredient.baseUnit,
      packPriceMinor: 1_200,
      supplierId: MILL,
      bulkTier: null,
      notes: null,
    });
    expect(terms.status, await terms.clone().text()).toBe(200);
    const listed = await books(fixture, owner, "GET", "/suppliers");
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    const suppliers = parseBooksSupplierList(listed.body);
    if (!suppliers.ok) throw new Error(JSON.stringify(listed.body));
    const mill = suppliers.value.suppliers.find(
      (each) => each.supplierId === MILL,
    );
    expect(mill).toMatchObject({
      invoiceRegistrationNumber: T_NUMBER,
      subAccountCode: `supplier-${MILL}`,
    });
    const lot = mill?.lots.find((each) => each.lotId === "lot_books_bill_1");
    if (lot === undefined) throw new Error(JSON.stringify(mill));

    // 3. A bill of the mill with its file: it waits with 買掛金 of the mill,
    //    the mill's name and T-number. Confirmed with 8% flour and 10%
    //    packing, each line is 適格; the bill pays for the new lot. A second
    //    admin has Costs & margins open while the owner confirms, and also a
    //    tab of the bundle from before the `changed` frame.
    const costsSocket = `https://localhost${fixture.paths.organisation}/commerce/costs/sheet/socket`;
    const costsPage = new CostsSheetRoomClient(
      await openSocket(
        `${costsSocket}?${COLLABORATION_SIGNALS_QUERY}=1`,
        fixture.reviewer.session,
      ),
    );
    await costsPage.sync();
    const oldCostsPage = new CostsSheetRoomClient(
      await openSocket(costsSocket, fixture.reviewer.session),
    );
    await oldCostsPage.sync();
    // The owner saves a recipe on the Recipes page: one frame, and the
    // second admin's read shows the new revision.
    const shown = await readPortalCosts(
      fixture.reviewer,
      fixture.paths.organisation,
    );
    const recipe = shown.recipes.find((each) => each.inputs.length > 0);
    const firstInput = recipe?.inputs[0];
    if (recipe === undefined || firstInput === undefined)
      throw new Error("The demo has no recipe");
    const recipeEdit: RecipeWrite = {
      kind: "edit",
      merchantRevision: shown.merchantRevision,
      expectedRecipeRevision: recipe.revision,
      requestedAt: new Date().toISOString(),
      recipe: {
        recipeId: recipe.recipeId,
        name: recipe.name,
        inputs: recipe.inputs.map((line) =>
          line === firstInput
            ? {
                ...line,
                quantity: {
                  ...line.quantity,
                  amount: line.quantity.amount + 1,
                },
              }
            : line,
        ),
        output: recipe.output,
      },
    };
    const recipeSaved = await commercePost(
      fixture,
      "commerce/recipes",
      recipeEdit,
    );
    expect(recipeSaved.status, JSON.stringify(recipeSaved.body)).toBe(200);
    await costsPage.sync();
    expect(costsPage.changes).toBe(1);
    const afterRecipe = await readPortalCosts(
      fixture.reviewer,
      fixture.paths.organisation,
    );
    const savedRecipe = afterRecipe.recipes.find(
      (each) => each.recipeId === recipe.recipeId,
    );
    expect(savedRecipe?.revision).toBe(recipe.revision + 1);
    expect(savedRecipe?.inputs[0]?.quantity.amount).toBe(
      firstInput.quantity.amount + 1,
    );
    // The owner raises a product's price on the Products page: one frame,
    // and the second admin's read shows the new price.
    const product = afterRecipe.products[0];
    const catalog = await native.readStockSnapshot(MERCHANT_ID);
    if (!catalog.ok) throw new Error("No stock snapshot");
    const productRevision = catalog.value.commerce.resources.products.find(
      (each) => each.id === product?.productId,
    )?.revision;
    if (product === undefined || productRevision === undefined)
      throw new Error("The demo has no product with a price");
    const repriced = await commercePost(fixture, "commerce/products/edit", {
      productId: product.productId,
      expectedProductRevision: productRevision,
      title: null,
      description: null,
      variant: null,
      offer: {
        offerId: product.offerId,
        expectedRevision: product.offerRevision,
        amountMinor: product.priceMinor + 10,
        currency: product.currency,
      },
    });
    expect(repriced.status, JSON.stringify(repriced.body)).toBe(200);
    await costsPage.sync();
    expect(costsPage.changes).toBe(2);
    const newPrice = (
      await readPortalCosts(fixture.reviewer, fixture.paths.organisation)
    ).products.find((each) => each.offerId === product.offerId)?.priceMinor;
    expect(newPrice).toBe(product.priceMinor + 10);
    const added = await addBill(fixture, photo(2_400, 1_800, 31), today, MILL);
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const millRow = draftOf(added.body);
    expect(millRow).toMatchObject({
      counterparty: "Takanashi Mill",
      registrationNumber: T_NUMBER,
      lines: [
        { side: "debit" },
        {
          side: "credit",
          accountCode: "accounts_payable",
          subAccountCode: `supplier-${MILL}`,
        },
      ],
    });
    const confirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${millRow.draftId}/confirm`,
      {
        version: millRow.version,
        bookDate: today,
        memo: "Flour and boxes",
        lines: [
          {
            accountCode: "purchases",
            side: "debit",
            amount: 32_400,
            taxCategory: "purchase_8_reduced",
          },
          {
            accountCode: "purchases",
            side: "debit",
            amount: 11_000,
            taxCategory: "purchase_10",
          },
          {
            accountCode: "accounts_payable",
            subAccountCode: `supplier-${MILL}`,
            side: "credit",
            amount: 43_400,
          },
        ],
        lots: [{ lotId: lot.lotId, invoiceTotalMinor: 32_400 }],
      },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    const millEntry = await entryOf(fixture, draftOf(confirmed.body).entryId);
    expect(millEntry).toMatchObject({
      counterparty: "Takanashi Mill",
      registrationNumber: T_NUMBER,
      documentIds: millRow.documentIds,
    });
    expect(lineFacts(millEntry)).toEqual([
      ["purchases", null, "debit", 32_400, "purchase_8_reduced", "qualified"],
      ["purchases", null, "debit", 11_000, "purchase_10", "qualified"],
      [
        "accounts_payable",
        `supplier-${MILL}`,
        "credit",
        43_400,
        "outside_scope",
        null,
      ],
    ]);
    // The open Costs page hears one `changed` frame, and its read shows the
    // lot's invoice cost from the bill.
    await costsPage.sync();
    expect(costsPage.changes).toBe(3);
    const pricedLot = (
      await readPortalCosts(fixture.reviewer, fixture.paths.organisation)
    ).lots?.find((each) => each.id === lot.lotId);
    expect(pricedLot?.invoiceCost).toMatchObject({
      invoiceTotalMinor: 32_400,
      supplierId: MILL,
      invoiceReference: millEntry.entryId,
    });
    expect(costsPage.failures).toEqual([]);
    const costsPageFrames = costsPage.changes;
    // The tab of the older bundle got no `changed` frame, and its socket
    // still answers a sync.
    await oldCostsPage.sync();
    expect(oldCostsPage.kinds).not.toContain("changed");
    expect(oldCostsPage.failures).toEqual([]);
    expect(oldCostsPage.socket.readyState).toBe(WebSocket.OPEN);
    const oldCostsPageKinds = [...new Set(oldCostsPage.kinds)].sort();
    await oldCostsPage.close();
    await costsPage.close();

    // 4. Bills of the dairy, which has no T-number, with no file (the paper
    //    is the original): ¥12,000 takes 経過措置, ¥8,640 takes 少額特例.
    const dairyBill = async (amount: number, key: string) => {
      const posted = await books(
        fixture,
        owner,
        "POST",
        "/bills",
        {
          bookDate: today,
          supplierId: DAIRY,
          memo: "Milk",
          lines: [
            {
              accountCode: "purchases",
              taxCategory: "purchase_8_reduced",
              amount,
            },
          ],
        },
        key,
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      return entryOf(fixture, entryId(posted.body));
    };
    const large = await dairyBill(12_000, "bill-dairy-large-0001");
    const small = await dairyBill(8_640, "bill-dairy-small-0001");
    expect(lineFacts(large)[0]?.[5]).toBe("transitional");
    expect(lineFacts(small)[0]?.[5]).toBe("small_amount");
    expect(large).toMatchObject({
      counterparty: "Corner Dairy",
      registrationNumber: null,
    });
    // The same request again posts nothing new.
    expect((await dairyBill(12_000, "bill-dairy-large-0001")).entryId).toBe(
      large.entryId,
    );

    // 5. The agent lists the unpaid bills: each supplier's 買掛金.
    const journey = installScriptedModel({
      UNPAID: {
        tool: "ledger_read",
        args: {
          view: "open_items",
          month: null,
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
      STAGEBILL: {
        tool: "ledger_draft_propose",
        args: {
          bookDate: today,
          memo: "Cream from the dairy",
          counterparty: null,
          paidBy: "on_account",
          supplierId: DAIRY,
          lines: [
            {
              accountCode: "purchases",
              taxCategory: "purchase_8_reduced",
              amount: 4_320,
            },
          ],
          receiptFile: null,
        },
        ask: ["books.entry.propose"],
      },
      CORRECTMILL: {
        tool: "ledger_entry_reverse",
        args: {
          entryId: millEntry.entryId,
          reason: "The flour was 30,000",
          correction: {
            bookDate: today,
            memo: "Flour and boxes",
            lines: [
              {
                accountCode: "purchases",
                subAccountCode: null,
                side: "debit",
                amount: 30_000,
              },
              {
                accountCode: "purchases",
                subAccountCode: null,
                side: "debit",
                amount: 11_000,
              },
              {
                accountCode: "accounts_payable",
                subAccountCode: `supplier-${MILL}`,
                side: "credit",
                amount: 41_000,
              },
            ],
          },
        },
        ask: ["books.entry.reverse"],
      },
    });
    const unpaid = async () => {
      await scriptedChat(fixture, owner, "UNPAID");
      const value = toolValue(lastScriptedOutput(journey, "UNPAID"));
      if (!isRecord(value) || !Array.isArray(value.items))
        throw new Error(JSON.stringify(value));
      return (value.items as Record<string, unknown>[]).map((item) => [
        item.entryId,
        item.subAccountCode,
        item.openAmount,
      ]);
    };
    const allOpen = await unpaid();
    expect(allOpen).toEqual(
      expect.arrayContaining([
        [millEntry.entryId, `supplier-${MILL}`, 43_400],
        [large.entryId, `supplier-${DAIRY}`, 12_000],
        [small.entryId, `supplier-${DAIRY}`, 8_640],
      ]),
    );

    // 6. A payment of the ¥12,000 bill from the bank clears it: the bill of
    //    ¥8,640 stays open. The reversal of the payment opens it again.
    const paid = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      {
        bookDate: today,
        memo: "Bank transfer to the dairy",
        lines: [
          {
            accountCode: "accounts_payable",
            subAccountCode: `supplier-${DAIRY}`,
            side: "debit",
            amount: 12_000,
          },
          { accountCode: "ordinary_deposits", side: "credit", amount: 12_000 },
        ],
        clears: [{ entryId: large.entryId, lineNo: 2, amount: 12_000 }],
      },
      "pay-dairy-large-0001",
    );
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    const afterPayment = await unpaid();
    expect(afterPayment.map((each) => each[0])).not.toContain(large.entryId);
    expect(afterPayment).toContainEqual([
      small.entryId,
      `supplier-${DAIRY}`,
      8_640,
    ]);
    const reversed = await books(
      fixture,
      owner,
      "POST",
      `/entries/${entryId(paid.body)}/reverse`,
      { memo: "The transfer bounced" },
      "reverse-pay-dairy-0001",
    );
    expect(reversed.status, JSON.stringify(reversed.body)).toBe(200);
    const afterReversal = await unpaid();
    expect(afterReversal).toContainEqual([
      large.entryId,
      `supplier-${DAIRY}`,
      12_000,
    ]);

    // 7. The agent stages a bill on account: it waits with 買掛金 of the dairy.
    await scriptedChat(fixture, owner, "STAGEBILL");
    expect(lastScriptedOutput(journey, "STAGEBILL")).toContain(
      "waits on the Books page",
    );
    const waiting = (
      await month(fixture, owner, today.slice(0, 7))
    ).drafts.find((draft) => draft.memo === "Cream from the dairy");
    expect(waiting).toMatchObject({
      counterparty: "Corner Dairy",
      registrationNumber: null,
      lines: [
        { side: "debit", amount: 4_320 },
        {
          side: "credit",
          accountCode: "accounts_payable",
          subAccountCode: `supplier-${DAIRY}`,
        },
      ],
    });

    // 8. The agent corrects the mill's bill: the flour was ¥30,000. Its lines
    //    name only the accounts and the amounts. After the owner confirms
    //    the card, the corrected entry keeps the tax of each line, 適格, the
    //    mill's name and its T-number.
    const fixChat = await scriptedChat(fixture, owner, "CORRECTMILL");
    expect(lastScriptedOutput(journey, "CORRECTMILL")).toContain(
      "configuration_drafted",
    );
    const fixCard = await onlyDraft(fixture, owner, fixChat);
    const fixed = await draftAction(
      fixture,
      owner,
      fixChat,
      fixCard,
      "confirm",
    );
    expect(fixed.status, await fixed.clone().text()).toBe(200);
    const millReplacement = (
      await month(fixture, owner, today.slice(0, 7))
    ).entries.find((entry) => entry.replacesEntryId === millEntry.entryId);
    if (millReplacement === undefined) throw new Error("No corrected entry");
    expect(millReplacement).toMatchObject({
      counterparty: "Takanashi Mill",
      registrationNumber: T_NUMBER,
    });
    expect(lineFacts(millReplacement)).toEqual([
      ["purchases", null, "debit", 30_000, "purchase_8_reduced", "qualified"],
      ["purchases", null, "debit", 11_000, "purchase_10", "qualified"],
      [
        "accounts_payable",
        `supplier-${MILL}`,
        "credit",
        41_000,
        "outside_scope",
        null,
      ],
    ]);

    await writeArtifact("plan-110/supplier-bills.json", {
      status: "passed",
      tNumber: { refused: badNumber.status, stored: T_NUMBER },
      millBill: {
        entryId: millEntry.entryId,
        lines: lineFacts(millEntry),
        registrationNumber: millEntry.registrationNumber,
        documents: millEntry.documentIds.length,
      },
      lotCost: pricedLot?.invoiceCost ?? null,
      costsPageChangedFrames: costsPageFrames,
      costsPageReads: {
        recipe: {
          recipeId: recipe.recipeId,
          revision: savedRecipe?.revision ?? null,
        },
        price: { offerId: product.offerId, priceMinor: newPrice ?? null },
      },
      olderCostsTabFrameKinds: oldCostsPageKinds,
      dairyBills: {
        transitional: lineFacts(large),
        smallAmount: lineFacts(small),
      },
      openItems: { allOpen, afterPayment, afterReversal },
      stagedBill: waiting?.lines ?? null,
      agentCorrection: {
        card: fixCard.summary,
        lines: lineFacts(millReplacement),
        counterparty: millReplacement.counterparty,
        registrationNumber: millReplacement.registrationNumber,
      },
    });
  },
);

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The account, sub-account, side, amount, tax category and invoice state of each line. */
function lineFacts(entry: LedgerEntry) {
  return entry.lines.map((line) => [
    line.accountCode,
    line.subAccountCode,
    line.side,
    line.amount,
    line.taxCategory,
    line.invoiceState,
  ]);
}

async function entryOf(
  fixture: MemoryFixture,
  id: string | null,
): Promise<LedgerEntry> {
  const entries = (
    await month(fixture, fixture.author, isoDate(new Date()).slice(0, 7))
  ).entries;
  const entry = entries.find((each) => each.entryId === id);
  if (entry === undefined) throw new Error(`No entry ${id}`);
  return entry;
}

/** Add a receipt with "Bill, pay later" and its supplier, as the band sends it. */
async function addBill(
  fixture: MemoryFixture,
  bytes: Uint8Array,
  bookDate: string,
  supplierId: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("bookDate", bookDate);
  form.set("paidBy", "on_account");
  form.set("supplierId", supplierId);
  form.set("file", new File([bytes], "bill.png", { type: "image/png" }));
  const headers = commerceHeaders(fixture.author.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.organisation}/books/receipts`,
    { method: "POST", headers, body: form },
  );
  return { status: response.status, body: await response.json() };
}

async function commercePost(
  fixture: MemoryFixture,
  path: string,
  body: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(fixture.author.session);
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.organisation}/${path}`,
    { method: "POST", headers, body: JSON.stringify(body) },
  );
  return { status: response.status, body: await response.json() };
}

/** The T-number of a supplier, as the Suppliers page sets it. */
function setTNumber(
  fixture: MemoryFixture,
  supplierId: string,
  invoiceRegistrationNumber: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return commercePost(
    fixture,
    `commerce/suppliers/${supplierId}/invoice-registration-number`,
    {
      invoiceRegistrationNumber,
    },
  );
}
