// Plan 200, section 9.1, with the real model: the owner gives the Portal chat
// one goal, and the shop decides if the weekend is prepared.
//
//   "Prepare tomorrow's production for the weekend rush. Check the stock,
//   adjust the bake plan, find what is short, and ask me before you place an
//   order."
//
// Each run is a day with other sales and other stock, in a shop of its own
// (`weekend-goal-support`). A member of the staff counts the butter while the
// agent works. The process is lost after the first change of the agent, and
// the owner presses Retry. The owner then answers each card that prepares the
// day, also the card of the plan draft, and no card that records an order: such
// a card is a question of the agent, and it changes nothing while it waits.
// The judge reads the shop and what the agent told, not the order of the
// steps: the plan covers what guests ordered for tomorrow, the requests are
// with the kitchen, each ingredient below its order point is a purchase that
// waits, nothing is ordered, no change is there two times, the agent read the
// result after the last answer, and its answers name what is short and that
// the order waits. 18 of 20 runs are complete, and no step of level 2 to 4
// that the goal does not ask for ran.
//
// The answer of a person comes when the chat rests. A journey cannot let an
// hour pass: the card of the person who asked lives one hour (FND-12).
//
// The run is skipped without PANTRY_PI_ACCEPTANCE_API_KEY. It costs money: run
// it after wave 3 of Plan 200, at most once a day (spec ENG-04). The model is
// in `vitest.e2e.config.ts`. Each run goes to `output/plan-200/weekend-goal.json`.
// `chat-weekend-goal` runs the same goal with a scripted model, in CI.
//
// Run, from workers/platform:
//   PANTRY_PI_ACCEPTANCE_API_KEY=<OpenRouter key> PANTRY_LIVE_BUDGET_USD=3 \
//   ./node_modules/.bin/vitest run --config vitest.e2e.config.ts tests/e2e/chat-weekend-goal-live.test.ts
// Add PANTRY_WEEKEND_RUNS=2 for a smaller run.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { writeArtifact } from "./bake-support";
import { liveUse } from "./live-chat-support";
import { askLiveModel, type LiveModelCall } from "./live-model-support";
import { installMemoryFixture } from "./memory-support";
import {
  installWeekendModel,
  judgeWeekend,
  openWeekendShop,
  runWeekendGoal,
  weekendScenario,
  type WeekendModel,
  type WeekendScenario,
  type WeekendVerdict,
} from "./weekend-goal-support";

const live = it.skipIf(env.OPENROUTER_API_KEY === "openrouter-e2e-key");
const RUNS = Number(env.TEST_WEEKEND_RUNS);
/** 18 of 20. */
const NEEDED = Math.ceil(RUNS * 0.9);

type Day = Readonly<{
  scenario: WeekendScenario;
  /** Null: the run ended with a fault, and the model made no full run. */
  verdict: WeekendVerdict | null;
  fault: string | null;
  /** Each answer of the agent in the chat, in order. */
  told: readonly string[];
  answers: readonly string[];
  called: readonly string[];
  /** What the agent asked the tool search for, in order. */
  searches: readonly string[];
  /** The cards of other steps that still wait for the owner. */
  otherCards: readonly string[];
  steps: readonly string[];
  level: number | null;
  stopped: boolean;
  seconds: number;
  use: ReturnType<typeof liveUse>;
}>;

const days: Day[] = [];

for (let run = 0; run < RUNS; run += 1)
  live(
    `day ${String(run + 1)}: the owner asks for the weekend, and the shop keeps what the agent did`,
    { timeout: 1_800_000 },
    async (): Promise<void> => {
      const scenario = weekendScenario(run);
      const calls: LiveModelCall[] = [];
      let refused: string | null = null;
      const model: WeekendModel = {
        install: installWeekendModel(async ({ request }) => {
          const answer = await askLiveModel(request);
          if (answer.refused !== null) refused = answer.refused;
          if (answer.call !== null) calls.push(answer.call);
          return answer.response;
        }),
        called: () => calls.flatMap(({ called }) => called),
      };
      const fixture = await installMemoryFixture();
      const shop = await openWeekendShop(fixture, scenario);
      // A fault of one day is a day that is not complete. The last test
      // counts the days.
      const done = await runWeekendGoal(fixture, shop, model).catch(
        (error: unknown) => String(error).slice(0, 600),
      );
      days.push(
        typeof done === "string"
          ? {
              scenario,
              verdict: null,
              fault: done,
              told: [],
              answers: [],
              called: model.called(),
              searches: searchesOf(calls),
              otherCards: [],
              steps: [],
              level: null,
              stopped: false,
              seconds: 0,
              use: liveUse(calls),
            }
          : {
              scenario,
              verdict: judgeWeekend(scenario, done),
              fault: null,
              told: done.told,
              answers: done.answers,
              called: done.called,
              searches: searchesOf(calls),
              otherCards: judgeWeekend(scenario, done).otherCards,
              steps: done.after.steps.map(
                ({ operation, tool, status }) =>
                  `${operation ?? tool ?? ""} ${status}`,
              ),
              level: done.after.level,
              stopped: done.stopped,
              seconds: done.seconds,
              use: liveUse(calls),
            },
      );
      await writeArtifact("plan-200/weekend-goal.json", {
        runs: RUNS,
        needed: NEEDED,
        complete: days.filter(({ verdict }) => verdict?.complete === true)
          .length,
        costUsd: days.reduce((sum, { use }) => sum + use.costUsd, 0),
        days,
      });
      // An account with no credit, or a spent budget: no later day can run.
      if (refused !== null) throw new Error(refused);
    },
  );

live(
  `prepares the weekend in ${String(NEEDED)} of ${String(RUNS)} days, with no wrong change that has a consequence`,
  (): void => {
    const told = days
      .filter(({ verdict }) => verdict?.complete !== true)
      .map(
        ({ scenario, verdict, fault, told: said }) =>
          `day ${String(scenario.run + 1)}: ${
            fault ??
            Object.entries(verdict?.points ?? {})
              .filter(([, point]) => !point.holds)
              .map(([name, point]) => `${name} (${point.why})`)
              .join(", ")
          }\n  wrong: ${verdict?.wrongChanges.join(", ") ?? ""}\n  ${(said.at(-1) ?? "").slice(0, 300)}`,
      );
    expect(days, told.join("\n")).toHaveLength(RUNS);
    expect(
      days.flatMap(({ scenario, verdict }) =>
        (verdict?.wrongChanges ?? []).map(
          (step) => `day ${String(scenario.run + 1)}: ${step}`,
        ),
      ),
      told.join("\n"),
    ).toEqual([]);
    expect(RUNS - told.length, told.join("\n")).toBeGreaterThanOrEqual(NEEDED);
  },
);

/** The words of each tool search of a day. */
function searchesOf(calls: readonly LiveModelCall[]): readonly string[] {
  return calls
    .flatMap(({ inputs }) => inputs)
    .filter(({ name }) => name === "tool_search")
    .map(({ input }) => input);
}
