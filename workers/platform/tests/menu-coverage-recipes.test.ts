import { describe, expect, it } from "vitest";
import {
  importScenario,
  lowerWorkflowDocument,
  parseWorkflowDocument,
} from "@kiji-kinetics/bakery-workflow";
import {
  admitScenario,
  advanceRun,
  authoredId,
  runResults,
  startRun,
} from "@kiji-kinetics/production-simulation";
import {
  compileFruitPastryRecipe,
  FRUIT_PASTRY_TYPES,
  fruitPastryRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/fruit-pastry";
import {
  compileTeaLatteRecipe,
  TEA_LATTE_VARIETIES,
  teaLatteRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/tea-latte";
import {
  prepareFruitPastryRecipe,
  prepareTeaLatteRecipe,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";

const IDENTITY = {
  runId: authoredId("run", "menu-coverage-test"),
  executionId: authoredId("execution", "menu-coverage-test"),
  hostSession: authoredId("host-session", "menu-coverage-test"),
  bundle: null,
  parent: null,
} as const;

describe("menu coverage simulator recipes", () => {
  it.each(TEA_LATTE_VARIETIES)(
    "compiles, round-trips and completes %s latte",
    async (variety) => {
      const input = teaLatteRecipeInput(variety);
      const prepared = await prepareTeaLatteRecipe(input);
      expect(prepared.ok).toBe(true);
      if (!prepared.ok) return;

      const doc = importScenario(prepared.value.scenario, {
        title: prepared.value.name,
        recipe: `${variety}-latte`,
      });
      const parsed = parseWorkflowDocument(JSON.parse(JSON.stringify(doc)));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(lowerWorkflowDocument(parsed.value).id).toBe(
        prepared.value.scenario.id,
      );

      const admitted = await admitScenario(prepared.value.scenario);
      expect(admitted.ok).toBe(true);
      if (!admitted.ok) return;
      const started = startRun(admitted.value, IDENTITY, []);
      expect(started.ok).toBe(true);
      if (!started.ok) return;
      const ended = advanceRun(started.value, started.value.position.horizon);
      expect(ended.status.kind).toBe("completed");

      const report = runResults(ended, {
        after: null,
        through: ended.position.time,
      });
      expect(report.ordersCompleted).toBe(input.orders);
      const finalOut = report.reported.find((r) => r.role === "final-output");
      expect(finalOut?.amount).toBe(input.orders);
      for (const stock of report.stock) expect(stock.remaining).toBe(0);
    },
  );

  it.each(FRUIT_PASTRY_TYPES)(
    "compiles, round-trips and completes %s pastry across single and multi-tray batches",
    async (fruit) => {
      for (const trays of [1, 2, 4]) {
        const input = { ...fruitPastryRecipeInput(fruit), trays };
        const prepared = await prepareFruitPastryRecipe(input);
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;

        const doc = importScenario(prepared.value.scenario, {
          title: prepared.value.name,
          recipe: `${fruit}-pastry`,
        });
        const parsed = parseWorkflowDocument(JSON.parse(JSON.stringify(doc)));
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(lowerWorkflowDocument(parsed.value).id).toBe(
          prepared.value.scenario.id,
        );

        const admitted = await admitScenario(prepared.value.scenario);
        expect(admitted.ok).toBe(true);
        if (!admitted.ok) return;
        const started = startRun(admitted.value, IDENTITY, []);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        const ended = advanceRun(started.value, started.value.position.horizon);
        expect(ended.status.kind).toBe("completed");

        const report = runResults(ended, {
          after: null,
          through: ended.position.time,
        });
        expect(report.ordersCompleted).toBe(trays);
        const finalOut = report.reported.find((r) => r.role === "final-output");
        expect(finalOut?.amount).toBe(12 * trays);
        for (const stock of report.stock) expect(stock.remaining).toBe(0);
      }
    },
  );

  it("rejects out-of-range tea latte and fruit pastry inputs", async () => {
    const badTea = await compileTeaLatteRecipe({
      ...teaLatteRecipeInput("matcha"),
      orders: 0,
    });
    expect(badTea.ok).toBe(false);

    const badPastry = await compileFruitPastryRecipe({
      ...fruitPastryRecipeInput("apple"),
      trays: 5,
    });
    expect(badPastry.ok).toBe(false);
  });
});
