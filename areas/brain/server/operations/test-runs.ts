import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { EVAL_ROUTES, type EvalRoute } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { assertNever, sha256Hex } from "@kiji-kinetics/std";
import type { AuthorizedConversationScope } from "@kiji-kinetics/tenancy/organisation-access/access";
import { Type, type Static } from "typebox";
import { EVAL_RUN_TOKEN_BUDGET } from "../actors/connector-eval";
import {
  cancelEvalRunAsOperator,
  planEvalRun,
  readEvalRunState,
  startEvalRunAsOperator,
  type EvalAccessError,
  type EvalRunStart,
} from "../evals/access";

/**
 * A run of a test of the agents (BRN-01), as operations (FND-12). The Tests
 * page and the chat agent ask for the same step.
 *
 * A run tries the mailbox agent on the synthetic scenarios of one accepted
 * test. It reads no mail of a mailbox and sends nothing. It uses tokens of
 * the mailbox's daily budget, so a person decides each start.
 */

const REVISION = Type.Integer({ minimum: 1, maximum: 1_000_000 });

const LABELS = {
  scenarios: { en: "Scenarios of the test", ja: "テストのシナリオ" },
  models: { en: "Models", ja: "モデル" },
  memories: { en: "Memory that the agent gets", ja: "エージェントが使う記憶" },
  tries: { en: "Replies that the agent writes", ja: "エージェントが書く返信" },
  cost: { en: "Cost", ja: "費用" },
  run: { en: "Run", ja: "実行" },
} as const satisfies Readonly<Record<string, Words>>;

const MODELS: Readonly<Record<EvalRoute, Words>> = {
  pantry_platform: { en: "Kiji AI", ja: "Kiji AI" },
  claude_oauth: { en: "Claude sign-in", ja: "Claude のサインイン" },
  codex_subscription: {
    en: "The ChatGPT subscription of the shop",
    ja: "自社の ChatGPT サブスクリプション",
  },
  organisation_openai_api_key: {
    en: "The OpenAI key of the shop",
    ja: "自社の OpenAI キー",
  },
  organisation_anthropic_api_key: {
    en: "The Anthropic key of the shop",
    ja: "自社の Anthropic キー",
  },
  organisation_google_api_key: {
    en: "The Gemini key of the shop",
    ja: "自社の Gemini キー",
  },
};

const MEMORIES = {
  current: { en: "The memory in use", ja: "使用中の記憶" },
  candidate: {
    en: "One proposed memory in place of its version in use",
    ja: "使用中の版の代わりに、提案中の記憶を1件",
  },
  both: {
    en: "The memory in use, and then one proposed memory in its place",
    ja: "使用中の記憶と、その代わりに提案中の記憶を1件",
  },
} as const satisfies Readonly<Record<string, Words>>;

// The mailbox of a test answers for the test: a mailbox whose agent is off
// starts no run, and its answer is the one of a test that is not there.
const TEST_MISSING = {
  status: 404,
  words: {
    en: "That test is not open to you, or the agent of its mailbox is off. Nothing started.",
    ja: "そのテストを閲覧できないか、メールボックスのエージェントがオフです。開始していません。",
  },
  agent:
    "Call agent_tests_read for the tests and mailboxes_read for the agent of the mailbox. Do not guess a testId or a memoryId.",
} as const;

const authority = {
  capability: CAPABILITY_KEYS.agentTestRun,
  role: "admin",
  readRole: "admin",
} as const;

// The input holds ids and names of models: no text of a person.
const content = {
  scope: "brain:agent-test-run",
  reaches: "organisation",
  readers: "asker",
} as const;

type StepContext = OperationCardContext<Env>;

/**
 * The person who asks, as a reader of the tests and the Memories. The gate
 * resolved the member and the role. The tests then decide with the labels of
 * each record what this person may be shown, as the Tests page does. A run
 * with no person has no such reader, so it gets no card.
 */
function reviewerOf(
  { scope, actor }: StepContext,
  evidence: string,
): AuthorizedConversationScope {
  if (actor.kind !== "person")
    throw new Error("A test run needs a person who may read the test");
  return {
    organisationId: scope.organisationId,
    userId: actor.member.userId,
    accountAuthority: {
      kind: "disclosure_recipient",
      disclosureEvidenceId: evidence,
    },
  };
}

const startInput = Type.Object(
  {
    testId: RECORD_ID,
    // A page gives the version that it showed.
    testRevision: orNull(REVISION),
    models: Type.Array(
      Type.Unsafe<EvalRoute>({ type: "string", enum: EVAL_ROUTES }),
      { minItems: 1, maxItems: 3, uniqueItems: true },
    ),
    memoryInUse: Type.Boolean(),
    proposedMemoryId: orNull(RECORD_ID),
    proposedMemoryRevision: orNull(REVISION),
  },
  { additionalProperties: false },
);

