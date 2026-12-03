import type { AgentRole } from "@kiji-kinetics/contracts";
import type {
  CaseExecutionCaseRef,
  CaseExecutionContent,
  CaseExecutionEdge,
  CaseExecutionEdgeBasis,
  CaseExecutionLimitation,
  CaseExecutionNode,
  CaseExecutionNodeKind,
  CaseExecutionTurnMemory,
  OpenCaseExecutionNode,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import { TIMELINE_MESSAGES } from "./timeline-messages";

/*
 * The words of the execution of a Case, for the Activity view and the chat's
 * trace (Plan 101). Each function takes the language of the reader; a caller
 * that passes none gets English.
 */
export const EXECUTION_MESSAGES = defineMessages({
  en: {
    kind: {
      trigger: "Request",
      assignment: "Assignment",
      turn: "Turn",
      attempt: "Attempt",
      tool_operation: "Tool operation",
      proposal: "Proposal",
      approval: "Approval wait",
      effect: "Effect",
      delivery: "Delivery",
    } satisfies Record<CaseExecutionNodeKind, string>,
    withheldNode: (kind: string) => `${kind} (withheld)`,
    requestFrom: (source: string) => `Request from ${source}`,
    attemptNumber: (generation: number) => `Attempt ${String(generation)}`,
    governedEffect: "Governed effect",
    role: {
      coordinator: "Coordinator assignment",
      specialist: "Specialist assignment",
    } satisfies Record<AgentRole, string>,
    source: {
      connector: "a connected channel",
      cue: "an automation",
      api: "the Portal",
    },
    proposalKind: {
      observation: "Proposed reply or note",
      commerce_action: "Proposed commerce action",
      mail_reply: "Proposed email reply",
    },
    status: {
      withheld: "Withheld",
      accepted: "Accepted",
      notStarted: "Not started",
      completed: "Completed",
      cancelled: "Cancelled",
      budgetUsedUp: "Budget used up",
      stateNotRecorded: "State not recorded",
      interrupted: "Interrupted",
      ended: "Ended",
      noResultRecorded: "No result recorded",
      succeeded: "Succeeded",
      outOfDate: "Out of date",
      rejected: "Rejected",
      waitingForApproval: "Waiting for approval",
      approved: "Approved",
      sent: "Sent",
      closed: "Closed",
      resultUnknown: "Result unknown",
      waitingForPerson: "Waiting for a person",
      declined: "Declined",
      expired: "Expired",
      notApprovedYet: "Not approved yet",
      approvedNotRun: "Approved, not run",
      confirmed: "Confirmed",
      delivered: "Delivered",
      notDeliveredYet: "Not delivered yet",
    },
    basis: {
      context_entry: "was given what this produced",
      assignment: "names this assignment",
      turn: "names this turn",
      tool_call: "names this tool call",
      proposal: "names this proposal",
      action: "names this governed action",
    } satisfies Record<CaseExecutionEdgeBasis, string>,
    limitation: {
      tool_attempt_unrecorded:
        "An older tool operation does not name the attempt that ran it. It is linked to its turn only.",
      effect_attempts_unrecorded:
        "A governed effect keeps its latest state only. Each try to run it is not recorded.",
      delivery_attempts_unrecorded:
        "A delivery keeps its latest state only. Each try to send it is not recorded.",
      mail_proposal_origin_unrecorded:
        "An email reply proposal does not name the turn or the tool call that made it. It is shown with no link.",
      proposal_tool_call_unrecorded:
        "An older commerce proposal does not name the tool call that made it. It is linked to its turn.",
      session_unavailable:
        "The records of one or more assignments could not be read. Their turns are absent.",
      effect_unavailable:
        "The governed action records could not be read. Effects are absent.",
      truncated: "This Case holds more records than this view shows.",
      record_invalid:
        "A stored record has a value that this view cannot show. Its record appears with its kind only.",
    } satisfies Record<CaseExecutionLimitation, string>,
    memory: {
      unrecorded: "Memory: no record",
      none: "Memory: none applied",
      admitted: (revisions: number) => `Memory: ${String(revisions)} used`,
      limitedNone: "Memory: none used, some left out (size limit)",
      limited: (revisions: number) =>
        `Memory: ${String(revisions)} used, more left out (size limit)`,
      deadline: "Memory: not read in time",
      readFailed: "Memory: read failed",
    },
    contentRole: {
      arguments: "Arguments",
      result: "Result",
      entry: "Proposed entry",
      message: "Message",
      action: "Action",
    },
    origin: {
      portal_chat: "Chat",
      slack: "Slack",
      email: "Email",
      whatsapp: "WhatsApp",
      direct: "Automation",
      inbox_assistant: "Inbox",
      commerce_approval: "Orders",
      canvas_chat: "Canvas chat",
      other: "Other",
    },
    originCase: (origin: string) => `${origin} case`,
    fact: {
      accepted: "Accepted",
      session: "Session",
      started: "Started",
      settled: "Settled",
      failureCode: "Failure code",
      runtimeGeneration: "Runtime generation",
      interrupted: "Interrupted",
      tool: "Tool",
      call: "Call",
      called: "Called",
      calledIn: "Called in",
      resultAccepted: "Result accepted",
      resultAcceptedIn: "Result accepted in",
      receipt: "Receipt",
      recorded: "Recorded",
      approvalRequest: "Approval request",
      requested: "Requested",
      decided: "Decided",
      governedAction: "Governed action",
      lastChange: "Last change",
      providerStatus: "Provider status",
      output: "Output",
      connector: "Connector",
      addressed: "Addressed",
      delivered: "Delivered",
    },
  },
  ja: {
    kind: {
      trigger: "リクエスト",
      assignment: "割り当て",
      turn: "ターン",
      attempt: "試行",
      tool_operation: "ツール操作",
      proposal: "提案",
      approval: "承認待ち",
      effect: "処理",
      delivery: "配信",
    },
    withheldNode: (kind) => `${kind}（非表示）`,
    requestFrom: (source) => `${source}からのリクエスト`,
    attemptNumber: (generation) => `試行${String(generation)}`,
    governedEffect: "承認付きの処理",
    role: {
      coordinator: "コーディネーターへの割り当て",
      specialist: "専門エージェントへの割り当て",
    },
    source: {
      connector: "接続したチャネル",
      cue: "自動化",
      api: "Portal",
    },
    proposalKind: {
      observation: "返信またはメモの提案",
      commerce_action: "販売の操作の提案",
      mail_reply: "メール返信の提案",
    },
    status: {
      withheld: "非表示",
      accepted: "受付済み",
      notStarted: "未開始",
      completed: "完了",
      cancelled: "キャンセル済み",
      budgetUsedUp: "予算切れ",
      stateNotRecorded: "状態の記録なし",
      interrupted: "中断",
      ended: "終了",
      noResultRecorded: "結果の記録なし",
      succeeded: "成功",
      outOfDate: "古い内容",
      rejected: "却下",
      waitingForApproval: "承認待ち",
      approved: "承認済み",
      sent: "送信済み",
      closed: "クローズ済み",
      resultUnknown: "結果不明",
      waitingForPerson: "スタッフの対応待ち",
      declined: "却下済み",
      expired: "期限切れ",
      notApprovedYet: "未承認",
      approvedNotRun: "承認済み・未実行",
      confirmed: "確定",
      delivered: "配信済み",
      notDeliveredYet: "未配信",
    },
    basis: {
      context_entry: "これが作った内容を受け取りました",
      assignment: "この割り当てを参照しています",
      turn: "このターンを参照しています",
      tool_call: "このツール呼び出しを参照しています",
      proposal: "この提案を参照しています",
      action: "この承認付きの操作を参照しています",
    },
    limitation: {
      tool_attempt_unrecorded:
        "古いツール操作には、実行した試行の記録がありません。ターンにだけリンクしています。",
      effect_attempts_unrecorded:
        "承認付きの処理は、最新の状態だけを保存します。実行の各試行は記録されません。",
      delivery_attempts_unrecorded:
        "配信は、最新の状態だけを保存します。送信の各試行は記録されません。",
      mail_proposal_origin_unrecorded:
        "メール返信の提案には、それを作ったターンやツール呼び出しの記録がありません。リンクなしで表示しています。",
      proposal_tool_call_unrecorded:
        "古い販売の提案には、それを作ったツール呼び出しの記録がありません。ターンにリンクしています。",
      session_unavailable:
        "1件以上の割り当ての記録を読み込めませんでした。そのターンは表示されません。",
      effect_unavailable:
        "承認付きの操作の記録を読み込めませんでした。処理は表示されません。",
      truncated:
        "このケースには、この画面に表示できる数より多くの記録があります。",
      record_invalid:
        "保存された記録に、この画面で表示できない値があります。その記録は種類だけを表示します。",
    },
    memory: {
      unrecorded: "メモリー: 記録なし",
      none: "メモリー: 適用なし",
      admitted: (revisions) => `メモリー: ${String(revisions)}件を使用`,
      limitedNone: "メモリー: 使用なし、一部を除外（サイズの上限）",
      limited: (revisions) =>
        `メモリー: ${String(revisions)}件を使用、ほかは除外（サイズの上限）`,
      deadline: "メモリー: 時間内に読み込めませんでした",
      readFailed: "メモリー: 読み込みに失敗",
    },
    contentRole: {
      arguments: "引数",
      result: "結果",
      entry: "提案された項目",
      message: "メッセージ",
      action: "操作",
    },
    origin: {
      portal_chat: "チャット",
      slack: "Slack",
      email: "メール",
      whatsapp: "WhatsApp",
      direct: "自動化",
      inbox_assistant: "受信トレイ",
      commerce_approval: "注文",
      canvas_chat: "キャンバスのチャット",
      other: "その他",
    },
    originCase: (origin) => `${origin}のケース`,
    fact: {
      accepted: "受付日時",
      session: "セッション",
      started: "開始日時",
      settled: "完了日時",
      failureCode: "エラーコード",
      runtimeGeneration: "実行環境の世代",
      interrupted: "中断日時",
      tool: "ツール",
      call: "呼び出し",
      called: "呼び出し日時",
      calledIn: "呼び出した試行",
      resultAccepted: "結果の受付日時",
      resultAcceptedIn: "結果を受け付けた試行",
      receipt: "受領番号",
      recorded: "記録日時",
      approvalRequest: "承認リクエスト",
      requested: "リクエスト日時",
      decided: "判断日時",
      governedAction: "承認付きの操作",
      lastChange: "最終変更",
      providerStatus: "プロバイダーの状態",
      output: "出力",
      connector: "コネクター",
      addressed: "宛先の決定日時",
      delivered: "配信日時",
    },
  },
});

/** A whole projection, as the page holds it after it read every page. */
export type CaseExecution = Readonly<{
  caseId: string;
  nodes: readonly CaseExecutionNode[];
  edges: readonly CaseExecutionEdge[];
  limitations: readonly CaseExecutionLimitation[];
}>;

export function kindLabel(
  kind: CaseExecutionNodeKind,
  language: Language,
): string {
  return EXECUTION_MESSAGES[language].kind[kind];
}

/**
 * Whether the name of a node already says its kind ("Turn", "Attempt 2",
 * "Research assignment", "Tool operation (withheld)"), so that the kind is not
 * written again beside it. Only an open tool operation is named by its tool.
 */
export function titleNamesKind(node: CaseExecutionNode): boolean {
  return node.access === "withheld" || node.kind !== "tool_operation";
}

/** The short name of one node. A withheld node has no name of its own. */
export function nodeTitle(node: CaseExecutionNode, language: Language): string {
  const messages = EXECUTION_MESSAGES[language];
  if (node.access === "withheld")
    return messages.withheldNode(messages.kind[node.kind]);
  switch (node.kind) {
    case "trigger":
      return messages.requestFrom(messages.source[node.source]);
    case "assignment":
      return messages.role[node.role];
    case "turn":
      return messages.kind.turn;
    case "attempt":
      return messages.attemptNumber(node.generation);
    case "tool_operation":
      return node.tool;
    case "proposal":
      return messages.proposalKind[node.proposalKind];
    case "approval":
      return messages.kind.approval;
    case "effect":
      return messages.governedEffect;
    case "delivery":
      return messages.kind.delivery;
    default:
      return assertNever(node);
  }
}

/**
 * How one node stands, in the page's status vocabulary. An approval wait is
 * shown as waiting for a person, never as work in progress. An unknown
 * provider result is shown as unknown, never as a failure.
 */
export function nodeStatus(
  node: CaseExecutionNode,
  language: Language,
): StatusChipStatus {
  const words = EXECUTION_MESSAGES[language].status;
  const { running, failed } = TIMELINE_MESSAGES[language];
  if (node.access === "withheld")
    return { kind: "neutral", label: words.withheld };
  switch (node.kind) {
    case "trigger":
      return { kind: "neutral", label: words.accepted };
    case "assignment":
      switch (node.state) {
        case "assigned":
          return { kind: "neutral", label: words.notStarted };
        case "running":
          return { kind: "info", label: running };
        case "completed":
          return { kind: "success", label: words.completed };
        case "cancelled":
          return { kind: "neutral", label: words.cancelled };
        case "failed":
          return { kind: "danger", label: failed };
        case "budget_exhausted":
          return { kind: "warning", label: words.budgetUsedUp };
        default:
          return assertNever(node);
      }
    case "turn":
      switch (node.state) {
        case "running":
          return { kind: "info", label: running };
        case "complete":
          return { kind: "success", label: words.completed };
        case "failed":
          return { kind: "danger", label: failed };
        case "unrecorded":
          return { kind: "neutral", label: words.stateNotRecorded };
        default:
          return assertNever(node);
      }
    case "attempt":
      switch (node.state) {
        case "running":
          return { kind: "info", label: running };
        case "interrupted":
          return { kind: "warning", label: words.interrupted };
        case "ended":
          return { kind: "neutral", label: words.ended };
        default:
          return assertNever(node);
      }
    case "tool_operation":
      switch (node.state) {
        case "started":
          return { kind: "warning", label: words.noResultRecorded };
        case "succeeded":
          return { kind: "success", label: words.succeeded };
        case "failed":
          return { kind: "danger", label: failed };
        default:
          return assertNever(node);
      }
    case "proposal":
      switch (node.state) {
        case "accepted":
          return { kind: "success", label: words.accepted };
        case "rebase_required":
          return { kind: "warning", label: words.outOfDate };
        case "rejected":
          return { kind: "danger", label: words.rejected };
        case "awaiting_approval":
          return { kind: "warning", label: words.waitingForApproval };
        case "approved":
          return { kind: "info", label: words.approved };
        case "sent":
          return { kind: "success", label: words.sent };
        case "closed":
          return { kind: "neutral", label: words.closed };
        case "unresolved":
          return { kind: "warning", label: words.resultUnknown };
        default:
          return assertNever(node);
      }
    case "approval":
      switch (node.state) {
        case "waiting":
          return { kind: "warning", label: words.waitingForPerson };
        case "approved":
          return { kind: "success", label: words.approved };
        case "rejected":
          return { kind: "neutral", label: words.declined };
        case "expired":
          return { kind: "neutral", label: words.expired };
        default:
          return assertNever(node);
      }
    case "effect":
      switch (node.state) {
        case "proposed":
        case "approval_requested":
          return { kind: "neutral", label: words.notApprovedYet };
        case "signed":
          return { kind: "info", label: words.approvedNotRun };
        case "executing":
          return { kind: "info", label: running };
        case "confirmed":
          return { kind: "success", label: words.confirmed };
        case "failed":
          return { kind: "danger", label: failed };
        case "rejected":
          return { kind: "neutral", label: words.declined };
        case "expired":
          return { kind: "neutral", label: words.expired };
        case "indeterminate":
          return { kind: "warning", label: words.resultUnknown };
        default:
          return assertNever(node);
      }
    case "delivery":
      return node.state === "delivered"
        ? { kind: "success", label: words.delivered }
        : { kind: "info", label: words.notDeliveredYet };
    default:
      return assertNever(node);
  }
}

/** The recorded reference an edge stands for, as a sentence part. */
export function basisLabel(
  basis: CaseExecutionEdgeBasis,
  language: Language,
): string {
  return EXECUTION_MESSAGES[language].basis[basis];
}

export function limitationSentence(
  limitation: CaseExecutionLimitation,
  language: Language,
): string {
  return EXECUTION_MESSAGES[language].limitation[limitation];
}

/**
 * What became of Memory for one turn, as one line. A read that did not
 * complete and a turn with no record are never worded as "none".
 */
export function memorySentence(
  memory: CaseExecutionTurnMemory,
  language: Language,
): string {
  const words = EXECUTION_MESSAGES[language].memory;
  switch (memory.kind) {
    case "unrecorded":
      return words.unrecorded;
    case "none":
      return words.none;
    case "admitted":
      return words.admitted(memory.revisions);
    case "limited":
      return memory.revisions === 0
        ? words.limitedNone
        : words.limited(memory.revisions);
    case "unavailable":
      switch (memory.reason) {
        case "deadline":
          return words.deadline;
        case "read_failed":
          return words.readFailed;
        default:
          return assertNever(memory);
      }
    default:
      return assertNever(memory);
  }
}

export function contentRoleLabel(
  role: CaseExecutionContent["role"],
  language: Language,
): string {
  const messages = EXECUTION_MESSAGES[language];
  switch (role) {
    case "input":
      return messages.kind.trigger;
    case "arguments":
    case "result":
    case "entry":
    case "message":
    case "action":
      return messages.contentRole[role];
    default:
      return assertNever(role);
  }
}

export function originLabel(origin: string, language: Language): string {
  const words = EXECUTION_MESSAGES[language].origin;
  switch (origin) {
    case "portal_chat":
    case "slack":
    case "email":
    case "whatsapp":
    case "direct":
    case "inbox_assistant":
    case "commerce_approval":
    case "canvas_chat":
      return words[origin];
    default:
      return words.other;
  }
}

export function caseLabel(
  entry: CaseExecutionCaseRef,
  language: Language,
): string {
  return (
    entry.title ??
    EXECUTION_MESSAGES[language].originCase(originLabel(entry.origin, language))
  );
}

/** The facts of an open node, as label and value pairs for its detail. */
export function nodeFacts(
  node: OpenCaseExecutionNode,
  language: Language,
): readonly Readonly<{ label: string; value: string; time?: number }>[] {
  const messages = EXECUTION_MESSAGES[language];
  const { fact, kind } = messages;
  const time = (label: string, value: number | null) =>
    value === null ? [] : [{ label, value: "", time: value }];
  const attemptOf = (label: string, generation: number | null) =>
    generation === null
      ? []
      : [{ label, value: messages.attemptNumber(generation) }];
  switch (node.kind) {
    case "trigger":
      return [
        { label: kind.trigger, value: node.triggerId },
        ...time(fact.accepted, node.acceptedAt),
      ];
    case "assignment":
      return [
        { label: kind.assignment, value: node.assignmentId },
        { label: fact.session, value: node.sessionId },
        ...time(fact.started, node.startedAt),
        ...time(fact.settled, node.settledAt),
        ...(node.failureCode === null
          ? []
          : [{ label: fact.failureCode, value: node.failureCode }]),
      ];
    case "turn":
      return [
        { label: kind.turn, value: node.turnId },
        { label: fact.session, value: node.sessionId },
        ...time(fact.started, node.startedAt),
        ...(node.failureCode === null
          ? []
          : [{ label: fact.failureCode, value: node.failureCode }]),
      ];
    case "attempt":
      return [
        { label: fact.runtimeGeneration, value: String(node.generation) },
        ...time(fact.started, node.startedAt),
        ...time(fact.interrupted, node.interruptedAt),
      ];
    case "tool_operation":
      return [
        { label: fact.tool, value: node.tool },
        { label: fact.call, value: node.callId },
        ...time(fact.called, node.startedAt),
        ...attemptOf(fact.calledIn, node.generation),
        ...time(fact.resultAccepted, node.settledAt),
        ...(node.settledGeneration === node.generation
          ? []
          : attemptOf(fact.resultAcceptedIn, node.settledGeneration)),
        ...(node.receiptId === null
          ? []
          : [{ label: fact.receipt, value: node.receiptId }]),
      ];
    case "proposal":
      return [
        { label: kind.proposal, value: node.proposalId },
        ...time(fact.recorded, node.recordedAt),
      ];
    case "approval":
      return [
        { label: fact.approvalRequest, value: node.approvalId },
        ...time(fact.requested, node.requestedAt),
        ...time(fact.decided, node.decidedAt),
      ];
    case "effect":
      return [
        { label: fact.governedAction, value: node.actionId },
        ...time(fact.recorded, node.recordedAt),
        ...time(fact.lastChange, node.updatedAt),
        ...(node.receipt === null
          ? []
          : [
              { label: fact.receipt, value: node.receipt.receiptId },
              { label: fact.providerStatus, value: node.receipt.status },
            ]),
      ];
    case "delivery":
      return [
        { label: fact.output, value: node.outputId },
        { label: fact.connector, value: node.connectorId },
        ...time(fact.addressed, node.addressedAt),
        ...(node.receipt === null
          ? []
          : [
              { label: fact.receipt, value: node.receipt.nativeReceiptId },
              ...time(fact.delivered, node.receipt.deliveredAt),
            ]),
      ];
    default:
      return assertNever(node);
  }
}

export type PlacedNode = Readonly<{
  node: CaseExecutionNode;
  /** The column: one more than the deepest node it has an edge from. */
  layer: number;
  /** The row inside its column. */
  row: number;
}>;

/**
 * Places every node for the graph. A node's column is one more than the
 * deepest node a recorded edge comes from, so an edge always points to the
 * right. Nodes with no recorded link to each other can share a column: that
 * is how independent branches show side by side. The order inside a column
 * is the order the projection returned. Time places nothing.
 */
export function placeExecution(
  execution: CaseExecution,
): readonly PlacedNode[] {
  const incoming = new Map<string, string[]>();
  for (const edge of execution.edges) {
    const from = incoming.get(edge.to) ?? [];
    from.push(edge.from);
    incoming.set(edge.to, from);
  }
  const layerOf = new Map<string, number>();
  const visiting = new Set<string>();
  const layer = (nodeId: string): number => {
    const known = layerOf.get(nodeId);
    if (known !== undefined) return known;
    // The records hold no cycle. A repeated visit would be one, so it stops.
    if (visiting.has(nodeId)) return 0;
    visiting.add(nodeId);
    let deepest = -1;
    for (const from of incoming.get(nodeId) ?? [])
      deepest = Math.max(deepest, layer(from));
    visiting.delete(nodeId);
    layerOf.set(nodeId, deepest + 1);
    return deepest + 1;
  };
  // Inside a column a node sits near the nodes its edges come from, so the
  // links cross less. Nodes with no such order keep the projection's order.
  const columns = new Map<number, CaseExecutionNode[]>();
  for (const node of execution.nodes) {
    const column = layer(node.nodeId);
    columns.set(column, [...(columns.get(column) ?? []), node]);
  }
  const rowOf = new Map<string, number>();
  const placed: PlacedNode[] = [];
  for (const column of [...columns.keys()].sort(
    (left, right) => left - right,
  )) {
    const weight = (node: CaseExecutionNode): number => {
      const rows = (incoming.get(node.nodeId) ?? []).flatMap((from) => {
        const row = rowOf.get(from);
        return row === undefined ? [] : [row];
      });
      return rows.length === 0
        ? Number.MAX_SAFE_INTEGER
        : rows.reduce((sum, row) => sum + row, 0) / rows.length;
    };
    const ordered = (columns.get(column) ?? [])
      .map((node, index) => ({ node, index, weight: weight(node) }))
      .sort(
        (left, right) => left.weight - right.weight || left.index - right.index,
      );
    ordered.forEach((entry, row) => {
      rowOf.set(entry.node.nodeId, row);
      placed.push({ node: entry.node, layer: column, row });
    });
  }
  return placed;
}

/** The nodes an edge leads into `nodeId` from, with each edge's basis. */
export function linksInto(
  execution: CaseExecution,
  nodeId: string,
): readonly Readonly<{
  from: CaseExecutionNode;
  basis: CaseExecutionEdgeBasis;
}>[] {
  const byId = new Map(execution.nodes.map((node) => [node.nodeId, node]));
  return execution.edges.flatMap((edge) => {
    const from = edge.to === nodeId ? byId.get(edge.from) : undefined;
    return from === undefined ? [] : [{ from, basis: edge.basis }];
  });
}

export function countWithheld(execution: CaseExecution): number {
  return execution.nodes.filter((node) => node.access === "withheld").length;
}
