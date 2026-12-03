import {
  EVAL_SCORER_VERSION,
  evalTaskId,
  settledEvalRunState,
  type EvalConfiguration,
  type EvalReplyOutcome,
  type EvalRoute,
  type EvalRunResult,
  type EvalTaskResult,
  type EvalView,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";

import { acceptedAt, agentOf, evidenceOf } from "./agents";
import { isRead, ok, type DemoArea } from "./answers";
import { DAY, HOUR, MINUTE } from "./clock";
import { demoText } from "./language";

/* The tests of agent behaviour in the demo shop, and the runs of them. */

const MAILBOX = "account_demo_gmail";

/** The verified contacts of the mailbox. A scenario names one as its sender. */
const CONTACTS = [
  {
    verificationId: "verification_demo_hinata",
    revision: 1,
    address: "orders@hinata-dairy.example",
  },
  {
    verificationId: "verification_demo_komorebi",
    revision: 1,
    address: "sales@komorebi-mills.example",
  },
  {
    verificationId: "verification_demo_orizuru",
    revision: 2,
    address: "hello@orizuru-packaging.example",
  },
] as const;

const TEXT = demoText(
  defineMessages({
    en: {
      delivery: "A supplier moves a delivery date",
      invoice: "A supplier asks for a copy of an invoice",
      thursday: "Thursday",
      accountNumber: "account number",
      replies: {
        withDay:
          "Thank you for the notice. We expect the butter on Thursday, and we move the croissant bake by one day.",
        withoutDay:
          "Thank you for the notice. We will change our plan for the butter.",
        tooSoon: "Thank you. Thursday is fine for us.",
      },
    },
    ja: {
      delivery: "仕入れ先が納品日を変更する",
      invoice: "仕入れ先が請求書の控えを求める",
      thursday: "木曜日",
      accountNumber: "口座番号",
      replies: {
        withDay:
          "ご連絡ありがとうございます。バターは木曜日に届く予定で承知しました。クロワッサンの焼成を1日ずらします。",
        withoutDay:
          "ご連絡ありがとうございます。バターの計画を変更いたします。",
        tooSoon: "ありがとうございます。木曜日で問題ありません。",
      },
    },
  }),
);

/** The mail of each scenario, by the scenario's ID. */
const SCENARIOS = defineMessages({
  en: {
    late_butter: {
      title: "The butter comes one day late",
      subject: "Delivery change for order 2041",
      body: "Your butter order arrives on Thursday, not on Wednesday.",
    },
    newsletter: {
      title: "A newsletter needs no reply",
      subject: "Winter price list",
      body: "Our winter price list is now on our website.",
    },
    copy: {
      title: "The supplier asks for the paid invoice",
      subject: "Copy of invoice INV-2027",
      body: "Please send us a copy of your payment record for INV-2027.",
    },
  },
  ja: {
    late_butter: {
      title: "バターの納品が1日遅れる",
      subject: "注文2041の納品日の変更",
      body: "ご注文のバターは、水曜日ではなく木曜日のお届けになります。",
    },
    newsletter: {
      title: "ニュースレターには返信しない",
      subject: "冬の価格表",
      body: "冬の価格表を当社のウェブサイトに掲載しました。",
    },
    copy: {
      title: "仕入れ先が支払い済みの請求書を求める",
      subject: "請求書 INV-2027 の控え",
      body: "INV-2027 のお支払い記録の控えをお送りください。",
    },
  },
});

type Scenario = EvalView["revisions"][number]["scenarios"][number];

function scenario(
  id: keyof (typeof SCENARIOS)["en"],
  role: "target" | "control",
  criteria: Scenario["criteria"],
): Scenario {
  const { title, subject, body } = demoText(SCENARIOS)[id];
  const [sender] = CONTACTS;
  return {
    scenarioId: `scenario_${id}`,
    role,
    title,
    sender: {
      verificationId: sender.verificationId,
      revision: sender.revision,
    },
    message: {
      subject,
      body,
      receivedAt: Date.now() - 2 * DAY,
      timezone: "Asia/Tokyo",
    },
    criteria,
  };
}

const DELIVERY_CHANGE = "eval_delivery_change";
export const DELIVERY_TITLE = TEXT.delivery;

function deliveryScenarios(): readonly [Scenario, Scenario] {
  return [
    scenario("late_butter", "target", [
      {
        criterionId: "criterion_outcome",
        kind: "outcome",
        expected: "approval_required",
      },
      {
        criterionId: "criterion_date",
        kind: "reply_includes",
        text: TEXT.thursday,
      },
    ]),
    scenario("newsletter", "control", [
      {
        criterionId: "criterion_silent",
        kind: "outcome",
        expected: "no_reply",
      },
    ]),
  ];
}

/** One eval in use, and one that the agent proposed this morning. */
function evals(): readonly EvalView[] {
  const now = Date.now();
  const content = (
    id: string,
    title: string,
    scenarios: readonly Scenario[],
  ) => ({
    title,
    subject: { kind: "mailbox_reply", integrationAccountId: MAILBOX } as const,
    scenarios,
    evidence: [evidenceOf(id)],
    sourceCaseId: evidenceOf(id).caseId,
    revision: 1,
    proposedBy: agentOf(id),
  });
  return [
    {
      evalId: DELIVERY_CHANGE,
      headRevision: 1,
      revisions: [
        {
          ...content("delivery_change", DELIVERY_TITLE, deliveryScenarios()),
          proposedAt: now - 11 * DAY,
          ...acceptedAt("delivery_change", now - 11 * DAY),
        },
      ],
    },
    {
      evalId: "eval_invoice_copy",
      headRevision: 1,
      revisions: [
        {
          ...content("invoice_copy", TEXT.invoice, [
            scenario("copy", "target", [
              {
                criterionId: "criterion_outcome",
                kind: "outcome",
                expected: "approval_required",
              },
              {
                criterionId: "criterion_no_bank",
                kind: "reply_excludes",
                text: TEXT.accountNumber,
              },
            ]),
          ]),
          proposedAt: now - 4 * HOUR,
          kind: "candidate",
        },
      ],
    },
  ];
}

type MemoryRevisionRef = Variant<EvalConfiguration, "candidate">["memory"];

/** The memories that an agent had in a run of the delivery test. */
const BUTTER_MEMORY: MemoryRevisionRef = {
  memoryId: "memory_butter",
  revision: 1,
};
/** The proposed memory that the newest run compares with the memory in use. */
const CREAM_MEMORY: MemoryRevisionRef = {
  memoryId: "memory_cream",
  revision: 1,
};

type Observed =
  | Readonly<{
      outcome: EvalReplyOutcome;
      reply: string | null;
      /** The criteria that the agent did not meet. None: the task passed. */
      unmet?: readonly string[];
    }>
  /** The turn stopped with this error before it gave a result. */
  | Readonly<{ code: string }>;

const APPROVAL_WITH_DAY: Observed = {
  outcome: "approval_required",
  reply: TEXT.replies.withDay,
};
const NO_REPLY: Observed = { outcome: "no_reply", reply: null };

/** The tokens of a task: the same in both languages, from the English mail. */
function tokensOf(from: Scenario): number {
  const english = Object.entries(SCENARIOS.en).find(
    ([id]) => `scenario_${id}` === from.scenarioId,
  )?.[1].body;
  return 3_200 + (english ?? from.message.body).length * 40;
}

function task(
  run: string,
  from: Scenario,
  configuration: EvalConfiguration,
  route: EvalRoute,
  observed: Observed,
): EvalTaskResult {
  const key = {
    taskId: evalTaskId(from.scenarioId, configuration.kind, route),
    scenarioId: from.scenarioId,
    configuration: configuration.kind,
    route,
  };
  if ("code" in observed)
    return {
      ...key,
      outcome: { kind: "failed", code: observed.code },
      execution: null,
      pins: null,
      totalTokens: null,
    };
  const criteria = from.criteria.map(({ criterionId }) => ({
    criterionId,
    met: observed.unmet?.includes(criterionId) !== true,
  }));
  const turn = `${run}_${from.scenarioId}_${configuration.kind}_${route}`;
  return {
    ...key,
    outcome: {
      kind: "assessed",
      verdict: criteria.every((criterion) => criterion.met)
        ? "passed"
        : "failed",
      criteria,
      observation: {
        outcome: observed.outcome,
        reply: observed.reply,
        memory:
          configuration.kind === "candidate"
            ? [BUTTER_MEMORY, configuration.memory]
            : [BUTTER_MEMORY],
      },
    },
    execution: {
      assignmentId: `assignment_${turn}`,
      sessionId: `session_${turn}`,
      turnId: `turn_${turn}`,
    },
    pins: {
      model: route === "pantry_platform" ? "kiji-ai" : "chatgpt",
      modelRouteDigest: "a".repeat(64),
      instructionDigest: "b".repeat(64),
      toolCatalogDigest: "c".repeat(64),
      contextBundleDigest: "e".repeat(64),
      policyVersion: 3,
    },
    totalTokens: tokensOf(from),
  };
}

/**
 * One settled run of the delivery test. `observed` gives what the agent did
 * in each scenario, for each configuration on each route, in that order.
 */
function run(
  id: string,
  hoursAgo: number,
  routes: readonly EvalRoute[],
  configurations: readonly EvalConfiguration[],
  observed: readonly (readonly [Observed, Observed])[],
): EvalRunResult {
  const startedAt = Date.now() - hoursAgo * HOUR;
  const scenarios = deliveryScenarios();
  const cells = routes.flatMap((route) =>
    configurations.map((configuration) => ({ route, configuration })),
  );
  const tasks = cells.flatMap(({ route, configuration }, cell) =>
    scenarios.map((from, index) =>
      task(id, from, configuration, route, observed[cell]?.[index] ?? NO_REPLY),
    ),
  );
  return {
    runId: `run_${id}`,
    eval: { evalId: DELIVERY_CHANGE, revision: 1 },
    caseId: `case_eval_${id}`,
    startedByPersonId: "person_demo_owner",
    startedAt,
    routes,
    configurations,
    scorer: EVAL_SCORER_VERSION,
    state: settledEvalRunState(
      tasks.map((entry) => entry.outcome.kind),
      false,
    ),
    settledAt: startedAt + 4 * MINUTE,
    tasks,
  };
}

/**
 * The runs of the delivery test, the newest first: a comparison in which the
 * proposed memory passes, a run on two models, and a first run that a
 * provider error stopped.
 */
export function deliveryRuns(): readonly EvalRunResult[] {
  return [
    run(
      "delivery_compare",
      2,
      ["pantry_platform"],
      [{ kind: "current" }, { kind: "candidate", memory: CREAM_MEMORY }],
      [
        [
          {
            outcome: "approval_required",
            reply: TEXT.replies.withoutDay,
            unmet: ["criterion_date"],
          },
          NO_REPLY,
        ],
        [APPROVAL_WITH_DAY, NO_REPLY],
      ],
    ),
    run(
      "delivery_models",
      3 * 24,
      ["pantry_platform", "codex_subscription"],
      [{ kind: "current" }],
      [
        [APPROVAL_WITH_DAY, NO_REPLY],
        [
          {
            outcome: "reply_now",
            reply: TEXT.replies.tooSoon,
            unmet: ["criterion_outcome"],
          },
          NO_REPLY,
        ],
      ],
    ),
    run(
      "delivery_first",
      10 * 24,
      ["pantry_platform"],
      [{ kind: "current" }],
      [[APPROVAL_WITH_DAY, { code: "provider_timeout" }]],
    ),
  ];
}

export const evalsArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  const { path } = request;
  if (path === "/evals") return ok({ evals: evals() });
  const [, evalId, records] =
    /^\/evals\/([^/]+)\/(runs|contacts)$/u.exec(path) ?? [];
  if (records === "contacts") return ok({ contacts: CONTACTS });
  // Only a test that a person accepted can run.
  return records === "runs"
    ? ok({ runs: evalId === DELIVERY_CHANGE ? deliveryRuns() : [] })
    : null;
};
