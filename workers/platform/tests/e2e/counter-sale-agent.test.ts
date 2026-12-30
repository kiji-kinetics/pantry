// A sale at the counter that Sous Chef takes for a person (FND-12, CAFE-01).
// The owner asks the Portal chat to ring up two cookies and to take 2,000
// yen in cash. Each step waits on one card of the person who asked: no sale
// opens, no drawer opens and no paper prints before her press. The total, the
// change and the drawer agree. A second answer to a card, a second request
// for the same cash and a second press of the Register make one sale and
// open the drawer one time. Cash that is less than the total gets words and
// no card. A viewer opens no sale. An operator starts no cash refund and
// allows none: the refund waits for an owner or an admin, and the drawer
// then opens for it one time.
//
// The gateway is the installed shop gateway of the journey (the
// `shop-gateway` adapter), whose simulated printer decides what prints and
// what opens. The journey writes output/counter-sale/agent-cash-sale.json.
import { expect, it } from "vitest";
import {
  newConversationId,
  parseCounterSaleReceipt,
} from "@kiji-kinetics/control-api";
import { parseEnvelope as parseCounterSaleEnvelope } from "@kiji-kinetics/control-api/portal/counter-sale";

import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import { openCounterPrinter } from "./counter-printer-support";
import {
  COOKIE_ENTRY,
  counterStep,
  extractRegister,
  menuLine,
  openRegisterCounter,
  openSale,
  saleOf,
  takeCash,
} from "./counter-register-support";
import { controlBase, send } from "./device-fleet-support";
import { shopGatewayAdapter } from "./gateway-relay-support";
import { installMemoryFixture, joinMember, post } from "./memory-support";
import {
  agentKnowsTheEnd,
  allowWaitingOperation,
  decideOperation,
  waitingOperations,
} from "./operation-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const HOME = "counter-sale-agent";
const PRINTER = "printer-1";
const RECEIPT_END = "- - - - cut - - - -";
const DRAWER_OPENED = "[ cash drawer opened ]";
const CHECKOUT = "checkout_counter_souschef-cash-01";
const CASH = 2_000;

const TAKE = "commerce.counter_sale.take";

