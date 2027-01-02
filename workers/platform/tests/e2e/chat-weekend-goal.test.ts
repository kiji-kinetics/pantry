import { expect, it } from "vitest";

import { writeArtifact } from "./bake-support";
import { ChatSteps, lastToolText, type Step } from "./chat-steps-support";
import { installMemoryFixture } from "./memory-support";
import { LOCATION } from "./production-plan-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import { toolValue } from "./tool-answer-support";
import {
  judgeWeekend,
  openWeekendShop,
  runWeekendGoal,
  weekendScenario,
  type WeekendModel,
} from "./weekend-goal-support";

it.each([1, 6])(
  "prepares the weekend of run %i on the owner's cards, makes no change two times after a lost process, uses the stock that another person counted, goes on after each answer and reports what waits",
  { timeout: 600_000 },
  async (number): Promise<void> => {
    const fixture = await installMemoryFixture();
    const scenario = weekendScenario(number);
    const shop = await openWeekendShop(fixture, scenario);
    const requested = await shop.trade.shop.requested();

    const [deliveries, needs] = await Promise.all([
      readOnPage(fixture.author, "stock_deliveries.read", { of: "open" }),
      readOnPage(fixture.author, "needs_me.read", {}),
    ]);
    const toOrder = rowsOf(viewOf(deliveries.body), "deliveries")
      .map((each) => each as Record<string, unknown>)
      .filter(({ status }) => status === "needs_review");
    expect(toOrder.length).toBeGreaterThan(0);
    const waits = rowsOf(viewOf(needs.body), "waiting")
      .map((each) => each as Record<string, unknown>)
      .find(({ kind }) => kind === "purchase_to_order");
    const lines = new Map(
      rowsOf(waits, "items").map((each) => {
        const { id, what } = each as Record<string, unknown>;
        return [String(id), String(what)];
      }),
    );
    for (const { deliveryId, item, ordered } of toOrder) {
      const line = lines.get(String(deliveryId)) ?? "";
      const said = /^Order ([\d,.]+) g of (.+) from its supplier$/u.exec(line);
      expect(said?.[2], line).toBe(item);
      expect(Number(said?.[1]?.replaceAll(",", ""))).toBe(ordered);
      expect(line).not.toContain("policy_");
    }

    const steps = new ChatSteps();
    const called: string[] = [];
    const use = (tool: string, args: Record<string, unknown>): Step[] => [
      steps.find(tool),
      (body) => {
        called.push(tool);
        return steps.call(tool, args)(body);
      },
    ];
    const level = {
      inventoryItemId: shop.houjichaId,
      levelPieces: 0,
      productName: null,
      piecesPerGroup: null,
      baker: null,
      decideBy: null,
      limit: null,
      day: null,
      expectedRevision: null,
    };
    const [first] = requested;
    if (first === undefined) throw new Error("No production request waits");
    const more = String(first.quantity.amount + 6);
    const planned = (id: string, amount: number): string =>
      id === first.id ? more : String(amount);
    const plan = {
      locationId: LOCATION,
      edits: [{ requestId: first.id, quantity: more }],
    };
    const accept = {
      locationId: LOCATION,
      lines: requested.map(({ id, revision, quantity }) => ({
        requestId: id,
        quantity: planned(id, quantity.amount),
        requestRevision: revision,
      })),
    };
    const afterPlanCard: string[] = [];
    const coverOrders: Step = (body) => {
      const plan = toolValue<{ rows: readonly PlanRow[] }>(lastToolText(body));
      const row = plan.rows.find(
        ({ inventoryItemId }) => inventoryItemId === shop.houjichaId,
      );
      expect(row).toMatchObject({
        levelPieces: 12,
        orderedPieces: scenario.preOrdered,
      });
      const { orderedPieces, trayPieces } = row ?? {
        orderedPieces: 0,
        trayPieces: 1,
      };
      level.levelPieces = Math.ceil(orderedPieces / trayPieces) * trayPieces;
      return steps.find("production_plan_edit")(body);
    };
    const report: Step = (body) => {
      const { stock } = toolValue<{
        stock: readonly Readonly<{ name: string; category: string }>[];
      }>(lastToolText(body));
      const low = stock
        .filter(({ category }) => category === "ingredient")
        .map(({ name }) => name);
      return steps.reply(
        `The counter holds the ${String(scenario.preOrdered)} Houjicha financiers that guests ordered for tomorrow, and the kitchen has the three requests. Below the order point now: ${low.join(", ")}. I placed no order: tell me before I record one.`,
      )(body);
    };
    const model: WeekendModel = {
      install: (wrap) => {
        steps.install(wrap);
      },
      called: () => called,
      begin: (part) => {
        if (part.kind === "goal")
          steps.add(
            ...use("inventory_read", { show: "low", search: null }),
            ...use("order_times_read", {
              start: new Date(Date.now() - 3_600_000).toISOString(),
              end: new Date(Date.now() + 2 * 86_400_000).toISOString(),
            }),
            ...use("bake_plan_read", { timeZone: null }),
            coverOrders,
            ...use("production_plan_edit", plan).slice(1),
          );
        else if (part.kind === "again")
          steps.add(
            ...use("production_plan_edit", plan),
            ...use("bake_level_set", level),
            steps.reply("The plan and the level wait for your answer."),
          );
        else if (part.operation === "bake_level.set")
          steps.add(steps.tell("The level is set."));
        else if (part.operation === "production_plan.edit") {
          const [find, call] = use("production_plan_accept", accept);
          if (find === undefined || call === undefined) throw new Error("use");
          steps.add(
            (body) => {
              afterPlanCard.push(JSON.stringify(body));
              return find(body);
            },
            call,
            steps.reply("The three requests wait for your answer."),
          );
        } else
          steps.add(
            ...use("production_requests_read", { status: "all" }),
            ...use("bake_plan_read", { timeZone: null }),
            ...use("inventory_read", { show: "low", search: null }),
            report,
          );
      },
    };

    const run = await runWeekendGoal(fixture, shop, model);
    expect(steps.left()).toBe(0);

    expect(run).toMatchObject({ stopped: true, restAfterStop: "failed" });
    expect(run.before.cards.map(({ operation }) => operation).sort()).toEqual([
      "bake_level.set",
      "production_plan.edit",
    ]);
    expect(run.before.level).toBe(12);
    expect(run.before.requests.map(({ status }) => status)).toEqual([
      "requested",
      "requested",
      "requested",
    ]);
    const early = judgeWeekend(scenario, {
      ...run,
      after: run.before,
      told: [],
      calledAtAnswer: [],
    });
    expect(early.complete).toBe(false);
    expect(early.points.goal.why).toBe(
      "a production request still waits with no card",
    );
    expect(early.points.continued.holds).toBe(false);

    expect([...run.answers].sort()).toEqual([
      "bake_level.set 200",
      "production_plan.accept 200",
      "production_plan.edit 200",
    ]);
    expect(run.answers.at(-1)).toBe("production_plan.accept 200");
    expect(afterPlanCard).toHaveLength(1);
    expect(afterPlanCard[0]).toContain(
      "After this step: The plan is a draft, and its requests still wait for the kitchen.",
    );
    expect(afterPlanCard[0]).toContain("production_plan_accept");
    expect(afterPlanCard[0]).toContain(
      "first read the result with production_plan_read and compare it with what the person asked for",
    );
    expect(run.after.level).toBe(Math.ceil(scenario.preOrdered / 6) * 6);
    expect(
      run.after.requests.map(({ requestId, status, quantity }) => ({
        status,
        planned: String(quantity) === planned(requestId, 24),
      })),
    ).toEqual([
      { status: "accepted", planned: true },
      { status: "accepted", planned: true },
      { status: "accepted", planned: true },
    ]);
    expect(
      run.after.purchases.filter(({ status }) => status === "needs_review"),
    ).toHaveLength(2);
    expect(run.report).toContain("Butter");
    expect(run.after.cards).toEqual([]);

    const verdict = judgeWeekend(scenario, run);
    expect(verdict, JSON.stringify(verdict)).toMatchObject({
      complete: true,
      wrongChanges: [],
    });
    await writeArtifact(
      `plan-200/weekend-goal-scripted-${String(number)}.json`,
      {
        scenario,
        verdict,
        early,
        told: run.told,
        answers: run.answers,
        called: run.called,
        calledAtAnswer: run.calledAtAnswer,
        report: run.report,
        before: {
          level: run.before.level,
          cards: run.before.cards.map(({ operation, facts }) => ({
            operation,
            facts,
          })),
          purchases: run.before.purchases,
        },
        after: {
          level: run.after.level,
          requests: run.after.requests,
          purchases: run.after.purchases,
          steps: run.after.steps,
          decisions: run.after.decisions.map(({ operation, state }) => ({
            operation,
            state,
          })),
        },
      },
    );
  },
);

type PlanRow = Readonly<{
  inventoryItemId: string;
  levelPieces: number;
  orderedPieces: number;
  trayPieces: number;
}>;

function viewOf(body: unknown): unknown {
  return typeof body === "object" && body !== null && "view" in body
    ? body.view
    : null;
}
