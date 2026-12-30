import { expect, it } from "vitest";

import type { CommerceDatabase } from "../src/database.ts";
import { refreshCommerceRelationshipRelation } from "../src/entity-plane/commerce-relationship-relation.ts";
import { initializeCommerceSchema } from "../src/schema.ts";
import {
  Buyer,
  NOW,
  catalogLine,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { copyPastSales } from "./fixture-worker/journeys/past-sales-fixture.ts";
import {
  RegisterDesk,
  publishMenuRegister,
  type RegisterSale,
} from "./register-desk.ts";

const COOKIE = "menu_entry_matcha_cookie";
const SENCHA = "variant_tea_small_sencha";
const PAST_SALES = 4_000;
const ROUNDS = 3;
const START = Date.parse(NOW);

type Step =
  | "readRevision"
  | "readCatalog"
  | "ring"
  | "payCash"
  | "ready"
  | "complete"
  | "quoteOnline"
  | "payOnline"
  | "readyOnline"
  | "completeOnline";

type Times = Record<Step, number[]>;

it(
  "rings up a sale and takes an online order as fast with 4,000 past sales as with a few",
  { timeout: 300_000 },
  async () => {
    let clock = START;
    const now = () => new Date(clock).toISOString();
    const backend = await startBackend({ now });
    try {
      const { admin, database } = backend;
      const desk = new RegisterDesk(admin, "register");
      await publishMenuRegister(admin, {
        expectedRevision: null,
        cashEnabled: true,
        publishedAt: now(),
      });
      await desk.createTea();

      const tick = () => {
        clock += 60_000;
      };
      const timed = async <T>(
        times: Times,
        step: Step,
        run: () => Promise<T>,
      ): Promise<T> => {
        tick();
        const started = performance.now();
        const value = await run();
        times[step].push(performance.now() - started);
        return value;
      };
      const registerSales: RegisterSale[] = [];
      const onlineOrders: string[] = [];
      const serve = async (times: Times, round: string): Promise<void> => {
        await timed(times, "readRevision", () =>
          required(admin.readMerchantRevision(merchantId)),
        );
        const catalog = await timed(times, "readCatalog", () =>
          required(admin.readMerchantCatalog(merchantId)),
        );
        expect(catalog.resources.variants.length).toBeGreaterThan(0);
        expect(Object.keys(catalog.resources)).not.toContain("orders");
        const sale = await timed(times, "ring", () => desk.ring(COOKIE, 1));
        await timed(times, "payCash", () => desk.payCash(sale));
        await timed(times, "ready", () => desk.ready(sale.orderId));
        await timed(times, "complete", () => desk.complete(sale.orderId));
        registerSales.push(sale);
        const buyer = await Buyer.start(backend.buyer, `online_${round}`);
        const quoted = await timed(times, "quoteOnline", () =>
          buyer.tryQuote([catalogLine(SENCHA)]),
        );
        if (quoted.kind !== "quoted") throw new Error("No online quote");
        const orderId = await timed(times, "payOnline", () =>
          buyer.pay(quoted.checkout),
        );
        await timed(times, "readyOnline", () => desk.ready(orderId));
        await timed(times, "completeOnline", () => desk.complete(orderId));
        onlineOrders.push(orderId);
      };
      const measure = async (label: string) => {
        const times = emptyTimes();
        for (let round = 1; round <= ROUNDS; round += 1)
          await serve(times, `${label}_${round}`);
        return times;
      };

      await serve(emptyTimes(), "warm");
      const few = await measure("few");
      const startWithFew = timeStart(database, now());

      const model = registerSales[0];
      if (model === undefined) throw new Error("No model sale");
      const pastTimes = Array.from({ length: PAST_SALES }, (_, index) =>
        new Date(START - (PAST_SALES - index) * 60_000).toISOString(),
      );
      copyPastSales(database, merchantId, model.orderId, pastTimes);
      const many = await measure("many");
      const startWithMany = timeStart(database, now());

      const medians = (times: Times) =>
        Object.fromEntries(
          Object.entries(times).map(([step, values]) => [step, median(values)]),
        ) as Record<Step, number>;
      const fewMedians = medians(few);
      const manyMedians = medians(many);
      const slower = (few: number, many: number) => many > 2 * few + 25;
      const slowSteps = (Object.keys(fewMedians) as Step[])
        .filter((step) => slower(fewMedians[step], manyMedians[step]))
        .map(
          (step) =>
            `${step}: ${Math.round(fewMedians[step])} ms, then ${Math.round(manyMedians[step])} ms`,
        );
      if (slower(startWithFew, startWithMany))
        slowSteps.push(
          `start: ${Math.round(startWithFew)} ms, then ${Math.round(startWithMany)} ms`,
        );
      expect(slowSteps).toEqual([]);

      const outcome = async (orderId: string) => {
        const record = await desk.record(orderId);
        return {
          orderId,
          order: record.order.lifecycle.state,
          payments: record.payments.map((payment) => payment.lifecycle.state),
          fulfillments: record.fulfillments.map(
            (fulfillment) => fulfillment.lifecycle.state,
          ),
        };
      };
      const served = [
        ...(await Promise.all(
          registerSales.map((sale) => outcome(sale.orderId)),
        )),
        ...(await Promise.all(onlineOrders.map(outcome))),
      ];
      expect(served).toHaveLength(2 * (2 * ROUNDS + 1));
      for (const order of served)
        expect(order).toEqual({
          orderId: order.orderId,
          order: "fulfilled",
          payments: ["captured"],
          fulfillments: ["completed"],
        });

      const kept = relationRows(database);
      refreshCommerceRelationshipRelation(database, merchantId);
      expect(relationRows(database)).toEqual(kept);

      writeEvidence("REGISTER_HISTORY_ARTIFACT_DIR", "register-history-cost", {
        pastSales: PAST_SALES,
        rounds: ROUNDS,
        served,
        relationships: kept.length,
      } satisfies Evidence);
      writeEvidence(
        "REGISTER_HISTORY_ARTIFACT_DIR",
        "register-history-cost-times",
        {
          fewSalesMedianMs: rounded(fewMedians),
          pastSalesMedianMs: rounded(manyMedians),
          startMs: {
            fewSales: Math.round(startWithFew),
            pastSales: Math.round(startWithMany),
          },
        } satisfies Evidence,
      );
    } finally {
      backend.close();
    }
  },
);

function emptyTimes(): Times {
  return {
    readRevision: [],
    readCatalog: [],
    ring: [],
    payCash: [],
    ready: [],
    complete: [],
    quoteOnline: [],
    payOnline: [],
    readyOnline: [],
    completeOnline: [],
  };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function rounded(values: Record<Step, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(values).map(([step, ms]) => [step, Math.round(ms)]),
  );
}

function timeStart(database: CommerceDatabase, now: string): number {
  const started = performance.now();
  initializeCommerceSchema(database, now);
  return performance.now() - started;
}

function relationRows(database: CommerceDatabase): readonly unknown[] {
  return database
    .prepare(
      `SELECT * FROM commerce_relationship_relation
       WHERE merchant_id = ?
       ORDER BY relationship_origin, relationship_id`,
    )
    .all<Record<string, unknown>>(merchantId);
}
