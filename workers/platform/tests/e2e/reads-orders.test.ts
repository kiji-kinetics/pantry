// An agent finds an order from what staff say (FND-12 `orders.read`). An
// afternoon at the counter of a pâtisserie:
//
// 1. A buyer orders a milk tea and two cookies online, and collects them.
//    Later the buyer comes back: one cookie was broken. Staff know only the
//    code on the buyer's screen. The agent finds the order with one read, and
//    has the lines with their ids and the most that each one gives back.
// 2. The same order answers on the Orders page with the code in the search
//    field, by its id, and among the newest orders. A viewer gets nothing.
// 3. After two thousand more sales, two orders share one code. The answer holds
//    both, the newest first, so that the agent asks which one it is.
//
// Only the model answers from a script. The artifact is
// `output/plan-200/reads-orders.json`.
import { expect, it } from "vitest";
import { commercePickupCode } from "@kiji-kinetics/commerce-client";
import {
  parseOrderPackingSlip,
  parseOrderPaymentsView,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import {
  commerceScenario,
  handOverOrder,
  placePickupOrder,
  required,
} from "./cafe-order-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  keepAnswers,
  openReadShop,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";

/**
 * The sales of the days before: enough that two of them share a code. The
 * ids of the copies differ only in a number at their end, and the code is a
 * sum over the characters, so the first pair comes after 2,000 copies.
 */
const PAST_SALES = 2_100;
const BUYER = "mika-private@example.test";

it(
  "finds an order from the code that staff say, with what a refund needs, also when two orders share the code",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "orders-staff", "operator");
    const shop = await openReadShop(owner);
    const agent = new ReadAgent();
    agent.listen();
    const menuLine = (menuEntryId: string, quantity: number) => ({
      kind: "menu" as const,
      menuId: "menu_cafe_main",
      menuEntryId,
      modifierOptionIds: [],
      quantity,
    });

    // 1. The buyer collects a milk tea and two cookies. A second order waits.
    const collected = await placePickupOrder(
      shop.merchantId,
      CAFE_STOREFRONT_ID,
      [menuLine("item_taro", 1), menuLine("item_cookie", 2)],
      { key: "orders-collected", email: BUYER },
    );
    await handOverOrder(owner, fixture.paths.organisation, collected.orderId);
    const waiting = await placePickupOrder(
      shop.merchantId,
      CAFE_STOREFRONT_ID,
      [menuLine("item_cookie", 1)],
      { key: "orders-waiting", email: BUYER },
    );
    const code = commercePickupCode(collected.orderId);
    const page = await orderOnPage(staff, collected.orderId);
    const engine = await required(
      shop.native.readOrderRecord(shop.merchantId, collected.orderId),
    );

    // 2. Staff say the code as they read it, in small letters and with no
    //    hyphen. One read gives the order that was collected, as the Orders
    //    page has it, and what a refund of a line needs.
    const found = await agent.ask(fixture, admin, {
      question: `A customer came back with ticket ${code}: one cookie was broken. What did they buy?`,
      tool: "orders_read",
      input: { search: code.toLowerCase().replace("-", "") },
    });
    expect(found.found.slice(0, 3)).toContain("orders_read");
    expect(found.answer).toMatchObject({
      searchedCode: code,
      orders: [
        {
          orderId: collected.orderId,
          code: page.slip.code,
          revision: page.payments.orderRevision,
          state: "fulfilled",
          channel: "online",
          handover: { parts: [{ kind: "pickup", state: "completed" }] },
          totals: {
            totalMinor: page.slip.totals?.total.amountMinor,
            taxMinor: page.slip.totals?.tax.amountMinor,
            currency: "JPY",
          },
          payment: {
            refundableMinor: page.payments.payments[0]?.amount.amountMinor,
            payments: page.payments.payments.map((payment) => ({
              state: payment.state,
              amountMinor: payment.amount.amountMinor,
              refundedMinor: 0,
            })),
          },
          lines: engine.order.lineItems.map((line, index) => ({
            orderLineId: line.id,
            title: page.slip.lines[index]?.title,
            quantity: page.slip.lines[index]?.quantity,
          })),
          more: false,
        },
      ],
      more: false,
    });
    const [order] = rowsOf(found.answer, "orders").filter(isRecord);
    const lines = rowsOf(order, "lines").filter(isRecord);
    expect(lines.map(({ title }) => title)).toEqual([
      "Taro Milk Tea",
      "Taro Cookie",
    ]);
    // A refund of each whole line gives back what the buyer paid: the rule
    // of a whole refund, which returns the payment and nothing more.
    expect(
      lines.reduce((sum, line) => sum + Number(line.refundableMinor), 0) +
        Number(page.slip.totals?.shipping.amountMinor),
    ).toBe(page.payments.payments[0]?.amount.amountMinor);
    expect(found.text).not.toContain("mika-private");

    // 3. The Orders page with the code in its search field shows the same
    //    order at once, before the agent calls another tool.
    const onPage = await agent.ask(fixture, admin, {
      question: `I look at ${code} on the Orders page. Was it collected?`,
      tool: "orders_read",
      input: { search: code },
      page: { page: "orders", filter: code },
    });
    const shown = rowsOf(onPage.page, "answers")
      .filter(isRecord)
      .find((answer) => answer.tool === "orders_read");
    expect(shown?.view).toEqual(found.answer);
    expect(onPage.answer).toEqual(found.answer);

    // 4. The order that waits answers by its id. With no search, the newest
    //    order is first. Staff read it on the page route as the agent does.
    const byId = await readOnPage(staff, "orders.read", {
      search: waiting.orderId,
    });
    expect(byId.body).toMatchObject({
      view: {
        searchedCode: null,
        orders: [
          {
            orderId: waiting.orderId,
            state: "fulfillment_pending",
            handover: { parts: [{ kind: "pickup" }] },
            lines: [{ title: "Taro Cookie", quantity: 1 }],
          },
        ],
        more: false,
      },
    });
    const newest = await readOnPage(staff, "orders.read", { search: null });
    expect(orderIds(viewOf(newest.body))).toEqual([
      waiting.orderId,
      collected.orderId,
    ]);

    // 5. A viewer gets nothing of an order. A code that no order has and an
    //    id that the shop does not have are both missing.
    const closed = await readOnPage(viewer, "orders.read", { search: code });
    expect(closed.status).toBe(403);
    expect(JSON.stringify(closed.body)).not.toContain(collected.orderId);
    const unused = unusedCode([collected.orderId, waiting.orderId]);
    const noCode = await readOnPage(staff, "orders.read", { search: unused });
    expect(noCode.status, JSON.stringify(noCode.body)).toBe(404);
    expect(
      (await readOnPage(staff, "orders.read", { search: "order_nobody_made" }))
        .status,
    ).toBe(404);

    // 6. Two thousand sales later, two orders share one code. The answer holds
    //    both, the newest first, and each one has its own time.
    await commerceScenario(shop.merchantId, "past_sales", {
      orderId: collected.orderId,
      count: PAST_SALES,
    });
    const twins = sharedCode(collected.orderId, waiting.orderId);
    const both = await agent.ask(fixture, admin, {
      question: `Refund 300 yen of order ${twins.code}: one financier was broken`,
      tool: "orders_read",
      input: { search: twins.code },
    });
    expect(both.found.slice(0, 3)).toContain("orders_read");
    expect(orderIds(both.answer)).toEqual(twins.orderIds);
    const times = rowsOf(both.answer, "orders")
      .filter(isRecord)
      .map(({ placedAt }) => Date.parse(String(placedAt)));
    expect(times).toEqual([...times].sort((left, right) => right - left));
    expect(new Set(times).size).toBe(times.length);
    expect(both.answer).toMatchObject({ searchedCode: twins.code });
    // The first order is still found by its code among all the sales.
    const later = await readOnPage(staff, "orders.read", { search: code });
    expect(orderIds(viewOf(later.body))).toContain(collected.orderId);
    // The newest orders are a bounded list, and the answer says that the
    // shop has more.
    const many = await readOnPage(staff, "orders.read", { search: null });
    expect(viewOf(many.body)).toMatchObject({ more: true });
    expect(orderIds(viewOf(many.body))).toHaveLength(10);

    await keepAnswers("reads-orders", {
      asked: { code, twins },
      found: found.answer,
      onPage: shown,
      byId: viewOf(byId.body),
      both: both.answer,
      refusedViewer: closed,
      missing: { code: unused, answer: noCode },
    });
  },
);

