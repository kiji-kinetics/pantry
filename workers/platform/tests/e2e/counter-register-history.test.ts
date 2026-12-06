// Café › Register in a shop with a long history. An operator loads the
// Register and rings up cash sales of a cookie, marks each ready and hands
// it over, first with one past sale and then with 4,000. Each step takes
// about as long with the long history: the Register reads the merchant
// revision for each command, one order record for each sale, and the
// catalog and the menus for its screen. Before, each of these steps read the
// shop's whole snapshot from Commerce, every order, payment and fulfillment:
// 10 MB and more than 2 s for each read at 4,000 past sales.
//
// The past sales are copies of the first sale (the fixture Worker's
// `past_sales` scenario). The journey writes
// output/counter-register/history.json: the outcomes repeat for the
// same commit; the milliseconds are this run's.
import { env } from "cloudflare:workers";
import { parseEnvelope as parseCounterSaleEnvelope } from "@kiji-kinetics/control-api/portal/counter-sale";
import { expect, it } from "vitest";

import {
  COOKIE_ENTRY,
  extractRegister,
  menuLine,
  setupRegisterShop,
} from "./counter-register-support";
import { send } from "./device-fleet-support";

const PAST_SALES = 4_000;
/** Sales that each history size times. */
const ROUNDS = 3;
const STEPS = ["load", "open", "cash", "ready", "handover"] as const;

type Step = (typeof STEPS)[number];
type Times = Record<Step, number[]>;

it(
  "rings up cash sales on Café › Register as fast with 4,000 past sales as with one",
  { timeout: 300_000 },
  async () => {
    const { merchantId, locationId, base, staff } =
      await setupRegisterShop("reg-history");
    let sales = 0;

    const sell = async (times: Times) => {
      const timed = async <T>(step: Step, run: () => Promise<T>) => {
        const started = performance.now();
        const value = await run();
        times[step].push(performance.now() - started);
        return value;
      };
      const loaded = await timed("load", () =>
        send(`${base}/commerce/counter-register`, staff.session, "GET"),
      );
      expect(loaded.status, JSON.stringify(loaded.body)).toBe(200);
      expect(
        extractRegister(loaded.body)
          .menu?.sections.flatMap((section) => section.entries)
          .some((entry) => entry.menuEntryId === COOKIE_ENTRY),
      ).toBe(true);

      const checkoutId = `chk_history_${(sales += 1)}`;
      const opened = await timed("open", () =>
        send(`${base}/commerce/counter-sales`, staff.session, "POST", {
          pantryLocationId: locationId,
          checkoutId,
          tenderMode: "cash",
          lines: [menuLine(`line_${sales}`, COOKIE_ENTRY, [], 1)],
        }),
      );
      expect(opened.status, JSON.stringify(opened.body)).toBe(200);
      const rung = parseCounterSaleEnvelope(
        (
          await send(
            `${base}/commerce/counter-sales/${checkoutId}`,
            staff.session,
            "GET",
          )
        ).body,
      );
      const quote = rung.quote;
      if (quote === null) throw new Error(`${checkoutId} has no quote`);
      const paid = await timed("cash", () =>
        send(
          `${base}/commerce/counter-sales/${checkoutId}/cash`,
          staff.session,
          "POST",
          {
            checkoutRevision: quote.checkoutRevision,
            quoteDigest: quote.quoteDigest,
            cashReceived: quote.amount,
          },
        ),
      );
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
      for (const step of ["ready", "handover"] as const) {
        const done = await timed(step, () =>
          send(
            `${base}/commerce/counter-sales/${checkoutId}/${step}`,
            staff.session,
            "POST",
            {},
          ),
        );
        expect(done.status, JSON.stringify(done.body)).toBe(200);
      }
      const sale = await send(
        `${base}/commerce/counter-sales/${checkoutId}`,
        staff.session,
        "GET",
      );
      expect(sale.status).toBe(200);
      return parseCounterSaleEnvelope(sale.body);
    };
    const measure = async () => {
      const times = emptyTimes();
      const sold = [];
      for (let round = 0; round < ROUNDS; round += 1)
        sold.push(await sell(times));
      return { times, sold };
    };

    // The first sale warms the shop up and is the model of the past sales.
    const model = await sell(emptyTimes());
    if (model.orderId === null) throw new Error("The first sale has no order");
    const few = await measure();
    const seeded = await env.COMMERCE.fetch(
      `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer commerce-e2e-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "past_sales",
          orderId: model.orderId,
          count: PAST_SALES,
        }),
      },
    );
    expect(seeded.status, await seeded.clone().text()).toBe(200);
    const many = await measure();

    // Each step with 4,000 past sales takes at most twice its time with one,
    // and 100 ms more for a slow machine.
    const fewMedians = medians(few.times);
    const manyMedians = medians(many.times);
    expect(
      STEPS.filter(
        (step) => manyMedians[step] > 2 * fewMedians[step] + 100,
      ).map(
        (step) =>
          `${step}: ${Math.round(fewMedians[step])} ms, then ${Math.round(manyMedians[step])} ms`,
      ),
    ).toEqual([]);

    // Every sale ended paid and handed over.
    const served = [model, ...few.sold, ...many.sold].map((sale) => ({
      state: sale.state,
      order: sale.afterSale?.order.state ?? null,
      payment: sale.afterSale?.payment.state ?? null,
      fulfillment: sale.afterSale?.fulfillment.state ?? null,
    }));
    for (const sale of served)
      expect(sale).toEqual({
        state: "complete",
        order: "fulfilled",
        payment: "captured",
        fulfillment: "completed",
      });

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/counter-register/history.json",
      {
        method: "PUT",
        body: JSON.stringify(
          {
            pastSales: PAST_SALES,
            rounds: ROUNDS,
            served,
            medianMs: {
              oneSale: rounded(fewMedians),
              pastSales: rounded(manyMedians),
            },
          },
          null,
          2,
        ),
      },
    );
    expect(written.status).toBe(200);
  },
);

function emptyTimes(): Times {
  return { load: [], open: [], cash: [], ready: [], handover: [] };
}

function medians(times: Times): Record<Step, number> {
  const median = (values: readonly number[]) =>
    [...values].sort((left, right) => left - right)[
      Math.floor(values.length / 2)
    ] ?? 0;
  return {
    load: median(times.load),
    open: median(times.open),
    cash: median(times.cash),
    ready: median(times.ready),
    handover: median(times.handover),
  };
}

function rounded(values: Record<Step, number>): Record<Step, number> {
  return {
    load: Math.round(values.load),
    open: Math.round(values.open),
    cash: Math.round(values.cash),
    ready: Math.round(values.ready),
    handover: Math.round(values.handover),
  };
}
