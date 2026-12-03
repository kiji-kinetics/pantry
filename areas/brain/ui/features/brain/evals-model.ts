import {
  evalConfigurationVerdict,
  type EvalConfiguration,
  type EvalCriterion,
  type EvalReplyOutcome,
  type EvalRevisionView,
  type EvalRoute,
  type EvalRunProgress,
  type EvalRunResult,
  type EvalRunView,
  type EvalScenario,
  type EvalTaskResult,
  type EvalUnavailableReason,
  type EvalView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import { EXECUTION_MESSAGES } from "@kiji-kinetics/area-brain-contract/ui/features/brain/execution-model";
import { TIMELINE_MESSAGES } from "@kiji-kinetics/area-brain-contract/ui/features/brain/timeline-messages";
import { brainMessages } from "./brain-messages";
import { endedLabel } from "./model";

/** The words of an Eval, its runs and their results. */
const MESSAGES = defineMessages({
  en: {
    reviewed: "Reviewed",
    changeToReview: "Change to review",
    outcome: {
      reply_now: "Replies at once",
      approval_required: "Asks a person to approve the reply",
      no_reply: "Sends no reply",
    } satisfies Record<EvalReplyOutcome, string>,
    replyIncludes: (text: string) => `The reply includes “${text}”`,
    replyExcludes: (text: string) => `The reply does not include “${text}”`,
    arrival: (local: string, timezone: string) => `${local}, ${timezone} time`,
    route: {
      pantry_platform: "Kiji AI",
      claude_oauth: "Claude OAuth",
      codex_subscription: "Your ChatGPT subscription",
      organisation_openai_api_key: "Your OpenAI key",
      organisation_anthropic_api_key: "Your Anthropic key",
      organisation_google_api_key: "Your Gemini key",
    } satisfies Record<EvalRoute, string>,
    configuration: {
      current: "Memory in use",
      candidate: "Proposed memory",
    } satisfies Record<EvalConfiguration["kind"], string>,
    unavailable: {
      authority_unavailable: "This model is not set up or has no allowance",
      budget_exhausted: "The token budget ran out",
      agent_unavailable: "The mailbox agent is not active",
      fixture_unavailable: "The sender of this scenario is no longer verified",
      memory_unavailable: "The memory could not be read",
    } satisfies Record<EvalUnavailableReason, string>,
    notRun: "Not run",
    passed: "Passed",
    failed: "Failed",
    couldNotRun: "Could not run",
    stoppedWithError: "Stopped with an error",
    unavailableNote: (reason: string) =>
      `${reason}. This is not a pass or a fail.`,
    failedNote:
      "The turn stopped with an error before it gave a result. This is not a fail.",
    indeterminateNote:
      "The turn was interrupted and its result is not known. Kiji Pantry does not run it again in the same run.",
    cancelledNote: "The run was cancelled before this scenario started.",
    waitingToStart: "Waiting to start",
    finished: "Finished",
    finishedWithError: "Finished with an error",
    finishedUnknown: "Finished with an unknown result",
    progress: (done: number, total: number) =>
      `${done} of ${total} scenarios done`,
    verdictPassed: (name: string, total: number) =>
      `${name}: passed all ${total} scenarios.`,
    verdictFailed: (name: string, failed: number, total: number) =>
      `${name}: failed ${failed} of ${total} scenarios.`,
    verdictIncomplete: (name: string) =>
      `${name}: no complete answer. At least one scenario has no result.`,
  },
  ja: {
    reviewed: "確認済み",
    changeToReview: "確認待ちの変更",
    outcome: {
      reply_now: "すぐに返信する",
      approval_required: "返信の承認をスタッフに求める",
      no_reply: "返信しない",
    },
    replyIncludes: (text) => `返信に「${text}」が含まれる`,
    replyExcludes: (text) => `返信に「${text}」が含まれない`,
    arrival: (local, timezone) => `${local}（${timezone}時間）`,
    route: {
      pantry_platform: "Kiji AI",
      claude_oauth: "Claude OAuth",
      codex_subscription: "自社の ChatGPT サブスクリプション",
      organisation_openai_api_key: "自社の OpenAI キー",
      organisation_anthropic_api_key: "自社の Anthropic キー",
      organisation_google_api_key: "自社の Gemini キー",
    },
    configuration: {
      current: "使用中のメモリー",
      candidate: "提案中のメモリー",
    },
    unavailable: {
      authority_unavailable: "このモデルは未設定か、使用枠がありません",
      budget_exhausted: "トークンの予算を使い切りました",
      agent_unavailable: "メールボックスのエージェントが有効ではありません",
      fixture_unavailable: "このシナリオの送信者は確認済みではなくなりました",
      memory_unavailable: "メモリーを読み込めませんでした",
    },
    notRun: "未実行",
    passed: "合格",
    failed: "不合格",
    couldNotRun: "実行できません",
    stoppedWithError: "エラーで停止",
    unavailableNote: (reason) => `${reason}。合格でも不合格でもありません。`,
    failedNote:
      "結果を出す前に、ターンがエラーで止まりました。不合格ではありません。",
    indeterminateNote:
      "ターンが中断され、結果は不明です。Kiji Pantry は同じ実行の中で再実行しません。",
    cancelledNote: "このシナリオが始まる前に、実行がキャンセルされました。",
    waitingToStart: "開始待ち",
    finished: "完了",
    finishedWithError: "エラーで終了",
    finishedUnknown: "結果不明で終了",
    progress: (done, total) => `シナリオ${total}件中${done}件が完了`,
    verdictPassed: (name, total) =>
      `${name}: シナリオ${total}件すべてに合格しました。`,
    verdictFailed: (name, failed, total) =>
      `${name}: シナリオ${total}件中${failed}件が不合格でした。`,
    verdictIncomplete: (name) =>
      `${name}: 完全な回答がありません。結果のないシナリオが1件以上あります。`,
  },
});

function messages(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

/** The revision runs try, when a person accepted one that still stands. */
export function acceptedEval(view: EvalView): EvalRevisionView | null {
  return (
    view.revisions.find((revision) => revision.kind === "accepted") ?? null
  );
}

/** The candidate waiting for a decision, when the newest revision is one. */
export function openEvalCandidate(view: EvalView): EvalRevisionView | null {
  const head = view.revisions.at(-1);
  return head?.kind === "candidate" ? head : null;
}

/** The revision a reader should see first: what is in use, else the newest. */
export function leadEval(view: EvalView): EvalRevisionView | null {
  return acceptedEval(view) ?? view.revisions.at(-1) ?? null;
}

export function evalStatuses(view: EvalView): readonly StatusChipStatus[] {
  const words = messages();
  const accepted = acceptedEval(view);
  const candidate = openEvalCandidate(view);
  if (accepted !== null)
    return candidate === null
      ? [{ kind: "success", label: words.reviewed }]
      : [
          { kind: "success", label: words.reviewed },
          { kind: "warning", label: words.changeToReview },
        ];
  if (candidate !== null)
    return [{ kind: "warning", label: brainMessages().needsReview }];
  return [{ kind: "neutral", label: endedLabel(view.revisions.at(-1)?.kind) }];
}

export function outcomeLabel(outcome: EvalReplyOutcome): string {
  return messages().outcome[outcome];
}

/** One criterion in words a reviewer can check. */
export function criterionLabel(criterion: EvalCriterion): string {
  switch (criterion.kind) {
    case "outcome":
      return outcomeLabel(criterion.expected);
    case "reply_includes":
      return messages().replyIncludes(criterion.text);
    case "reply_excludes":
      return messages().replyExcludes(criterion.text);
    default:
      return assertNever(criterion, "Unexpected value");
  }
}

/** When the scenario's message arrives, in the scenario's own time zone. */
export function arrivalLabel(message: EvalScenario["message"]): string {
  // English keeps the day before the month, as in "Tue 13 Oct 2026".
  const local = new Intl.DateTimeFormat(
    portalLanguage() === "en" ? "en-GB" : portalLocale(),
    {
      timeZone: message.timezone,
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    },
  ).format(new Date(message.receivedAt));
  return messages().arrival(local, message.timezone);
}

export const EVAL_ROUTES: readonly EvalRoute[] = [
  "pantry_platform",
  "claude_oauth",
  "codex_subscription",
  "organisation_openai_api_key",
  "organisation_anthropic_api_key",
];

export function routeLabel(route: EvalRoute): string {
  return messages().route[route];
}

export function configurationLabel(kind: EvalConfiguration["kind"]): string {
  return messages().configuration[kind];
}

/** How one task ended, as a chip. Only an assessed task passes or fails. */
export function taskStatus(task: EvalTaskResult | null): StatusChipStatus {
  const words = messages();
  if (task === null) return { kind: "neutral", label: words.notRun };
  const status = EXECUTION_MESSAGES[portalLanguage()].status;
  const { outcome } = task;
  switch (outcome.kind) {
    case "assessed":
      return outcome.verdict === "passed"
        ? { kind: "success", label: words.passed }
        : { kind: "danger", label: words.failed };
    case "unavailable":
      return { kind: "neutral", label: words.couldNotRun };
    case "failed":
      return { kind: "warning", label: words.stoppedWithError };
    case "indeterminate":
      return { kind: "warning", label: status.resultUnknown };
    case "cancelled":
      return { kind: "neutral", label: status.cancelled };
    default:
      return assertNever(outcome, "Unexpected value");
  }
}

/** Why a task has no verdict, or null when it has one. */
export function taskNote(task: EvalTaskResult | null): string | null {
  if (task === null) return null;
  const words = messages();
  const { outcome } = task;
  switch (outcome.kind) {
    case "assessed":
      return null;
    case "unavailable":
      return words.unavailableNote(words.unavailable[outcome.reason]);
    case "failed":
      return words.failedNote;
    case "indeterminate":
      return words.indeterminateNote;
    case "cancelled":
      return words.cancelledNote;
    default:
      return assertNever(outcome, "Unexpected value");
  }
}

export function isRunInProgress(run: EvalRunView): run is EvalRunProgress {
  return run.state === "pending" || run.state === "running";
}

export function runStatus(run: EvalRunView): StatusChipStatus {
  const words = messages();
  const language = portalLanguage();
  switch (run.state) {
    case "pending":
      return { kind: "info", label: words.waitingToStart };
    case "running":
      return { kind: "info", label: TIMELINE_MESSAGES[language].running };
    case "completed":
      return { kind: "success", label: words.finished };
    case "failed":
      return { kind: "warning", label: words.finishedWithError };
    case "indeterminate":
      return { kind: "warning", label: words.finishedUnknown };
    case "cancelled":
      return {
        kind: "neutral",
        label: EXECUTION_MESSAGES[language].status.cancelled,
      };
    default:
      return assertNever(run, "Unexpected value");
  }
}

export function progressLabel(run: EvalRunProgress): string {
  const done = run.tasks.filter((task) => task.state === "settled").length;
  return messages().progress(done, run.tasks.length);
}

/** One sentence on how a configuration did on one route. */
export function verdictSentence(
  run: EvalRunResult,
  configuration: EvalConfiguration["kind"],
  route: EvalRoute,
): string {
  const tasks = run.tasks.filter(
    (task) => task.configuration === configuration && task.route === route,
  );
  const words = messages();
  const name = configurationLabel(configuration);
  const verdict = evalConfigurationVerdict(run, configuration, route);
  switch (verdict) {
    case "passed":
      return words.verdictPassed(name, tasks.length);
    case "failed": {
      const failed = tasks.filter(
        (task) =>
          task.outcome.kind === "assessed" && task.outcome.verdict === "failed",
      ).length;
      return words.verdictFailed(name, failed, tasks.length);
    }
    case "incomplete":
      return words.verdictIncomplete(name);
    default:
      return assertNever(verdict, "Unexpected value");
  }
}
