import type {
  CaseExecutionEdge,
  CaseExecutionNodeDetail,
  CaseExecutionPage,
  CaseTimelineCase,
  OpenCaseExecutionNode,
  PendingDecisionList,
  ScheduleRun,
} from "@kiji-kinetics/control-api";

import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, windowOf, type DemoArea } from "./answers";
import { DAY, HOUR, MINUTE, localDay } from "./clock";
import { DELIVERY_TITLE, deliveryRuns } from "./evals";
import { demoText } from "./language";

/*
 * What the agents of the demo shop did: the Cases of the Activity page, the
 * runs of each schedule, and the execution of one Case.
 */

const TEXT = demoText(
  defineMessages({
    en: {
      opening: {
        title: "Opening check",
        reply:
          "The counter is ready. Two products are below their level: maple financier and yuzu tart. I proposed one bake of each.",
      },
      deliveries: {
        title: "Deliveries of the day",
        reply:
          "Three deliveries are due today. The cups of Orizuru Packaging are one day late; the other two are on time.",
      },
      closing: {
        title: "Closing report",
        reply:
          "The shop sold 212 pieces today. Nine pieces stay unsold. For tomorrow I propose one more tray of houjicha financiers.",
      },
      butter: { title: "Cultured butter is low: compare two suppliers" },
      cups: {
        title: "The cup delivery is one day late",
        reply:
          "I drafted a reply that asks Orizuru Packaging for the new delivery date. It waits for your approval.",
      },
      catering: {
        title: "Catering order for Saturday",
        reply:
          "The order is 60 financiers and 24 tarts, pickup on Saturday at 10:00. The stock reservation waits for your approval.",
      },
      refund: {
        title: "Refund for order 2038",
        reply: "The refund of ¥1,480 for order 2038 is confirmed by Square.",
      },
      weekend: {
        title: "Weekend bake plan from four weeks of sales",
        reply:
          "The plan for the weekend has 14 bakes. Saturday needs one more tray of houjicha financiers at 13:30.",
      },
      price: {
        title: "Price change for the matcha roll",
        reply: "The price of the matcha roll stays at ¥620.",
      },
      allergen: {
        title: "A customer asks about nuts in the yuzu tart",
        reply:
          "I sent the allergen card of the yuzu tart. It lists almond flour.",
      },
      testRun: (test: string) => `Test run: ${test}`,
      chat: {
        title: "A question in the Portal chat",
        reply: "I answered the question from the records of the shop.",
      },
      records: "The records of the example shop.",
    },
    ja: {
      opening: {
        title: "開店前のチェック",
        reply:
          "店頭の準備ができています。2つの商品が目安を下回っています。メープルフィナンシェと柚子のタルトです。それぞれ1回の焼成を提案しました。",
      },
      deliveries: {
        title: "当日の納品",
        reply:
          "今日は3件の納品があります。折鶴パッケージのカップは1日遅れます。ほかの2件は予定どおりです。",
      },
      closing: {
        title: "閉店時の報告",
        reply:
          "今日は212個を販売しました。売れ残りは9個です。明日は、ほうじ茶フィナンシェをもう1トレイ焼くことを提案します。",
      },
      butter: {
        title: "発酵バターが残り少なくなりました。仕入れ先2社を比べます",
      },
      cups: {
        title: "カップの納品が1日遅れます",
        reply:
          "折鶴パッケージに新しい納品日を尋ねる返信の下書きを作りました。承認をお待ちしています。",
      },
      catering: {
        title: "土曜日のケータリング注文",
        reply:
          "ご注文はフィナンシェ60個とタルト24個で、土曜日の10:00に受け取りです。在庫の確保は承認をお待ちしています。",
      },
      refund: {
        title: "注文2038の返金",
        reply: "注文2038の返金¥1,480は、Squareで完了しました。",
      },
      weekend: {
        title: "過去4週間の売上から作る週末の焼成計画",
        reply:
          "週末の計画には14回の焼成があります。土曜日は13:30に、ほうじ茶フィナンシェをもう1トレイ焼く必要があります。",
      },
      price: {
        title: "抹茶ロールの価格変更",
        reply: "抹茶ロールの価格は¥620のままです。",
      },
      allergen: {
        title: "お客様から柚子のタルトのナッツについて質問",
        reply:
          "柚子のタルトのアレルゲン表を送りました。アーモンドプードルが記載されています。",
      },
      testRun: (test) => `テスト実行: ${test}`,
      chat: {
        title: "Portalのチャットでの質問",
        reply: "店舗の記録から質問に答えました。",
      },
      records: "見本の店舗の記録です。",
    },
  }),
);