type StartInput = Static<typeof startInput>;

function startOf(input: StartInput): EvalRunStart {
  return {
    evalId: input.testId,
    revision: input.testRevision,
    routes: input.models,
    current: input.memoryInUse,
    candidate:
      input.proposedMemoryId === null
        ? null
        : {
            memoryId: input.proposedMemoryId,
            revision: input.proposedMemoryRevision,
          },
  };
}

type StartRefusal =
  "agent_test_missing" | "agent_test_changed" | "agent_test_runs_full";

/** A refusal of the tests in the words of the step. Null: nothing answered. */
function startRefusal(
  code: EvalAccessError["code"],
): OperationRefused<StartRefusal> | null {
  switch (code) {
    case "eval_unavailable":
      return refused("agent_test_missing");
    case "eval_conflict":
    case "eval_command_conflict":
      return refused("agent_test_changed");
    case "eval_capacity_exceeded":
      return refused("agent_test_runs_full");
    case "eval_invalid":
    case "eval_reviewer_required":
    case "eval_evidence_unsupported":
      return null;
    default:
      return assertNever(code);
  }
}

/** The key of one command of the mailbox for one call of the operation. */
async function commandId(key: string): Promise<string> {
  return `evalrun_command_${(await sha256Hex(key)).slice(0, 32)}`;
}

