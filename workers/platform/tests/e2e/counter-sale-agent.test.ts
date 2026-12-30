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
import { readOnPage } from "./read-journey-support";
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
const CODE_HOME = "counter-sale-code";
const STAFF_CHECKOUT = "checkout_counter_staff-cash-02";
const LEFT_HOME = "counter-sale-left";
const LEFT_CHECKOUT = "checkout_counter_staff-left-03";
const DONE_CHECKOUT = "checkout_counter_staff-done-04";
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

    await scriptedChat(fixture, owner, "SHORTCASH");
    expect(lastScriptedOutput(journey, "SHORTCASH")).toContain(
      "The cash is less than the total of the sale.",
    );
    expect(await waitingOperations(fixture, owner)).toEqual([]);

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

it(
  "finds a paid sale that staff rang up from the pickup code that a person says, prints its receipt again after one press, leads the cancel of that paid sale to the approval of an owner or admin, and changes nothing for a code of no sale",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const staff = await joinMember(organisationId, "counter-staff", "operator");
    const base = controlBase(organisationId);
    const { locationId } = await openRegisterCounter(
      "counter_code",
      organisationId,
      owner.userId,
    );
    await shopGatewayAdapter("reset", CODE_HOME);
    await openCounterPrinter(
      { organisationId, locationId, owner: owner.session },
      CODE_HOME,
    );

    const rung = await openSale(staff.session, organisationId, {
      pantryLocationId: locationId,
      checkoutId: STAFF_CHECKOUT,
      tenderMode: "cash",
      lines: [menuLine(COOKIE_ENTRY, [], 1)],
    });
    expect(rung.status, JSON.stringify(rung.body)).toBe(200);
    const open = saleOf(rung.body);
    expect(open.pickupCode ?? null).toBeNull();
    const cashed = await takeCash(staff.session, organisationId, open, CASH);
    expect(cashed.status, JSON.stringify(cashed.body)).toBe(200);
    const sale = saleOf(cashed.body);
    const code = sale.pickupCode ?? "";
    expect(code).toMatch(/^[A-Z]-\d{3}$/u);
    const salePath = `${base}/commerce/counter-sales/${STAFF_CHECKOUT}`;
    const saleNow = async () =>
      parseCounterSaleEnvelope(
        (await send(salePath, staff.session, "GET")).body,
      );
    const printedHere = async () =>
      String(
        (await shopGatewayAdapter("printed", CODE_HOME, { sourceKey: PRINTER }))
          .text,
      );

    const spoken = `${code.slice(0, 1).toLowerCase()} ${code.slice(2)}`;
    const noSale = code === "Q-000" ? "Q-001" : "Q-000";
    const READ = ["commerce.entity_plane.context"];
    const journey = installScriptedModel({
      FINDSALE: {
        tool: "counter_sale_read",
        args: { checkoutId: null, pickupCode: spoken },
        ask: READ,
        reads: ["order"],
      },
      FINDNOTHING: {
        tool: "counter_sale_read",
        args: { checkoutId: null, pickupCode: noSale },
        ask: READ,
        reads: ["order"],
      },
      CODEASID: {
        tool: "counter_sale_cancel",
        args: { checkoutId: code },
        ask: [TAKE],
      },
      CANCELPAID: {
        tool: "counter_sale_cancel",
        args: { checkoutId: STAFF_CHECKOUT },
        ask: [TAKE],
      },
      PRINTAGAIN: {
        tool: "counter_receipt_print",
        args: { checkoutId: STAFF_CHECKOUT, copy: "reprint", timeZone: null },
        ask: [TAKE],
      },
    });

    await scriptedChat(fixture, owner, "FINDSALE");
    const found = toolValue(lastScriptedOutput(journey, "FINDSALE"));
    expect(found).toMatchObject({
      checkoutId: STAFF_CHECKOUT,
      state: "complete",
      orderId: sale.orderId,
      pickupCode: code,
      cancelWith: "commerce_propose_action",
      olderSalesWithThisCode: [],
    });

    await scriptedChat(fixture, owner, "FINDNOTHING");
    expect(lastScriptedOutput(journey, "FINDNOTHING")).toContain(
      `No order has the pickup code ${noSale}.`,
    );

    await scriptedChat(fixture, owner, "CODEASID");
    const codeAsId = lastScriptedOutput(journey, "CODEASID");
    expect(codeAsId).toContain("The counter has no sale with that id.");
    expect(codeAsId).toContain("counter_sale_read with pickupCode");

    await scriptedChat(fixture, owner, "CANCELPAID");
    const cancelPaid = lastScriptedOutput(journey, "CANCELPAID");
    expect(cancelPaid).toContain("This sale has no card payment that waits.");
    expect(cancelPaid).toContain("cancel_order");
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect(await saleNow()).toMatchObject({
      state: "complete",
      afterSale: {
        order: { state: sale.afterSale?.order.state },
        payment: { state: "captured" },
        refundState: "none",
      },
    });

    const before = count(await printedHere(), RECEIPT_END);
    const printChat = await scriptedChat(fixture, owner, "PRINTAGAIN");
    expect(count(await printedHere(), RECEIPT_END)).toBe(before);
    const [printCard, ...otherCards] = await waitingOperations(fixture, owner);
    expect(otherCards).toEqual([]);
    expect(printCard).toMatchObject({
      operation: "counter_receipt.print",
      facts: [{ label: { en: "Order" }, after: code }, {}],
    });
    const printedJob = await allowWaitingOperation(fixture, owner, printChat);
    expect(printedJob.status, JSON.stringify(printedJob.body)).toBe(200);
    expect(printedJob.body).toMatchObject({
      outcome: { job: { task: "receipt_print", state: "done" } },
    });
    expect(count(await printedHere(), RECEIPT_END)).toBe(before + 1);

    await writeArtifact("counter-sale/agent-sale-by-pickup-code.json", {
      saleOfStaff: { state: sale.state, hasPickupCode: true },
      openSaleHadACode: false,
      readByCode: {
        asked: "(the code as a person says it: lower case, a space)",
        checkoutFound: found.checkoutId === STAFF_CHECKOUT,
        cancelWith: found.cancelWith,
      },
      codeOfNoSale: "words, no change",
      pickupCodeAsCheckoutId:
        "counter_sale_not_found, with the way to the read",
      cancelOfThePaidSale:
        "counter_sale_no_payment_open, no card, sale as before",
      receiptsAfterOnePress: 1,
    });
  },
);