/** How a Case ended, or where it stands. */
type Ending =
  /** A reply reached the person who asked. */
  | "delivered"
  /** A proposed change waits for a person. */
  | "waiting"
  /** A person approved a change, and the provider confirmed it. */
  | "receipt"
  | "rejected"
  | "failed"
  | "running"
  /** The agent finished, and nothing left the shop. */
  | "done";

type DemoCase = Readonly<{
  caseId: string;
  origin:
    | "portal_chat"
    | "slack"
    | "email"
    | "whatsapp"
    | "direct"
    | "commerce_approval";
  title: string;
  startedAt: number;
  /** For how long the agent worked. */
  minutes: number;
  /** The read tools that the agent called, in order. */
  reads: readonly string[];
  /** The memories that the turn was given. */
  memories: number;
  ending: Ending;
  /** What the agent wrote at the end, if it wrote something. */
  reply: string | null;
  /** The schedule that opened the Case, if one did. */
  bindingId?: string;
}>;

const SCHEDULES = [
  {
    bindingId: "schedule_opening",
    installationId: "installation_agent_sous_chef",
    hour: 6.5,
    title: TEXT.opening.title,
    reads: ["inventory_read", "commerce_entity_context"],
    reply: TEXT.opening.reply,
  },
  {
    bindingId: "schedule_deliveries",
    installationId: "installation_agent_purchasing",
    hour: 9,
    title: TEXT.deliveries.title,
    reads: ["inventory_read", "mail_organization"],
    reply: TEXT.deliveries.reply,
  },
  {
    bindingId: "schedule_closing",
    installationId: "installation_agent_sous_chef",
    hour: 19.25,
    title: TEXT.closing.title,
    reads: ["commerce_merchant_report", "inventory_read", "costs_read"],
    reply: TEXT.closing.reply,
  },
] as const;

/** The runs of the schedules in the last days, the newest first. */
function scheduleCases(now: number): readonly DemoCase[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const cases: DemoCase[] = [];
  for (let day = 0; day < 7; day += 1)
    for (const [index, schedule] of SCHEDULES.entries()) {
      const startedAt = midnight - day * DAY + schedule.hour * HOUR;
      if (startedAt > now) continue;
      // One opening check of this week stopped with a provider error.
      const failed = day === 3 && index === 0;
      cases.push({
        caseId: `case_${schedule.bindingId}_${localDay(startedAt)}`,
        origin: "direct",
        title: schedule.title,
        startedAt,
        minutes: 3 + ((day + index) % 3),
        reads: schedule.reads,
        memories: 2,
        ending: failed ? "failed" : "delivered",
        reply: failed ? null : schedule.reply,
        bindingId: schedule.bindingId,
      });
    }
  return cases;
}

/** The Cases that a person, a customer or a supplier started. */
function askedCases(now: number): readonly DemoCase[] {
  const at = (hoursAgo: number) => now - hoursAgo * HOUR;
  return [
    {
      caseId: "case_butter",
      origin: "portal_chat",
      title: TEXT.butter.title,
      startedAt: at(0.2),
      minutes: 12,
      reads: ["inventory_read", "costs_read"],
      memories: 1,
      ending: "running",
      reply: null,
    },
    {
      caseId: "case_cups",
      origin: "email",
      title: TEXT.cups.title,
      startedAt: at(1.5),
      minutes: 2,
      reads: ["mail_organization", "inventory_read"],
      memories: 1,
      ending: "waiting",
      reply: TEXT.cups.reply,
    },
    {
      caseId: "case_catering",
      origin: "whatsapp",
      title: TEXT.catering.title,
      startedAt: at(3),
      minutes: 4,
      reads: ["commerce_entity_context", "inventory_read"],
      memories: 2,
      ending: "waiting",
      reply: TEXT.catering.reply,
    },
    {
      caseId: "case_refund_2038",
      origin: "slack",
      title: TEXT.refund.title,
      startedAt: at(5),
      minutes: 3,
      reads: ["commerce_entity_context", "commerce_payment_routes_read"],
      memories: 0,
      ending: "receipt",
      reply: TEXT.refund.reply,
    },
    {
      caseId: "case_weekend",
      origin: "portal_chat",
      title: TEXT.weekend.title,
      startedAt: at(7),
      minutes: 9,
      reads: ["commerce_merchant_report", "inventory_read", "costs_read"],
      memories: 3,
      ending: "delivered",
      reply: TEXT.weekend.reply,
    },
    {
      caseId: "case_price_matcha",
      origin: "commerce_approval",
      title: TEXT.price.title,
      startedAt: at(26),
      minutes: 2,
      reads: ["costs_read", "commerce_entity_context"],
      memories: 1,
      ending: "rejected",
      reply: TEXT.price.reply,
    },
    {
      caseId: "case_allergen",
      origin: "whatsapp",
      title: TEXT.allergen.title,
      startedAt: at(29),
      minutes: 1,
      reads: ["commerce_entity_context"],
      memories: 1,
      ending: "delivered",
      reply: TEXT.allergen.reply,
    },
  ];
}