export const agentTestRunStart = defineOperation({
  id: "agent_test_run.start",
  title: { en: "Run a test of the agents", ja: "エージェントのテストを実行" },
  description:
    "Start one run of an accepted test (Eval) of the mailbox agent, as a person does with Run on the Tests page. Give a testId of agent_tests_read whose state is in_use. " +
    "models: 1 to 3 of pantry_platform (Kiji AI), claude_oauth, codex_subscription, organisation_openai_api_key, organisation_anthropic_api_key, organisation_google_api_key. Use pantry_platform when the person names no model. A model that the shop has not set up gives the result could_not_run. " +
    "memoryInUse true tries the memory that the agents use now. To compare a memory that waits for review, also give its memoryId of memories_read as proposedMemoryId; else null. Set testRevision and proposedMemoryRevision to null: Pantry takes the versions of now. " +
    "A run writes one reply for each scenario, model and memory choice. It reads no mailbox and sends nothing, and it uses tokens of the mailbox's daily budget. Start a run only when the person asks for one, and not more than one for the same request. Read the results with agent_test_read after some minutes.",
  input: startInput,
  outcome: Type.Object(
    {
      testId: RECORD_ID,
      runId: RECORD_ID,
      /** The Case that holds the work of the run. */
      caseId: RECORD_ID,
    },
    { additionalProperties: false },
  ),
  check: ({ memoryInUse, proposedMemoryId, proposedMemoryRevision }) =>
    (memoryInUse || proposedMemoryId !== null) &&
    (proposedMemoryId !== null || proposedMemoryRevision === null)
      ? null
      : "agent_test_run_invalid",
  refusals: {
    agent_test_run_invalid: {
      status: 422,
      words: {
        en: "A run tries the memory in use, a proposed memory, or both. Nothing started.",
        ja: "使用中の記憶、提案中の記憶、またはその両方を指定してください。開始していません。",
      },
      agent:
        "Set memoryInUse to true, or give a proposedMemoryId. Give no proposedMemoryRevision without a proposedMemoryId.",
    },
    agent_test_missing: TEST_MISSING,
    agent_test_changed: {
      status: 409,
      words: {
        en: "Only an accepted test runs, and a proposed memory must still wait for review. The test or the memory changed. Nothing started.",
        ja: "実行できるのは承認済みのテストだけで、提案中の記憶は確認待ちである必要があります。テストまたは記憶が変更されました。開始していません。",
      },
      agent:
        "Read the test with agent_test_read and the memory with memory_read, and tell the person what you found. Do not call the tool again in this turn.",
    },
    agent_test_runs_full: {
      status: 409,
      words: {
        en: "Four runs of this mailbox are in progress. Wait for one to end, or cancel one. Nothing started.",
        ja: "このメールボックスでは4件の実行が進行中です。終了を待つか、1件を取り消してください。開始していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
  },
  subject: ({ testId }) => ({ type: "agent_test", id: testId }),
  authority,
  content,
  // A run uses tokens of the mailbox's budget, and a cancel gives none back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "agent_test_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<StartRefusal>> => {
    const plan = await planEvalRun(
      context.env,
      reviewerOf(context, `agent_test_run:${input.testId}`),
      startOf(input),
    );
    if (!plan.ok) {
      const refusal = startRefusal(plan.error.code);
      if (refusal === null) throw new Error("The test could not be read");
      return refusal;
    }
    const { scenarioIds, routes, configurations } = plan.value;
    const tries = scenarioIds.length * routes.length * configurations.length;
    // The title of a test and the words of a Memory stay off the card: a
    // card can go to a person who may not read them.
    return {
      kind: "card",
      facts: [
        {
          label: LABELS.scenarios,
          before: null,
          after: String(scenarioIds.length),
        },
        ...routes.map((route) => ({
          label: LABELS.models,
          before: null,
          after: MODELS[route],
        })),
        {
          label: LABELS.memories,
          before: null,
          after:
            configurations.length === 2
              ? MEMORIES.both
              : MEMORIES[configurations[0]?.kind ?? "current"],
        },
        { label: LABELS.tries, before: null, after: String(tries) },
        {
          label: LABELS.cost,
          before: null,
          after: {
            en: `Tokens of the mailbox's daily budget, at most ${EVAL_RUN_TOKEN_BUDGET.toLocaleString("en")}`,
            ja: `メールボックスの1日の予算のトークン（最大 ${EVAL_RUN_TOKEN_BUDGET.toLocaleString("en")}）`,
          },
        },
      ],
    };
  },
  say: {
    en: () =>
      "The run started. The results are on the Tests page in some minutes.",
    ja: () =>
      "テストの実行を開始しました。数分後に「テスト」のページで結果を確認できます。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{ testId: string; runId: string; caseId: string }>,
      StartRefusal
    >
  > => {
    const started = await startEvalRunAsOperator(
      context.env,
      reviewerOf(context, `agent_test_run:${input.testId}`),
      await commandId(context.key),
      startOf(input),
    );
    if (started.ok)
      return {
        kind: "done",
        outcome: { testId: input.testId, ...started.value },
      };
    // The mailbox did not answer, or the answer names nothing of this step:
    // no run began.
    return startRefusal(started.error.code) ?? { kind: "unavailable" };
  },
});

type CancelRefusal = "agent_test_run_missing" | "agent_test_run_ended";

const cancelInput = Type.Object(
  { testId: RECORD_ID, runId: RECORD_ID },
  { additionalProperties: false },
);

export const agentTestRunCancel = defineOperation({
  id: "agent_test_run.cancel",
  title: {
    en: "Cancel a run of a test",
    ja: "テストの実行を取り消す",
  },
  description:
    "Cancel one run of a test that is in progress, as a person does on the Tests page. Give the testId and a runId of agent_test_read whose state is pending or running. " +
    "The replies that did not start end as cancelled. A reply that the agent writes now runs to its end, and the tokens that the run used stay used. A run with nothing left to start stays as it is.",
  input: cancelInput,
  outcome: Type.Object(
    { testId: RECORD_ID, runId: RECORD_ID, caseId: RECORD_ID },
    { additionalProperties: false },
  ),
  refusals: {
    agent_test_run_missing: {
      status: 404,
      words: {
        en: "No such run is open to you. Nothing changed.",
        ja: "その実行は見つからないか、閲覧できません。変更していません。",
      },
      agent:
        "Call agent_test_read for the runs of the test. Do not guess a runId.",
    },
    agent_test_run_ended: {
      status: 409,
      words: {
        en: "That run ended already. Nothing changed.",
        ja: "その実行はすでに終了しています。変更していません。",
      },
      agent: "Read the results with agent_test_read and tell the person.",
    },
  },
  subject: ({ testId }) => ({ type: "agent_test", id: testId }),
  authority,
  content,
  // The results that a run did not get are gone: no step starts them again
  // in the same run.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "agent_test_read",
  card: async (
    context: StepContext,
    { testId, runId },
  ): Promise<OperationCard<CancelRefusal>> => {
    const state = await readEvalRunState(
      context.env,
      reviewerOf(context, `agent_test_run:${testId}`),
      { evalId: testId, runId },
    );
    if (state === null) return refused("agent_test_run_missing");
    if (state !== "pending" && state !== "running")
      return refused("agent_test_run_ended");
    return {
      kind: "card",
      facts: [
        { label: LABELS.run, before: null, after: runId },
        {
          label: LABELS.tries,
          before: { en: "in progress", ja: "進行中" },
          after: {
            en: "cancelled, where the reply did not start",
            ja: "未開始の返信は取り消し",
          },
        },
      ],
    };
  },
  say: {
    en: () =>
      "The run is cancelled. The replies that did not start are cancelled.",
    ja: () => "テストの実行を取り消しました。未開始の返信は取り消されました。",
  },
  run: async (
    context: OperationContext<Env>,
    { testId, runId },
  ): Promise<
    OperationRun<
      Readonly<{ testId: string; runId: string; caseId: string }>,
      CancelRefusal
    >
  > => {
    const cancelled = await cancelEvalRunAsOperator(
      context.env,
      reviewerOf(context, `agent_test_run:${testId}`),
      { evalId: testId, runId },
    );
    return cancelled.ok
      ? { kind: "done", outcome: { testId, ...cancelled.value } }
      : refused("agent_test_run_missing");
  },
});