it(
  "lets the agent ring up a sale and take its cash only after a press of the person who asked, makes one sale and opens the drawer one time for repeated requests, gives words and no card for cash that is too little, and keeps a cash refund for an owner or an admin",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "counter-staff", "operator");
    const base = controlBase(organisationId);
    const salePath = `${base}/commerce/counter-sales/${CHECKOUT}`;

    // 1. The café has a cash counter with a receipt printer and a drawer.
    const { locationId } = await openRegisterCounter(
      "counter_agent",
      organisationId,
      owner.userId,
    );
    await shopGatewayAdapter("reset", HOME);
    await openCounterPrinter(
      { organisationId, locationId, owner: owner.session },
      HOME,
    );
    const register = extractRegister(
      (await send(`${base}/commerce/counter-register`, staff.session, "GET"))
        .body,
    );
    const cookie = register.menu?.sections
      .flatMap((section) => section.entries)
      .find((entry) => entry.menuEntryId === COOKIE_ENTRY);
    if (cookie === undefined) throw new Error("The Register has no cookie");
    const total = 2 * cookie.unitPrice.amountMinor;

    const cash = (cashReceivedMinor: number) => ({
      tool: "counter_sale_cash",
      args: { checkoutId: CHECKOUT, cashReceivedMinor, quoteDigest: null },
      ask: [TAKE],
    });
    const journey = installScriptedModel({
      // The agent names the item as the menu read gives it: by its variant.
      OPENSALE: {
        tool: "counter_sale_open",
        args: {
          pantryLocationId: null,
          checkoutId: CHECKOUT,
          tender: "cash",
          lines: [
            { kind: "catalog", variantId: cookie.variantId, quantity: 2 },
          ],
        },
        ask: [TAKE],
      },
      SHORTCASH: cash(total - 1),
      TAKECASH: cash(CASH),
      PRINTRECEIPT: {
        tool: "counter_receipt_print",
        args: { checkoutId: CHECKOUT, copy: "original", timeZone: null },
        ask: [TAKE],
      },
      REFUNDCASH: {
        tool: "counter_sale_manual_cash_refund",
        args: { checkoutId: CHECKOUT },
        ask: ["commerce.counter_sale.refund"],
      },
    });
    const saleNow = async () =>
      parseCounterSaleEnvelope(
        (await send(salePath, staff.session, "GET")).body,
      );

    // 2. The owner asks for the sale. The card names the items and the way to
    //    pay; the agent's answer holds no title. Nothing opens before her
    //    press, and the operator, who did not ask, has no card.
    const openChat = await scriptedChat(fixture, owner, "OPENSALE");
    expect(toolValue(lastScriptedOutput(journey, "OPENSALE"))).toMatchObject({
      kind: "operation_staged",
      operation: "counter_sale.open",
      waitsFor: "the person who asked",
    });
    expect((await send(salePath, staff.session, "GET")).status).toBe(404);
    const [openCard, ...otherCards] = await waitingOperations(fixture, owner);
    expect(otherCards).toEqual([]);
    expect(openCard).toMatchObject({
      operation: "counter_sale.open",
      level: 2,
      facts: [
        {
          label: { en: "Items" },
          before: null,
          after: `2 × ${cookie.title}`,
          written: true,
        },
        { label: { en: "Payment" }, before: null, after: { en: "cash" } },
      ],
    });
    expect(await waitingOperations(fixture, staff)).toEqual([]);
    const opened = await allowWaitingOperation(fixture, owner, openChat);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const rung = saleOf(opened.body);
    expect(rung).toMatchObject({
      checkoutId: CHECKOUT,
      pantryLocationId: locationId,
      state: "awaiting_collection",
      quote: { lineCount: 1, amount: { amountMinor: total, currency: "JPY" } },
    });

    // 3. Cash that is less than the total: words, and no card.
    await scriptedChat(fixture, owner, "SHORTCASH");
    expect(lastScriptedOutput(journey, "SHORTCASH")).toContain(
      "The cash is less than the total of the sale.",
    );
    expect(await waitingOperations(fixture, owner)).toEqual([]);

    // 4. The owner says that the customer gave 2,000 yen. The card has the
    //    total, the cash and the change. A second request in the same chat
    //    gets the same card. Until her press the sale waits and the drawer
    //    stays shut.
    const cashChat = await scriptedChat(fixture, owner, "TAKECASH");
    await scriptedChat(fixture, owner, "TAKECASH", undefined, cashChat);
    const [cashCard, ...otherCashCards] = await waitingOperations(
      fixture,
      owner,
    );
    expect(otherCashCards).toEqual([]);
    expect(cashCard).toMatchObject({
      operation: "counter_sale.cash",
      level: 2,
      facts: [
        { label: { en: "Total" }, after: yen(total) },
        { label: { en: "Cash received" }, after: yen(CASH) },
        { label: { en: "Change" }, after: yen(CASH - total) },
      ],
    });
    expect((await saleNow()).state).toBe("awaiting_collection");
    expect(count(await printed(), DRAWER_OPENED)).toBe(0);
    const paid = await allowWaitingOperation(fixture, owner, cashChat);
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    const sale = saleOf(paid.body);
    expect(sale).toMatchObject({
      state: "complete",
      manualTender: {
        cashReceivedMinor: CASH,
        changeDueMinor: CASH - total,
        currency: "JPY",
      },
      afterSale: { payment: { state: "captured" }, refundState: "none" },
    });
    expect(paid.body).toMatchObject({
      outcome: { drawer: { task: "cash_drawer_kick", state: "done" } },
    });
    expect(count(await printed(), DRAWER_OPENED)).toBe(1);

    // 5. One sale. A second answer to the card finds nothing that waits. A
    //    new request for the same cash gets words and no card. A press of
    //    the Register for the same total answers the same order. The drawer
    //    opened one time, and the Register lists one order.
    if (cashCard === undefined) throw new Error("No card waited");
    const allowedAgain = await decideOperation(
      fixture,
      owner,
      cashCard,
      "allow",
    );
    expect(allowedAgain.status).not.toBe(200);
    await scriptedChat(fixture, owner, "TAKECASH");
    expect(lastScriptedOutput(journey, "TAKECASH")).toContain(
      "This sale is paid already.",
    );
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    const pressed = await takeCash(staff.session, organisationId, rung, CASH);
    expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
    expect(saleOf(pressed.body).orderId).toBe(sale.orderId);
    expect(count(await printed(), DRAWER_OPENED)).toBe(1);
    const orders = extractRegister(
      (await send(`${base}/commerce/counter-register`, staff.session, "GET"))
        .body,
    ).openOrders;
    expect(orders.map((order) => [order.orderId, order.code])).toEqual([
      [sale.orderId, sale.pickupCode],
    ]);

    // 6. The receipt prints after a press too, with the figures of the sale.
    const printChat = await scriptedChat(fixture, owner, "PRINTRECEIPT");
    expect(count(await printed(), RECEIPT_END)).toBe(0);
    const [printCard] = await waitingOperations(fixture, owner);
    expect(printCard).toMatchObject({
      operation: "counter_receipt.print",
      facts: [
        { label: { en: "Order" }, after: sale.pickupCode },
        { label: { en: "Receipt" }, after: { en: "first copy" } },
      ],
    });
    const printedJob = await allowWaitingOperation(fixture, owner, printChat);
    expect(printedJob.body).toMatchObject({
      outcome: { job: { task: "receipt_print", state: "done" } },
    });
    const paper = await printed();
    expect(count(paper, RECEIPT_END)).toBe(1);
    expect(paper).toMatch(
      new RegExp(`お釣り +${escaped(yen(CASH - total))}`, "u"),
    );
    const receipt = parseCounterSaleReceipt(
      (await send(`${salePath}/receipt`, staff.session, "GET")).body,
    );
    expect(
      receipt?.jobs.map(({ task, state }) => [task, state]).sort(),
    ).toEqual([
      ["cash_drawer_kick", "done"],
      ["receipt_print", "done"],
    ]);

    // 7. A person without the right. A viewer's message does not reach the
    //    agent, and a viewer's own request opens no sale. The page refuses
    //    the cash refund of an operator: nothing is refunded, and no card
    //    waits for anybody.
    const viewerChat = await post(viewer, fixture.paths.chat, {
      kind: "message",
      conversationId: newConversationId(),
      requestId: "request_viewer_counter",
      model: fixture.route.model,
      text: "OPENSALE now.",
      browserContext: { kind: "unavailable" },
    });
    expect(await viewerChat.json()).toMatchObject({
      error: "organisation_role_insufficient",
    });
    const viewerSale = await openSale(viewer.session, organisationId, {
      pantryLocationId: locationId,
      checkoutId: "checkout_counter_viewer-01",
      tenderMode: "cash",
      lines: [menuLine(COOKIE_ENTRY, [], 1)],
    });
    expect(viewerSale.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    const operatorRefund = await counterStep(
      staff.session,
      organisationId,
      "counter_sale.manual_cash_refund",
      { checkoutId: CHECKOUT },
    );
    expect(operatorRefund.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    for (const person of [owner, admin, staff])
      expect(await waitingOperations(fixture, person)).toEqual([]);
    expect((await saleNow()).afterSale?.refundState).toBe("none");

    // 8. The owner asks for the refund in cash. Each owner and admin sees
    //    the card. The operator cannot allow it. The admin allows it: the
    //    sale is refunded one time, and the drawer opens for it one time.
    const refundChat = await scriptedChat(fixture, owner, "REFUNDCASH");
    expect(toolValue(lastScriptedOutput(journey, "REFUNDCASH"))).toMatchObject({
      kind: "operation_staged",
      operation: "counter_sale.manual_cash_refund",
    });
    const [refundCard] = await waitingOperations(fixture, admin);
    expect(refundCard).toMatchObject({
      operation: "counter_sale.manual_cash_refund",
      level: 3,
      facts: [
        { label: { en: "Order" }, after: sale.pickupCode },
        { label: { en: "Refund in cash" }, after: yen(total) },
      ],
    });
    expect(await waitingOperations(fixture, staff)).toEqual([]);
    if (refundCard === undefined) throw new Error("No card waited");
    expect(
      (await decideOperation(fixture, staff, refundCard, "allow")).status,
    ).not.toBe(200);
    expect((await saleNow()).afterSale?.refundState).toBe("none");
    expect(count(await printed(), DRAWER_OPENED)).toBe(1);
    const refunded = await decideOperation(fixture, admin, refundCard, "allow");
    expect(refunded.status, JSON.stringify(refunded.body)).toBe(200);
    await agentKnowsTheEnd(owner, refundChat);
    expect(saleOf(refunded.body).afterSale?.refundState).toBe("completed");
    expect(count(await printed(), DRAWER_OPENED)).toBe(2);
    await scriptedChat(fixture, owner, "REFUNDCASH");
    expect(lastScriptedOutput(journey, "REFUNDCASH")).toContain(
      "This sale is refunded already.",
    );
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    expect(count(await printed(), DRAWER_OPENED)).toBe(2);

    await writeArtifact("counter-sale/agent-cash-sale.json", {
      sale: {
        lines: `2 × ${cookie.title}`,
        totalMinor: total,
        cashReceivedMinor: CASH,
        changeDueMinor: CASH - total,
        state: sale.state,
      },
      cards: {
        open: openCard?.facts,
        cash: cashCard.facts,
        print: printCard?.facts.map(({ label, after }) => [
          label.en,
          typeof after === "string" ? "(the pickup code)" : after,
        ]),
        refund: { level: refundCard.level },
      },
      beforeThePress: { sale: 404, drawerOpened: 0, receipts: 0 },
      repeatedRequests: {
        secondAnswerToTheCard: allowedAgain.status,
        secondRequestOfTheAgent: "counter_sale_paid",
        pressOfTheRegister: "the same order",
        drawerOpenedForTheSale: 1,
      },
      shortCash: "counter_cash_short, no card",
      withoutTheRight: {
        viewerChat: "organisation_role_insufficient",
        viewerPage: viewerSale.status,
        operatorRefund: operatorRefund.status,
      },
      refund: { state: "completed", drawerOpened: 2 },
      followUps: journey.followUps.length,
    });
  },
);

async function printed(): Promise<string> {
  const answer = await shopGatewayAdapter("printed", HOME, {
    sourceKey: PRINTER,
  });
  return String(answer.text);
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** An amount as a card shows it. */
function yen(minor: number): string {
  return `¥${minor.toLocaleString("en-US")}`;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