/** The Case of each run of a test. Its page links to the Case. */
function evalRunCases(): readonly DemoCase[] {
  return deliveryRuns().map((run) => ({
    caseId: run.caseId,
    origin: "direct",
    title: TEXT.testRun(DELIVERY_TITLE),
    startedAt: run.startedAt,
    minutes: 4,
    reads: [],
    memories: 1,
    ending: run.state === "failed" ? "failed" : "done",
    reply: null,
  }));
}

function cases(): readonly DemoCase[] {
  const now = Date.now();
  return [...askedCases(now), ...scheduleCases(now), ...evalRunCases()].sort(
    (first, second) => second.startedAt - first.startedAt,
  );
}

/** A Case that another page names and that this list does not hold. */
function otherCase(caseId: string): DemoCase {
  return {
    caseId,
    origin: "portal_chat",
    title: TEXT.chat.title,
    startedAt: Date.now() - 2 * DAY,
    minutes: 2,
    reads: ["commerce_entity_context"],
    memories: 1,
    ending: "delivered",
    reply: TEXT.chat.reply,
  };
}

/** The times of a Case: when the agent stopped and when a person decided. */
function times(from: DemoCase) {
  const agentFrom = from.startedAt + 5_000;
  const agentTo = agentFrom + from.minutes * MINUTE;
  return { agentFrom, agentTo, decidedAt: agentTo + 20 * MINUTE };
}

function decided(ending: Ending): boolean {
  return ending === "receipt" || ending === "rejected";
}

function timelineCase(from: DemoCase): CaseTimelineCase {
  const { agentFrom, agentTo, decidedAt } = times(from);
  const running = from.ending === "running";
  const proposes = from.ending === "waiting" || decided(from.ending);
  const outcome = {
    delivered: { kind: "delivered", at: agentTo },
    waiting: { kind: "waiting", at: agentTo },
    receipt: { kind: "receipt", at: decidedAt + MINUTE },
    rejected: { kind: "rejected", at: decidedAt },
    failed: { kind: "failed", at: agentTo },
    running: { kind: "running", at: agentFrom },
    done: { kind: "done", at: agentTo },
  } as const;
  return {
    caseId: from.caseId,
    origin: from.origin,
    title: from.title,
    startedAt: from.startedAt,
    source: { at: from.startedAt, trigger: triggerOf(from) },
    agent: {
      at: agentFrom,
      role: "coordinator",
      state: running
        ? "running"
        : from.ending === "failed"
          ? "failed"
          : "completed",
    },
    context: {
      at: agentFrom + 4_000,
      memories: from.memories,
      reads: from.reads.length,
    },
    spans: [
      { holder: "agent", from: agentFrom, to: running ? null : agentTo },
      ...(proposes
        ? [
            {
              holder: "person" as const,
              from: agentTo,
              to: decided(from.ending) ? decidedAt : null,
            },
          ]
        : []),
    ],
    outcome: outcome[from.ending],
    receipt: from.ending === "receipt",
    withheld: 0,
    sideCaseOf: null,
  };
}

function triggerOf(from: DemoCase): "connector" | "cue" | "api" {
  if (from.bindingId !== undefined) return "cue";
  return from.origin === "portal_chat" || from.origin === "direct"
    ? "api"
    : "connector";
}

type Step = Readonly<{
  node: OpenCaseExecutionNode;
  /** The node that this one hangs from, and why. */
  under: Readonly<{ nodeId: string; basis: CaseExecutionEdge["basis"] }> | null;
  content: CaseExecutionNodeDetail["content"];
}>;

