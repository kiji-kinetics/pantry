// What an agent reads of the shop's commerce (FND-12). Two mornings of a
// pâtisserie:
//
// 1. Goods and parcels. The administrator turns purchasing on and orders
//    flour, because it runs low. A part of it arrives, and then the rest. A
//    buyer orders cookies as a year-end gift. The administrator asks what is
//    low, what is on order, what came, and what goes into the box, and gets
//    the figures of the pages.
// 2. Money and approvals. A price change waits for the owner, and the owner
//    approves it. A second one runs out of time, and the read of it changes
//    nothing. The bank reports a transfer that Pantry cannot match. The payouts
//    stay closed until the owner gives the grant, as on the Payouts page.
//
// Only the model answers from a script. The artifact is
// `output/plan-200/reads-commerce.json` and `reads-commerce-money.json`.
import { runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import {
  parseOrderPackingSlip,
  type OrderPackingSlip,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { listOrganisationActorRegistryEntries } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import { enableCapability } from "./access-route-support";
import { offerGift, placePickupOrder } from "./cafe-order-support";
import {
  commerceClient,
  commerceSyncStatus,
  commerceWorkspace,
  drainCommerceFeed,
  lastSyncedAt,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { actionNonce } from "./komoju-shop-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { organisationDatabase } from "./organisation-database";
import {
  approveCommerceAction,
  postCommerceAction,
} from "./pi-sdk-effect-support";
import { type PlanJourney } from "./production-plan-support";
import {
  keepAnswers,
  openReadShop,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";
import { createRequiredGrant } from "./slack-journey-support";
import {
  AMOUNT_MINOR,
  PAYOUT_ID,
  seedOutstandingPayout,
  SUPPLIER_ID,
} from "./supplier-payout-support";
import {
  DAY,
  CARD,
  GIFT,
  orderFlour,
  bankReports,
} from "./read-shops/commerce";
const UNKNOWN_ID = "record_that_nobody_made";

it(
  "answers what stock is on order and what came, and what goes into a gift box, as the pages show it",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "goods-staff", "operator");
    const agent = new ReadAgent();
    agent.listen();

    // 1. Before the shop has a commerce system, each answer says so.
    const before = await readOnPage(viewer, "commerce_system.read", {});
    expect(before.body).toMatchObject({
      view: { system: null, sync: null, lastSyncedAt: null },
    });
    const shop = await openReadShop(owner);
    await drainCommerceFeed(organisationId);
    const synced = async () =>
      lastSyncedAt(await commerceSyncStatus(organisationId));
    const syncedBefore = await synced();
    const system = await agent.ask(fixture, admin, {
      question: "Is our online shop connected and up to date?",
      tool: "commerce_system_read",
    });
    expect(system.found.slice(0, 3)).toContain("commerce_system_read");
    expect(system.answer).toMatchObject({
      system: "builtin_commerce",
      sync: "ready",
    });
    const saidAt = Date.parse(
      isRecord(system.answer) ? String(system.answer.lastSyncedAt) : "",
    );
    expect(saidAt).toBeGreaterThanOrEqual(syncedBefore);
    expect(saidAt).toBeLessThanOrEqual(await synced());

    // 2. Purchasing is off: there is no list, and the answer says that and
    //    does not say that nothing is on order. The read turns nothing on.
    for (let asked = 0; asked < 2; asked += 1)
      expect(
        (await readOnPage(viewer, "stock_deliveries.read", { of: "open" }))
          .body,
      ).toMatchObject({ view: { purchasing: false, deliveries: [] } });
    //    The stock timeline says the same, and not that its read failed.
    expect(await purchasingOnPage(viewer)).toEqual({
      kind: "ready",
      purchasing: false,
    });

    // 3. The flour is on order for Thursday, and one part of it came.
    const flour = await orderFlour(shop);
    await drainCommerceFeed(organisationId);
    expect(await purchasingOnPage(viewer)).toEqual({
      kind: "ready",
      purchasing: true,
    });
    const low = await agent.ask(fixture, admin, {
      question: "Which ingredients are running low?",
      tool: "inventory_read",
      input: { show: "low", search: null },
    });
    expect(low.found.slice(0, 3)).toContain("inventory_read");
    const short = flourOf(low.answer, flour.name);
    expect(short).toMatchObject({ category: "ingredient", status: "low" });
    expect(amountOf(short?.onHand)).toBe(flour.before);
    expect(amountOf(short?.reorderPoint)).toBe(flour.orderAt);
    await flour.receive("flour-part");
    const open = await agent.ask(fixture, admin, {
      question: "小麦粉はいつ届きますか？",
      tool: "stock_deliveries_read",
      input: { of: "open" },
    });
    expect(open.found.slice(0, 3)).toContain("stock_deliveries_read");
    const page = await deliveriesOnPage(viewer);
    expect(page).toHaveLength(1);
    expect(rowsOf(open.answer, "deliveries")).toMatchObject([
      {
        deliveryId: page[0]?.id,
        item: flour.name,
        supplierId: "acceptance-mill",
        status: "partial",
        ordered: Number(page[0]?.required),
        arrived: Number(page[0]?.received),
        expectedAt: flour.expectedAt,
      },
    ]);
    expect(Number(page[0]?.received)).toBeGreaterThan(0);

    // 4. The rest came. Nothing is open, and the purchase is among the
    //    deliveries that arrived.
    await flour.receive("flour-rest");
    const nothingOpen = await readOnPage(staff, "stock_deliveries.read", {
      of: "open",
    });
    expect(nothingOpen.body).toMatchObject({
      view: { purchasing: true, deliveries: [], more: false },
    });
    const received = await agent.ask(fixture, admin, {
      question: "Did the flour from the mill come in full?",
      tool: "stock_deliveries_read",
      input: { of: "received" },
    });
    expect(received.found.slice(0, 3)).toContain("stock_deliveries_read");
    expect(rowsOf(received.answer, "deliveries")).toMatchObject([
      { deliveryId: page[0]?.id, item: flour.name, status: "received" },
    ]);

    // 5. The whole order is on the shelf, so the flour is not low any more. A
    //    viewer sees the same stock, because each member opens the page.
    const stocked = await agent.ask(fixture, admin, {
      question: "小麦粉の在庫はあとどれくらいありますか？",
      tool: "inventory_read",
      input: { show: "all", search: flour.name },
    });
    expect(stocked.found.slice(0, 3)).toContain("inventory_read");
    const full = flourOf(stocked.answer, flour.name);
    expect(full).toMatchObject({ status: "healthy" });
    expect(amountOf(full?.onHand)).toBe(
      flour.before + Number(page[0]?.required),
    );
    const lowNow = await readOnPage(viewer, "inventory.read", {
      show: "low",
      search: null,
    });
    expect(lowNow.status).toBe(200);
    expect(
      isRecord(lowNow.body) ? flourOf(lowNow.body.view, flour.name) : null,
    ).toBeUndefined();

    // 6. A buyer orders two cookies as a gift. The box gets the lines, the
    //    card and the noshi, and no price, as the slip that staff print.
    await offerGift(shop.merchantId, CAFE_STOREFRONT_ID, "message_and_noshi");
    const gift = await placePickupOrder(
      shop.merchantId,
      CAFE_STOREFRONT_ID,
      [
        {
          kind: "menu",
          menuId: "menu_cafe_main",
          menuEntryId: "item_cookie",
          modifierOptionIds: [],
          quantity: 2,
        },
      ],
      {
        key: "read-gift",
        email: "hana-private@example.test",
        orderDetails: GIFT,
      },
    );
    const printed = await slipOnPage(staff, gift.orderId);
    const slip = await agent.ask(fixture, admin, {
      question: "ギフトの注文です。箱に何を入れますか？のしの名前は？",
      tool: "packing_slip_read",
      input: { orderId: gift.orderId },
    });
    expect(slip.found.slice(0, 3)).toContain("packing_slip_read");
    expect(slip.answer).toMatchObject({
      orderId: gift.orderId,
      code: printed.code,
      handover: { kind: "pickup" },
      lines: [{ title: "Taro Cookie", quantity: 2, lineTotalMinor: null }],
      totals: null,
      gift: {
        message: CARD,
        noshi: { words: "御歳暮", name: "田中", placement: "outside" },
      },
    });
    expect(slip.text).not.toContain("hana-private");

    // 7. The slip has the words of a buyer: a viewer does not read it, and an
    //    order that the shop does not have is missing.
    const closed = await readOnPage(viewer, "packing_slip.read", {
      orderId: gift.orderId,
    });
    expect(closed.status).toBe(403);
    expect(JSON.stringify(closed.body)).not.toContain("田中");
    expect(
      (await readOnPage(staff, "packing_slip.read", { orderId: UNKNOWN_ID }))
        .status,
    ).toBe(404);

    await keepAnswers("reads-commerce", {
      system: system.answer,
      low: low.answer,
      stocked: stocked.answer,
      open: open.answer,
      received: received.answer,
      slip: slip.answer,
      refusedViewer: closed,
    });
  },
);

it(
  "answers what became of a price change and of the money for the mill, and opens the payouts only with the grant",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const shop = await openReadShop(owner);
    await drainCommerceFeed(organisationId);
    const agent = new ReadAgent();
    agent.listen();
    const actionOf = (person: Member, actionId: string) =>
      readOnPage(person, "commerce_action.read", { actionId });

    // 1. The administrator proposes a new price of the cookie. It waits.
    await allowProposals(organisationId, owner);
    const first = await proposeCookiePrice(shop, admin, "first");
    const waiting = await agent.ask(fixture, admin, {
      question: "Did my price change for the cookie go through?",
      tool: "commerce_action_read",
      input: { actionId: first.nonce },
    });
    expect(waiting.found.slice(0, 3)).toContain("commerce_action_read");
    expect(waiting.answer).toMatchObject({
      actionId: first.nonce,
      operation: "commerce.menu.change_price",
      expiresAt: expect.any(String),
      settled: false,
    });
    expect(["proposed", "approval_requested"]).toContain(
      isRecord(waiting.answer) ? waiting.answer.state : null,
    );
    expect(waiting.text).toContain("Taro Cookie");

    // 2. The owner approves it, and it is done.
    await approveAndRun(fixture, first.nonce);
    const done = await agent.ask(fixture, admin, {
      question: "クッキーの値段の変更は承認されましたか？",
      tool: "commerce_action_read",
      input: { actionId: first.nonce },
    });
    expect(done.answer).toMatchObject({
      state: "confirmed",
      expiresAt: null,
      settled: true,
    });

    // 3. Nobody decides the second change in time. The read says that it
    //    expired, and it leaves the record of the ledger as it was.
    const second = await proposeCookiePrice(shop, admin, "second");
    const kept = await ledgerRow(fixture, second.nonce, "run_out");
    const expired = await actionOf(viewer, second.nonce);
    expect(expired.body).toMatchObject({
      view: { state: "expired", expiresAt: null, settled: true },
    });
    expect(await ledgerRow(fixture, second.nonce)).toEqual(kept);
    expect(kept.state).not.toBe("expired");
    expect((await actionOf(admin, "A".repeat(43))).status).toBe(404);

    // 4. A shop that never proposed a change has no record, and the question
    //    makes none.
    const neighbour = await commerceClient("reads-commerce-neighbour");
    const quiet = await commerceWorkspace(neighbour, "Quiet bakery");
    const asked = await readOnPage(
      { ...owner, ...neighbour, organisationId: quiet },
      "commerce_action.read",
      { actionId: second.nonce },
    );
    expect(asked.status, JSON.stringify(asked.body)).toBe(404);
    expect(
      await listOrganisationActorRegistryEntries({
        db: organisationDatabase(quiet),
        organisationId: quiet,
      }),
    ).toEqual({ ok: true, value: [] });

    // 5. The money for the mill. Nobody has the grant: the agent of the
    //    administrator gets a refusal with no figure.
    await seedOutstandingPayout(organisationId, shop.merchantId);
    await bankReports(organisationId);
    const refused = await agent.ask(fixture, admin, {
      question: "Did we pay the flour mill?",
      tool: "supplier_payouts_read",
      input: { supplierId: SUPPLIER_ID, window: null },
    });
    expect(refused.found.slice(0, 3)).toContain("supplier_payouts_read");
    const input = { payoutId: PAYOUT_ID, after: 0 };
    const refusedOne = await agent.ask(fixture, admin, {
      question: "業者への振込の履歴を見せてください。戻ってきましたか？",
      tool: "supplier_payout_read",
      input,
    });
    expect(refusedOne.found.slice(0, 3)).toContain("supplier_payout_read");
    for (const { text } of [refused, refusedOne]) {
      expect(text).not.toContain("indeterminate");
      expect(text).not.toContain(String(AMOUNT_MINOR));
    }

    // 6. With the grant, the answer has the payout and the report that waits
    //    for a person. The viewer still gets the refusal of the page.
    const capability = CAPABILITY_KEYS.commerceSupplierPayoutRead;
    await enableCapability(organisationId, owner.session, capability);
    await createRequiredGrant({
      organisationId,
      grantId: "grant_reads_commerce_payouts",
      subject: { kind: "organisation_role", role: "admin" },
      target: {
        kind: "platform_capability",
        capabilityId: capability,
        capabilityVersion: 1,
      },
      now: Date.now(),
    });
    const page = await send(
      `${controlBase(organisationId)}/commerce/supplier-payouts`,
      admin.session,
      "GET",
    );
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    const listed = await readOnPage(admin, "supplier_payouts.read", {
      supplierId: null,
      window: null,
    });
    const listedView = viewOf(listed.body);
    expect(rowsOf(listedView, "payouts")).toMatchObject(
      rowsOf(page.body, "supplierPayouts").map((payout) => ({
        payoutId: isRecord(payout) ? payout.payoutId : null,
        amountMinor: isRecord(payout) ? payout.recipientAmountMinor : null,
        supplierId: SUPPLIER_ID,
        currency: "JPY",
        state: "indeterminate",
      })),
    );
    expect(rowsOf(listedView, "payouts")).toHaveLength(1);
    expect(listedView).toMatchObject({
      exceptions: {
        events: [
          { reported: "returned", status: "conflict", amountMinor: 500 },
        ],
        more: false,
      },
    });
    const history = await readOnPage(admin, "supplier_payout.read", input);
    expect(viewOf(history.body)).toMatchObject({
      payout: { payoutId: PAYOUT_ID, amountMinor: AMOUNT_MINOR },
      sent: { attempts: [{ attemptId: "attempt_flour_1" }] },
      events: [{ reported: "settled", amountMinor: AMOUNT_MINOR }],
      next: null,
    });
    // The agent gives the same history in the chat of the administrator.
    const told = await agent.ask(fixture, admin, {
      question: "Did the bank send our money to the mill in the end?",
      tool: "supplier_payout_read",
      input,
    });
    expect(told.found.slice(0, 3)).toContain("supplier_payout_read");
    expect(told.answer).toEqual(viewOf(history.body));
    // The reference of the bank service stays in the record.
    expect(JSON.stringify(history.body)).not.toContain("transfer_flour_1");

    const closed = [];
    for (const [id, value] of [
      ["supplier_payouts.read", { supplierId: null, window: null }],
      ["supplier_payout.read", input],
    ] as const) {
      const answer = await readOnPage(viewer, id, value);
      expect(answer.status).toBe(403);
      expect(JSON.stringify(answer.body)).not.toContain(String(AMOUNT_MINOR));
      closed.push({ id, answer });
    }
    expect(
      (
        await readOnPage(admin, "supplier_payout.read", {
          payoutId: UNKNOWN_ID,
          after: 0,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await readOnPage(admin, "supplier_payouts.read", {
          supplierId: SUPPLIER_ID,
          window: {
            start: new Date(Date.now() - DAY).toISOString(),
            end: new Date().toISOString(),
          },
        })
      ).status,
    ).toBe(422);

    await keepAnswers("reads-commerce-money", {
      waiting: waiting.answer,
      done: done.answer,
      expired: expired.body,
      refused: [refused.answer, refusedOne.answer],
      payouts: listedView,
      history: viewOf(history.body),
      refusedViewer: closed,
    });
  },
);

function viewOf(body: unknown): unknown {
  return isRecord(body) ? body.view : null;
}

type PageDelivery = Readonly<{
  id: string;
  required: string;
  received: string;
}>;

/** The answer of the stock timeline: its state, and its open purchases. */
async function timelineOnPage(person: Member): Promise<unknown> {
  const page = await send(
    `${controlBase(person.organisationId)}/commerce/inventory/deliveries`,
    person.session,
    "GET",
  );
  expect(page.status, JSON.stringify(page.body)).toBe(200);
  return isRecord(page.body) ? page.body.deliveries : null;
}

/** The open deliveries of the stock timeline. */
async function deliveriesOnPage(
  person: Member,
): Promise<readonly PageDelivery[]> {
  return rowsOf(
    await timelineOnPage(person),
    "entries",
  ) as readonly PageDelivery[];
}

/** If the stock timeline could read the purchases, and if the shop has any. */
async function purchasingOnPage(person: Member): Promise<unknown> {
  const timeline = await timelineOnPage(person);
  return isRecord(timeline)
    ? { kind: timeline.kind, purchasing: timeline.purchasing }
    : timeline;
}

/** The slip that the order page prints. */
async function slipOnPage(
  person: Member,
  orderId: string,
): Promise<OrderPackingSlip> {
  const page = await send(
    `${controlBase(person.organisationId)}/commerce/orders/${orderId}/packing-slip`,
    person.session,
    "GET",
  );
  expect(page.status, JSON.stringify(page.body)).toBe(200);
  return parseOrderPackingSlip(page.body);
}

/** The shop lets its administrators propose a commerce change. */
async function allowProposals(
  organisationId: OrganisationId,
  owner: Member,
): Promise<void> {
  const account = await organisationDatabase(organisationId)
    .prepare(
      "SELECT integration_account_id AS id FROM commerce_merchant_binding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ id: string }>();
  if (account === null) throw new Error("No Commerce binding");
  await createRequiredGrant({
    organisationId,
    grantId: "grant_reads_commerce_propose",
    subject: { kind: "organisation_role", role: "admin" },
    target: {
      kind: "provider_resource",
      capabilityId: CAPABILITY_KEYS.commerceActionPropose,
      capabilityVersion: 1,
      integrationAccountId: account.id,
      resourceScope: "*",
    },
    now: Date.now(),
  });
  await enableCapability(
    organisationId,
    owner.session,
    CAPABILITY_KEYS.commerceActionPropose,
  );
}

/** A new price of the cookie, ten yen more, as the menu page proposes it. */
async function proposeCookiePrice(
  shop: PlanJourney,
  admin: Member,
  key: string,
): Promise<Readonly<{ nonce: string }>> {
  const { offers, products, variants } = (await shop.stock()).commerce
    .resources;
  const product = products.find(({ title }) => title === "Taro Cookie");
  const variant = variants.find(({ productId }) => productId === product?.id);
  const offer = offers.find(
    (each) =>
      each.variantId === variant?.id &&
      each.salesChannelId === "sales_channel_cafe",
  );
  if (offer === undefined) throw new Error("No cookie on the menu");
  const priced = (amountMinor: number) => ({
    price: { amountMinor, currency: offer.price.currency },
    compareAtPrice: null,
  });
  const proposed = await postCommerceAction(
    admin.organisationId,
    admin.session,
    "",
    {
      kind: "change_menu_price",
      offerId: offer.id,
      expectedOfferRevision: offer.revision,
      menuEntryId: "item_cookie",
      itemName: "Taro Cookie",
      before: priced(offer.price.amountMinor),
      after: priced(offer.price.amountMinor + 10),
    },
    `reads-price-${key}`,
  );
  expect(proposed.status, await proposed.clone().text()).toBe(200);
  return { nonce: actionNonce(await proposed.json()) };
}

/** The owner approves the change with a sign-in, and it runs. */
async function approveAndRun(
  { author: owner, organisationId }: MemoryFixture,
  nonce: string,
): Promise<void> {
  const approved = await approveCommerceAction({
    organisationId,
    userId: owner.userId,
    session: owner.session,
    nonce,
    name: "reads-price",
  });
  expect(approved.status, await approved.clone().text()).toBe(200);
  const run = await postCommerceAction(
    organisationId,
    owner.session,
    `/${nonce}/execute`,
    {},
    "reads-price-run",
  );
  expect(run.status, await run.clone().text()).toBe(200);
}

type LedgerRow = Readonly<{
  state: string;
  updated_at: number;
  expires_at: number;
}>;

/** The record of the ledger; `run_out` first moves its end into the past. */
function ledgerRow(
  { organisation }: MemoryFixture,
  nonce: string,
  move?: "run_out",
): Promise<LedgerRow> {
  return runInDurableObject(organisation, (_actor, { storage }) => {
    if (move === "run_out")
      storage.sql.exec(
        "UPDATE action_ledger SET expires_at = created_at WHERE nonce = ?",
        nonce,
      );
    return storage.sql
      .exec<LedgerRow>(
        "SELECT state, updated_at, expires_at FROM action_ledger WHERE nonce = ?",
        nonce,
      )
      .one();
  });
}

/** The flour among the stock of an answer. */
function flourOf(view: unknown, name: string) {
  return rowsOf(view, "stock")
    .filter(isRecord)
    .find((row) => row.name === name);
}

/** The number of a quantity in words, such as "8,000 g". */
function amountOf(quantity: unknown): number {
  return Number.parseFloat(String(quantity).replaceAll(",", ""));
}
