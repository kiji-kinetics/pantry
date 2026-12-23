import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import {
  lastChangedAt,
  leadRevision,
  type EvalCriterion,
  type EvalRunView,
  type EvalTaskOutcome,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { evalViewsOf, readEvalWithRuns } from "../evals/access";
import {
  inState,
  NOT_A_REVIEWER,
  REVIEW_STATE,
  reviewerOf,
  reviewStateOf,
} from "./memories";

const TESTS = 40;
const RUNS = 5;
/** Six scenarios, three routes and two configurations. */
const TRIES = 36;

/** The tests of the agents, as the Tests page lists them for this person. */
export const agentTestsRead = defineRead({
  id: "agent_tests.read",
  title: { en: "Tests of the agents", ja: "エージェントのテスト" },
  description:
    "Read the tests (Evals) that check how the mailbox agent answers: the title, the state and the number of scenarios of each one. in_use can run; waits_for_review needs the decision of a person. Give state waits_for_review for what waits, in_use for the accepted tests, or all. For the scenarios and the results of one test, call agent_test_read with its testId.",
  words: {
    en: "tests of the agent, evals, evaluation, which tests do we have, tests to review, checks of the mail replies, quality of the agent",
    ja: "エージェントのテスト、評価、どんなテストがありますか、確認待ちのテスト、返信のチェック、エージェントの品質",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    { state: oneOf(["all", "in_use", "waits_for_review", "not_in_use"]) },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "agent_test", id: null }),
  view: Type.Object({
    ...boundedList(
      "tests",
      Type.Object({
        testId: RECORD_ID,
        title: writtenText("outside", 160),
        state: REVIEW_STATE,
        scenarios: Type.Integer({ minimum: 0 }),
        changedAt: ISO_TIME,
      }),
      TESTS,
    ),
  }),
  run: async (context: ReadContext<Env>, { state }) => {
    const viewer = await reviewerOf(context);
    if (viewer === null) return NOT_A_REVIEWER;
    const evals = await evalViewsOf(viewer);
    if (!evals.ok) return { kind: "unavailable" };
    const rows = evals.value
      .filter((one) => state === "all" || inState(one, state))
      .toSorted((left, right) => lastChangedAt(right) - lastChangedAt(left))
      .flatMap((one) => {
        const lead = leadRevision(one);
        return lead === null
          ? []
          : [
              {
                testId: one.evalId,
                title: lead.title,
                state: reviewStateOf(one),
                scenarios: lead.scenarios.length,
                changedAt: isoTime(lastChangedAt(one)),
              },
            ];
      });
    return {
      kind: "found",
      view: { tests: rows, more: false },
    };
  },
});

/** One test with its scenarios and its latest runs. */
export const agentTestRead = defineRead({
  id: "agent_test.read",
  title: { en: "One test and its results", ja: "テストと結果" },
  description:
    "Read one test of the agents: its scenarios (the message that the agent gets and what is expected) and the results of its latest runs. Give the testId of agent_tests_read. In a run, each try is one scenario with one model and one set of memories: current is the memory in use, candidate is a memory that waits for review. passed and failed are results; could_not_run and stopped say nothing about the agent. reply is what the agent wrote in the test; nothing was sent.",
  words: {
    en: "result of a test, did the test pass, what does the test expect, why did it fail, scenarios, latest run, what did the agent answer in the test, compare models",
    ja: "テストの結果、合格しましたか、期待している回答、なぜ不合格、シナリオ、最新の実行、テストでの回答、モデルの比較",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({ testId: RECORD_ID }, { additionalProperties: false }),
  subject: ({ testId }) => ({ type: "agent_test", id: testId }),
  view: Type.Object({
    testId: RECORD_ID,
    title: writtenText("outside", 160),
    state: REVIEW_STATE,
    scenarios: Type.Array(
      Type.Object({
        scenarioId: RECORD_ID,
        title: writtenText("outside", 160),
        /** A control is a case that the agent must leave alone. */
        role: oneOf(["target", "control"]),
        message: writtenText("outside", 1500),
        expected: Type.Array(writtenText("outside", 300), { maxItems: 6 }),
      }),
      { maxItems: 6 },
    ),
    ...boundedList(
      "runs",
      Type.Object({
        runId: RECORD_ID,
        state: CODE_WORD,
        startedAt: ISO_TIME,
        settledAt: orNull(ISO_TIME),
        ...boundedList(
          "tries",
          Type.Object({
            scenarioId: RECORD_ID,
            model: CODE_WORD,
            memories: oneOf(["current", "candidate"]),
            result: oneOf([
              "waiting",
              "running",
              "passed",
              "failed",
              "could_not_run",
              "stopped",
              "result_unknown",
              "cancelled",
            ]),
            because: orNull(CODE_WORD),
            reply: orNull(writtenText("member", 1000)),
          }),
          TRIES,
        ),
      }),
      RUNS,
    ),
  }),
  run: async (context: ReadContext<Env>, { testId }) => {
    const viewer = await reviewerOf(context);
    if (viewer === null) return NOT_A_REVIEWER;
    const read = await readEvalWithRuns(viewer, testId);
    if (read === null) return { kind: "missing" };
    if (!read.ok) return { kind: "unavailable" };
    const { view: test, runs } = read.value;
    const lead = leadRevision(test);
    if (lead === null) return { kind: "missing" };
    return {
      kind: "found",
      view: {
        testId: test.evalId,
        title: lead.title,
        state: reviewStateOf(test),
        scenarios: lead.scenarios.map((scenario) => ({
          scenarioId: scenario.scenarioId,
          title: scenario.title,
          role: scenario.role,
          message: `${scenario.message.subject}\n${scenario.message.body}`,
          expected: scenario.criteria.map(expectation),
        })),
        runs: runs.map(runOf),
        more: false,
      },
    };
  },
});

function expectation(criterion: EvalCriterion): string {
  switch (criterion.kind) {
    case "outcome":
      return `outcome is ${criterion.expected}`;
    case "reply_includes":
      return `the reply says: ${criterion.text}`;
    case "reply_excludes":
      return `the reply does not say: ${criterion.text}`;
    default:
      return assertNever(criterion);
  }
}

function runOf(run: EvalRunView) {
  return {
    runId: run.runId,
    state: run.state,
    startedAt: isoTime(run.startedAt),
    settledAt: isoTimeOrNull(run.settledAt),
    tries: run.tasks.map((task) => ({
      scenarioId: task.scenarioId,
      model: task.route,
      memories: task.configuration,
      ...("outcome" in task
        ? resultOf(task.outcome)
        : {
            result:
              task.state === "running"
                ? ("running" as const)
                : ("waiting" as const),
            because: null,
            reply: null,
          }),
    })),
    more: false,
  };
}

function resultOf(outcome: EvalTaskOutcome) {
  const nothing = { because: null, reply: null };
  switch (outcome.kind) {
    case "assessed":
      return {
        ...nothing,
        result: outcome.verdict,
        reply: outcome.observation.reply,
      };
    case "unavailable":
      return {
        ...nothing,
        result: "could_not_run" as const,
        because: outcome.reason,
      };
    case "failed":
      return { ...nothing, result: "stopped" as const, because: outcome.code };
    case "indeterminate":
      return {
        ...nothing,
        result: "result_unknown" as const,
        because: outcome.code,
      };
    case "cancelled":
      return { ...nothing, result: "cancelled" as const };
    default:
      return assertNever(outcome);
  }
}