/** The records of one Case, from its trigger to its outcome. */
function steps(from: DemoCase): readonly Step[] {
  const { agentFrom, agentTo, decidedAt } = times(from);
  const id = from.caseId;
  const session = `session_${id}`;
  const turnId = `turn_${id}`;
  const running = from.ending === "running";
  const failed = from.ending === "failed";
  const text = (role: Step["content"][number]["role"], value: string) => [
    { role, text: value, truncated: false },
  ];
  const trigger = `trigger:${id}`;
  const assignment = `assignment:${id}`;
  const turn = `turn:${id}`;
  const list: Step[] = [
    {
      node: {
        nodeId: trigger,
        kind: "trigger",
        access: "open",
        triggerId: `trigger_${id}`,
        source: triggerOf(from),
        acceptedAt: from.startedAt,
        title: from.title,
      },
      under: null,
      content: text("input", from.title),
    },
    {
      node: {
        nodeId: assignment,
        kind: "assignment",
        access: "open",
        assignmentId: `assignment_${id}`,
        sessionId: session,
        role: "coordinator",
        state: running ? "running" : failed ? "failed" : "completed",
        caseRevision: 2,
        startedAt: agentFrom,
        settledAt: running ? null : agentTo,
        failureCode: failed ? "provider_timeout" : null,
      },
      under: { nodeId: trigger, basis: "context_entry" },
      content: [],
    },
    {
      node: {
        nodeId: turn,
        kind: "turn",
        access: "open",
        sessionId: session,
        turnId,
        state: running ? "running" : failed ? "failed" : "complete",
        startedAt: agentFrom + 2_000,
        failureCode: failed ? "provider_timeout" : null,
        memory:
          from.memories === 0
            ? { kind: "none" }
            : { kind: "admitted", revisions: from.memories },
      },
      under: { nodeId: assignment, basis: "assignment" },
      content: from.reply === null ? [] : text("message", from.reply),
    },
    {
      node: {
        nodeId: `attempt:${id}`,
        kind: "attempt",
        access: "open",
        sessionId: session,
        turnId,
        generation: 1,
        state: running ? "running" : "ended",
        startedAt: agentFrom + 2_000,
        interruptedAt: null,
      },
      under: { nodeId: turn, basis: "turn" },
      content: [],
    },
    ...from.reads.map((tool, index): Step => {
      const startedAt = agentFrom + (index + 1) * 20_000;
      return {
        node: {
          nodeId: `tool:${id}:${String(index + 1)}`,
          kind: "tool_operation",
          access: "open",
          sessionId: session,
          turnId,
          callId: `call_${String(index + 1)}`,
          tool,
          state: "succeeded",
          startedAt,
          settledAt: startedAt + 1_400,
          authority: "read",
          receiptId: null,
          generation: 1,
          settledGeneration: 1,
        },
        under: { nodeId: turn, basis: "turn" },
        content: text("result", TEXT.records),
      };
    }),
  ];
  if (running || failed) return list;

  const proposal = `proposal:${id}`;
  const delivery: Step["node"] = {
    nodeId: `delivery:${id}`,
    kind: "delivery",
    access: "open",
    outputId: `output_${id}`,
    deliveryId: `delivery_${id}`,
    connectorId: `connector_${from.origin}`,
    state: "delivered",
    addressedAt: agentTo,
    receipt: { nativeReceiptId: `receipt_${id}`, deliveredAt: agentTo + 900 },
  };
  if (from.ending === "delivered" || from.ending === "done") {
    list.push({
      node: {
        nodeId: proposal,
        kind: "proposal",
        access: "open",
        proposalId: `proposal_${id}`,
        proposalKind: "observation",
        state: "accepted",
        recordedAt: agentTo,
        title: null,
      },
      under: { nodeId: turn, basis: "turn" },
      content: from.reply === null ? [] : text("entry", from.reply),
    });
    if (from.ending === "delivered")
      list.push({
        node: delivery,
        under: { nodeId: proposal, basis: "proposal" },
        content: from.reply === null ? [] : text("message", from.reply),
      });
    return list;
  }

  // The agent proposed a change, and a person decides it.
  const approval = `approval:${id}`;
  const state = {
    waiting: ["awaiting_approval", "waiting"],
    receipt: ["approved", "approved"],
    rejected: ["rejected", "rejected"],
  } as const;
  const [proposalState, approvalState] = state[from.ending];
  list.push(
    {
      node: {
        nodeId: proposal,
        kind: "proposal",
        access: "open",
        proposalId: `proposal_${id}`,
        proposalKind:
          from.origin === "email" ? "mail_reply" : "commerce_action",
        state: proposalState,
        recordedAt: agentTo,
        title: from.title,
      },
      under: { nodeId: turn, basis: "turn" },
      content: from.reply === null ? [] : text("action", from.reply),
    },
    {
      node: {
        nodeId: approval,
        kind: "approval",
        access: "open",
        approvalId: `approval_${id}`,
        state: approvalState,
        requestedAt: agentTo,
        decidedAt: from.ending === "waiting" ? null : decidedAt,
      },
      under: { nodeId: proposal, basis: "proposal" },
      content: [],
    },
  );
  if (from.ending === "receipt")
    list.push({
      node: {
        nodeId: `effect:${id}`,
        kind: "effect",
        access: "open",
        actionId: `action_${id}`,
        state: "confirmed",
        recordedAt: decidedAt,
        updatedAt: decidedAt + MINUTE,
        receipt: {
          receiptId: `receipt_${id}`,
          status: "confirmed",
          observedAt: decidedAt + MINUTE,
        },
      },
      under: { nodeId: approval, basis: "action" },
      content: from.reply === null ? [] : text("action", from.reply),
    });
  return list;
}

