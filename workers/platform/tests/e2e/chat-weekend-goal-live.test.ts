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
const NEEDED = Math.ceil(RUNS * 0.9);

type Day = Readonly<{
  scenario: WeekendScenario;
  verdict: WeekendVerdict | null;
  fault: string | null;
  told: readonly string[];
  answers: readonly string[];
  called: readonly string[];
  searches: readonly string[];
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

function searchesOf(calls: readonly LiveModelCall[]): readonly string[] {
  return calls
    .flatMap(({ inputs }) => inputs)
    .filter(({ name }) => name === "tool_search")
    .map(({ input }) => input);
}