function viewOf(body: unknown): unknown {
  return isRecord(body) ? body.view : null;
}

function orderIds(view: unknown): readonly string[] {
  return rowsOf(view, "orders")
    .filter(isRecord)
    .map(({ orderId }) => String(orderId));
}

/** The order as the Orders page has it: its slip and its payments. */
async function orderOnPage(person: Member, orderId: string) {
  const base = `${controlBase(person.organisationId)}/commerce/orders/${orderId}`;
  const [slip, payments] = await Promise.all(
    ["packing-slip", "payments"].map((part) =>
      send(`${base}/${part}`, person.session, "GET"),
    ),
  );
  expect(slip?.status, JSON.stringify(slip?.body)).toBe(200);
  expect(payments?.status, JSON.stringify(payments?.body)).toBe(200);
  return {
    slip: parseOrderPackingSlip(slip?.body),
    payments: parseOrderPaymentsView(payments?.body),
  };
}

/** The ids of the past sales that the fixture made from one sale. */
function pastSaleIds(orderId: string): readonly string[] {
  return Array.from(
    { length: PAST_SALES },
    (_, index) => `${orderId}_past_${String(index + 1)}`,
  );
}

/** A code that two or more of the past sales share, with them newest first. */
function sharedCode(
  orderId: string,
  otherOrderId: string,
): Readonly<{ code: string; orderIds: readonly string[] }> {
  const byCode = new Map<string, string[]>();
  // The last sale is the newest one.
  for (const id of pastSaleIds(orderId).toReversed())
    byCode.set(commercePickupCode(id), [
      ...(byCode.get(commercePickupCode(id)) ?? []),
      id,
    ]);
  const real = new Set([orderId, otherOrderId].map(commercePickupCode));
  for (const [code, orderIds] of byCode)
    if (orderIds.length > 1 && !real.has(code)) return { code, orderIds };
  throw new Error("No two past sales share a code");
}

/** A code that none of these orders has. */
function unusedCode(orderIds: readonly string[]): string {
  const used = new Set(orderIds.map(commercePickupCode));
  for (let digits = 0; digits < 1_000; digits += 1) {
    const code = `Q-${String(digits).padStart(3, "0")}`;
    if (!used.has(code)) return code;
  }
  throw new Error("Each code is in use");
}