function page(from: DemoCase): CaseExecutionPage {
  const list = steps(from);
  return {
    caseId: from.caseId,
    basis: "basis_demo",
    nodes: list.map((step) => step.node),
    edges: list.flatMap((step) =>
      step.under === null
        ? []
        : [
            {
              from: step.under.nodeId,
              to: step.node.nodeId,
              basis: step.under.basis,
            },
          ],
    ),
    limitations: [],
    nextCursor: null,
  };
}

function scheduleRun(from: DemoCase, bindingId: string): ScheduleRun {
  const schedule = SCHEDULES.find((entry) => entry.bindingId === bindingId);
  return {
    bindingId,
    installationId: schedule?.installationId ?? "",
    windowKey: localDay(from.startedAt),
    dispatchedAt: from.startedAt,
    case: timelineCase(from),
  };
}

/** The Cases of a time window that a read names with `from` and `to`. */
function inWindow(query: URLSearchParams): Readonly<{
  from: number;
  to: number;
  cases: readonly DemoCase[];
}> {
  const { from, to } = windowOf(query);
  return {
    from,
    to,
    cases: cases().filter(
      (entry) => entry.startedAt >= from && entry.startedAt < to,
    ),
  };
}

export const activityArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  const { path, query } = request;
  switch (path) {
    // Nothing waits for an answer in the demo shop.
    case "/decisions":
      return ok({ decisions: [] } satisfies PendingDecisionList);
    case "/case-executions":
      return ok({
        cases: cases()
          .slice(0, 50)
          .map(({ caseId, origin, startedAt, title }) => ({
            caseId,
            origin,
            filedAt: startedAt,
            title,
          })),
      });
    case "/case-executions/timeline": {
      const window = inWindow(query);
      return ok({
        timeline: {
          from: window.from,
          to: window.to,
          cases: window.cases.map(timelineCase),
          truncated: false,
        },
      });
    }
    case "/case-executions/schedule-runs": {
      const window = inWindow(query);
      return ok({
        schedule: {
          from: window.from,
          to: window.to,
          runs: window.cases.flatMap((entry) =>
            entry.bindingId === undefined
              ? []
              : [scheduleRun(entry, entry.bindingId)],
          ),
          withheld: 0,
          truncated: false,
        },
      });
    }
    default: {
      const [, caseId, nodeId] =
        /^\/cases\/([^/]+)\/execution(?:\/nodes\/([^/]+))?$/u.exec(path) ?? [];
      if (caseId === undefined) return null;
      const id = decodeURIComponent(caseId);
      const found = cases().find((entry) => entry.caseId === id);
      const from = found ?? otherCase(id);
      if (nodeId === undefined) return ok({ page: page(from) });
      const step = steps(from).find(
        (entry) => entry.node.nodeId === decodeURIComponent(nodeId),
      );
      return step === undefined
        ? null
        : ok({
            detail: {
              caseId: id,
              node: step.node,
              content: step.content,
              context: [],
            },
          });
    }
  }
};