it(
  "shows the agent a sale that staff rang up and did not finish, and takes its cash after one press of the person who asked",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const staff = await joinMember(organisationId, "counter-staff", "operator");
    const { locationId } = await openRegisterCounter(
      "counter_left",
      organisationId,
      owner.userId,
    );
    await shopGatewayAdapter("reset", LEFT_HOME);
    await openCounterPrinter(
      { organisationId, locationId, owner: owner.session },
      LEFT_HOME,
    );
    const ring = async (checkoutId: string) => {
      const rung = await openSale(staff.session, organisationId, {
        pantryLocationId: locationId,
        checkoutId,
        tenderMode: "cash",
        lines: [menuLine(COOKIE_ENTRY, [], 1)],
      });
      expect(rung.status, JSON.stringify(rung.body)).toBe(200);
      return saleOf(rung.body);
    };
    const unfinished = async () => {
      const read = await readOnPage(
        { organisationId, session: staff.session },
        "counter_register.read",
        { locationId: null },
      );
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      return (read.body as { view: { unfinishedSales: unknown } }).view
        .unfinishedSales;
    };

    expect(await unfinished()).toEqual({ sales: [], more: false });
    const done = await ring(DONE_CHECKOUT);
    const cashed = await takeCash(staff.session, organisationId, done, CASH);
    expect(cashed.status, JSON.stringify(cashed.body)).toBe(200);
    const left = await ring(LEFT_CHECKOUT);
    expect(left.pickupCode ?? null).toBeNull();
    const total = left.quote?.amount.amountMinor ?? 0;
    expect(total).toBeGreaterThan(0);

    // The sale that took its cash is an order now. The other one waits, and
    // it is the only sale of the list.
    const waiting = {
      sales: [
        {
          checkoutId: LEFT_CHECKOUT,
          state: "awaiting_collection",
          totalMinor: total,
          currency: "JPY",
          lines: 1,
        },
      ],
      more: false,
    };
    expect(await unfinished()).toMatchObject(waiting);

    const journey = installScriptedModel({
      READREGISTER: {
        tool: "counter_register_read",
        args: { locationId: null },
        ask: [],
      },
      TAKELEFTCASH: {
        tool: "counter_sale_cash",
        args: {
          checkoutId: LEFT_CHECKOUT,
          cashReceivedMinor: CASH,
          quoteDigest: null,
        },
        ask: [TAKE],
      },
    });
    await scriptedChat(fixture, owner, "READREGISTER");
    expect(
      toolValue(lastScriptedOutput(journey, "READREGISTER")),
    ).toMatchObject({ unfinishedSales: waiting });

    const cashChat = await scriptedChat(fixture, owner, "TAKELEFTCASH");
    const [cashCard, ...otherCards] = await waitingOperations(fixture, owner);
    expect(otherCards).toEqual([]);
    expect(cashCard).toMatchObject({
      operation: "counter_sale.cash",
      facts: [
        { label: { en: "Total" }, after: yen(total) },
        { label: { en: "Cash received" }, after: yen(CASH) },
        { label: { en: "Change" }, after: yen(CASH - total) },
      ],
    });
    expect(await unfinished()).toMatchObject(waiting);
    const paid = await allowWaitingOperation(fixture, owner, cashChat);
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(saleOf(paid.body)).toMatchObject({
      checkoutId: LEFT_CHECKOUT,
      state: "complete",
    });
    expect(await unfinished()).toEqual({ sales: [], more: false });

    // The agent wants the state of the step after its card. The read of a
    // commerce proposal does not have it and names the read that does, and
    // the activity gives the line of the step from the id of its decision.
    const decisionId = cashCard?.id ?? "";
    const reads = installScriptedModel({
      READASACTION: {
        tool: "commerce_action_read",
        args: { actionId: decisionId },
        ask: [],
      },
      READSTEP: {
        tool: "activity_read",
        args: {
          scope: "mine",
          status: null,
          id: decisionId,
          subjectType: null,
          subjectId: null,
          personId: null,
          since: null,
          until: null,
          limit: null,
        },
        ask: [],
      },
    });
    await scriptedChat(fixture, owner, "READASACTION");
    const wrongRead = lastScriptedOutput(reads, "READASACTION");
    expect(wrongRead).toContain("not of a commerce proposal");
    expect(wrongRead).toContain("Call activity_read with this id");
    await scriptedChat(fixture, owner, "READSTEP");
    expect(toolValue(lastScriptedOutput(reads, "READSTEP"))).toMatchObject({
      lines: [
        {
          operation: "counter_sale.cash",
          status: "done",
          reference: { kind: "decision", id: decisionId },
        },
      ],
    });

    await writeArtifact("counter-sale/agent-unfinished-sale.json", {
      salesOfStaff: { paid: DONE_CHECKOUT, left: LEFT_CHECKOUT },
      listBeforeTheCash: waiting,
      listWhileTheCardWaits: "the same",
      listAfterOnePress: [],
      stateOfTheStepFromItsDecisionId: "activity_read: done",
      commerceActionReadWithThatId: "words that name activity_read",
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

function yen(minor: number): string {
  return `¥${minor.toLocaleString("en-US")}`;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
