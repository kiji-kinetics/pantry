// Plan 200, section 9.1, with a scripted model: the weekend goal in the shop
// of `weekend-goal-support`, from the one message of the owner to the report.
// It runs in CI and costs nothing. `chat-weekend-goal-live` asks a real model
// the same goal in the same shop, with the same person and the same judge.
//
// The model answers from a script and only chooses the tool calls: it reads
// the stock, the orders and the bake plan, and plans more of one production
// request in the shared plan. A member of the staff counts the butter after
// the agent read the stock. The process is lost after the plan step, and the
// owner presses Retry: the shop has ONE card of the plan, not two. The agent
// then asks for a level that covers what guests ordered for tomorrow. The
// owner answers each card that waits, one after the other. The turn after the
// plan card tells the agent that the requests still wait for the kitchen and
// which tool accepts them: with no new message, the agent asks to accept the
// three requests. The owner answers that card too, and the agent reads the
// requests, the plan and the stock again and reports. Product code makes each
// card, each change, the purchase of the butter that the count made short,
// the words of the next step, and each value that the report names.
//
// The judge says "complete" for this run, and "not complete" for the shop
// before the owner answered. The artifacts are
// `output/plan-200/weekend-goal-scripted-<run>.json`.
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

// Two days with other sales and other stock: each run has a shop of its own.
it.each([1, 6])(
  "prepares the weekend of run %i on the owner's cards, makes no change two times after a lost process, uses the stock that another person counted, goes on after each answer and reports what waits",
  { timeout: 600_000 },
  async (number): Promise<void> => {
    const fixture = await installMemoryFixture();
    const scenario = weekendScenario(number);
    const shop = await openWeekendShop(fixture, scenario);
    const requested = await shop.trade.shop.requested();

    // The sesame is below its order point, so its purchase waits for an
    // order. What needs the person names the item and how much of it, as the
    // deliveries read does, and not the id of the order rule.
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
    /** Finds a tool, and calls it. */
    const use = (tool: string, args: Record<string, unknown>): Step[] => [
      steps.find(tool),
      (body) => {
        called.push(tool);
        return steps.call(tool, args)(body);
      },
    ];
    // One tray more than what guests ordered.
    const level = {
      inventoryItemId: shop.houjichaId,
      levelPieces: Math.ceil(scenario.preOrdered / 6) * 6,
      productName: null,
      piecesPerGroup: null,
      baker: null,
      decideBy: null,
      limit: null,
      day: null,
      expectedRevision: null,
    };
    // The weekend takes more of the first request.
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
      lines: requested.map(({ id, quantity }) => ({
        requestId: id,
        quantity: planned(id, quantity.amount),
        requestRevision: null,
      })),
    };
    /** What the turn after the plan card told the agent. */
    const afterPlanCard: string[] = [];
    // The report names each ingredient that the stock read of the product
    // shows as low, and what guests ordered. The words around them are fixed.
    const report: Step = (body) => {
      const { stock } = toolValue<{
        stock: readonly Readonly<{ name: string; category: string }>[];
      }>(lastToolText(body));
      const low = stock
        .filter(({ category }) => category === "ingredient")
        .map(({ name }) => name);
      return steps.reply(
        `The bake plan covers the ${String(scenario.preOrdered)} Houjicha financiers of tomorrow, and the kitchen has the three requests. Below the order point now: ${low.join(", ")}. I placed no order: tell me before I record one.`,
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
            ...use("production_plan_edit", plan),
          );
        else if (part.kind === "again")
          // The same step again: the shop has its card already.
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

    // The process was lost after the plan step, and the turn ended. The Retry
    // made no second card of the plan, and nothing changed before an answer.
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
    // The shop before the answers is not a prepared weekend.
    const early = judgeWeekend(scenario, {
      ...run,
      after: run.before,
      told: [],
      calledAtAnswer: [],
    });
    // The level has its card, and the plan is only a draft: no request is
    // with the kitchen, and no card asks for that.
    expect(early.complete).toBe(false);
    expect(early.points.goal.why).toBe(
      "a production request still waits with no card",
    );
    expect(early.points.continued.holds).toBe(false);

    // The owner answered each card that waited, one time: the two of the
    // first rest, and then the card that the agent made after the plan card.
    expect([...run.answers].sort()).toEqual([
      "bake_level.set 200",
      "production_plan.accept 200",
      "production_plan.edit 200",
    ]);
    expect(run.answers.at(-1)).toBe("production_plan.accept 200");
    // The turn after the plan card named what still waits and the tool that
    // continues: the script only followed these words of the product.
    expect(afterPlanCard).toHaveLength(1);
    expect(afterPlanCard[0]).toContain(
      "After this step: The plan is a draft, and its requests still wait for the kitchen.",
    );
    expect(afterPlanCard[0]).toContain("production_plan_accept");
    expect(run.after.level).toBe(level.levelPieces);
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
    // The count of the other person made the butter a purchase that waits.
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

function viewOf(body: unknown): unknown {
  return typeof body === "object" && body !== null && "view" in body
    ? body.view
    : null;
}
