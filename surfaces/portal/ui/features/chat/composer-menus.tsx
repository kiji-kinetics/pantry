import React from "react";
import { ShieldCheck } from "lucide-react";
import type { ChatTurnUsage, CodexAllowance } from "@kiji-kinetics/control-api";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Ring, ShareBar } from "@kiji-kinetics/ui/charts";
import { formatFutureRelativeTime } from "@kiji-kinetics/ui/formatting";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import "./composer-menus.css";

const MENU_MESSAGES = defineMessages({
  en: {
    workspaceAccess: "Workspace access",
    accessRules: "Workspace grants and approval rules apply to this chat.",
    manageAccess: "Manage access permissions",
    contextWindow: "Context window",
    contextUsed: (percent: string) => `Context window: ${percent} used`,
    percentUsed: (percent: string) => `${percent} used`,
    tokensOf: (used: string, window: string) => `${used} of ${window} tokens`,
    tokens: (count: string) => `${count} tokens`,
    notMeasured: "Pantry measures the context after the next answer.",
    instructions: "Instructions and tools",
    conversation: "Conversation",
    free: "Free",
    usage: "Usage",
    thisChat: "This chat",
    chatGptPlan: "ChatGPT plan",
    left: (percent: string) => `${percent} left`,
    resets: (when: string) => `Resets ${when}`,
    notReported: "ChatGPT has not reported the plan's limits yet.",
    weeklyLimit: "Weekly limit",
    daysLimit: (days: number) => `${days}-day limit`,
    hoursLimit: (hours: number) => `${hours}-hour limit`,
    minutesLimit: (minutes: number) => `${minutes}-minute limit`,
    shortLimit: "Short-term limit",
    longLimit: "Long-term limit",
  },
  ja: {
    workspaceAccess: "ワークスペースのアクセス",
    accessRules:
      "このチャットには、ワークスペースの権限と承認のルールが適用されます。",
    manageAccess: "アクセス権限を管理",
    contextWindow: "コンテキストウィンドウ",
    contextUsed: (percent) => `コンテキストウィンドウ: ${percent}使用`,
    percentUsed: (percent) => `${percent}使用`,
    tokensOf: (used, window) => `${window}トークン中 ${used}`,
    tokens: (count) => `${count}トークン`,
    notMeasured: "次の回答のあとで、Pantryがコンテキストを測ります。",
    instructions: "指示とツール",
    conversation: "会話",
    free: "空き",
    usage: "使用量",
    thisChat: "このチャット",
    chatGptPlan: "ChatGPTのプラン",
    left: (percent) => `残り${percent}`,
    resets: (when) => `${when}にリセット`,
    notReported: "ChatGPTはまだプランの上限を報告していません。",
    weeklyLimit: "週間の上限",
    daysLimit: (days) => `${days}日間の上限`,
    hoursLimit: (hours) => `${hours}時間の上限`,
    minutesLimit: (minutes) => `${minutes}分間の上限`,
    shortLimit: "短期の上限",
    longLimit: "長期の上限",
  },
});

type MenuMessages = (typeof MENU_MESSAGES)["en"];

/** The composer's access menu: the workspace rules apply to this chat. */
export function WorkspaceAccessMenu(props: {
  readonly accessPath: string;
}): React.ReactNode {
  const text = MENU_MESSAGES[useLanguage()];
  return (
    <details name="composer-menu" className="chat-access-menu">
      <summary aria-label={text.workspaceAccess} title={text.workspaceAccess}>
        <ShieldCheck size={17} aria-hidden="true" />
      </summary>
      <div className="chat-composer-menu">
        <p className="chat-menu-title">{text.workspaceAccess}</p>
        <p>{text.accessRules}</p>
        <a href={props.accessPath}>{text.manageAccess}</a>
      </div>
    </details>
  );
}

/**
 * The composer's context menu: how full the model's context window was after
 * the latest answer, and the usage that limits the chat. The ring on the
 * button fills with the context window.
 */
export function ContextWindowMenu(props: {
  readonly chat: Chat | null;
  /** The window of the chat's model; null when the model names none. */
  readonly contextWindowTokens: number | null;
  readonly chatGptAllowance: CodexAllowance | null;
}): React.ReactNode {
  const text = MENU_MESSAGES[useLanguage()];
  const usages = turnUsages(props.chat);
  const latest = latestMeasure(usages);
  const window = props.contextWindowTokens;
  const share =
    latest === null || window === null
      ? null
      : Math.min(1, latest.contextTokens / window);
  const label =
    share === null ? text.contextWindow : text.contextUsed(percent(share));
  return (
    <details name="composer-menu" className="chat-context-menu">
      <summary aria-label={label} title={label}>
        <Ring
          size={17}
          share={share ?? 0}
          tone={share !== null && share >= 0.9 ? "bad" : "accent"}
        />
      </summary>
      <div className="chat-composer-menu chat-context-panel">
        <section>
          <p className="chat-menu-title">{text.contextWindow}</p>
          {latest === null ? (
            <p>{text.notMeasured}</p>
          ) : (
            <ContextWindow text={text} usage={latest} window={window} />
          )}
        </section>
        {usages.length === 0 && props.chatGptAllowance === null ? null : (
          <section>
            <p className="chat-menu-title">{text.usage}</p>
            {usages.length === 0 ? null : (
              <dl className="chat-usage-rows">
                <div>
                  <dt>{text.thisChat}</dt>
                  <dd>
                    {text.tokens(compact(usages.reduce(addTotalTokens, 0)))}
                  </dd>
                </div>
              </dl>
            )}
            {props.chatGptAllowance === null ? null : (
              <PlanAllowance text={text} allowance={props.chatGptAllowance} />
            )}
          </section>
        )}
      </div>
    </details>
  );
}

type MeasuredUsage = ChatTurnUsage & {
  readonly contextTokens: number;
  readonly instructionTokens: number;
};

function ContextWindow(
  props: Readonly<{
    text: MenuMessages;
    usage: MeasuredUsage;
    window: number | null;
  }>,
): React.ReactNode {
  const { text, usage, window } = props;
  const conversation = usage.contextTokens - usage.instructionTokens;
  const free =
    window === null ? null : Math.max(0, window - usage.contextTokens);
  const parts = [
    {
      label: text.instructions,
      value: usage.instructionTokens,
      text: compact(usage.instructionTokens),
    },
    {
      label: text.conversation,
      value: conversation,
      text: compact(conversation),
    },
    ...(free === null
      ? []
      : [{ label: text.free, value: free, text: compact(free), free: true }]),
  ];
  return (
    <>
      <p className="chat-context-total">
        {window === null ? (
          <strong>{text.tokens(compact(usage.contextTokens))}</strong>
        ) : (
          <>
            <strong>
              {text.percentUsed(percent(usage.contextTokens / window))}
            </strong>
            <span>
              {text.tokensOf(compact(usage.contextTokens), compact(window))}
            </span>
          </>
        )}
      </p>
      <ShareBar
        legend="rows"
        label={parts.map((part) => `${part.label} ${part.text}`).join(", ")}
        parts={parts}
      />
    </>
  );
}

/** The ChatGPT plan's windows: what is left of each, and when it resets. */
function PlanAllowance(
  props: Readonly<{ text: MenuMessages; allowance: CodexAllowance }>,
): React.ReactNode {
  const { text, allowance } = props;
  return (
    <>
      <p className="chat-usage-plan">{text.chatGptPlan}</p>
      {allowance.kind === "not_reported" ? (
        <p>{text.notReported}</p>
      ) : (
        <dl className="chat-usage-rows">
          {planWindows(allowance).map((window, index) => (
            <div key={index}>
              <dt>
                {windowLabel(text, window.minutes, index)}
                {window.resetsAt === null ? null : (
                  <small>
                    {text.resets(formatFutureRelativeTime(window.resetsAt))}
                  </small>
                )}
              </dt>
              <dd>
                {text.left(percent(window.left))}
                <Ring
                  size={18}
                  share={window.left}
                  tone={window.left <= 0.1 ? "bad" : "ok"}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

type PlanWindow = Readonly<{
  /** The share left, from 0 to 1. */
  left: number;
  resetsAt: number | null;
  minutes: number | null;
}>;

function planWindows(
  allowance: Variant<CodexAllowance, "available">,
): readonly PlanWindow[] {
  const windows: PlanWindow[] = [
    {
      left: shareLeft(allowance.usedPercent),
      resetsAt: allowance.resetsAt,
      minutes: allowance.windowMinutes,
    },
  ];
  if (allowance.secondaryUsedPercent !== null)
    windows.push({
      left: shareLeft(allowance.secondaryUsedPercent),
      resetsAt: allowance.secondaryResetsAt,
      minutes: allowance.secondaryWindowMinutes,
    });
  return windows;
}

function shareLeft(usedPercent: number): number {
  return Math.max(0, Math.min(1, 1 - usedPercent / 100));
}

const MINUTES_IN_WEEK = 7 * 24 * 60;

/** "5-hour limit", "Weekly limit"; the first or the second limit by place. */
function windowLabel(
  text: MenuMessages,
  minutes: number | null,
  index: number,
): string {
  if (minutes === null) return index === 0 ? text.shortLimit : text.longLimit;
  if (minutes === MINUTES_IN_WEEK) return text.weeklyLimit;
  if (minutes % (24 * 60) === 0) return text.daysLimit(minutes / (24 * 60));
  if (minutes % 60 === 0) return text.hoursLimit(minutes / 60);
  return text.minutesLimit(minutes);
}

function turnUsages(chat: Chat | null): readonly ChatTurnUsage[] {
  const usages: ChatTurnUsage[] = [];
  for (const event of chat?.timeline ?? [])
    if (event.kind === "assistant" && event.usage != null)
      usages.push(event.usage);
  return usages;
}

/** The newest turn that measured the context; older turns did not. */
function latestMeasure(usages: readonly ChatTurnUsage[]): MeasuredUsage | null {
  for (let index = usages.length - 1; index >= 0; index -= 1) {
    const usage = usages[index];
    if (usage !== undefined && hasContextMeasure(usage)) return usage;
  }
  return null;
}

function hasContextMeasure(usage: ChatTurnUsage): usage is MeasuredUsage {
  return usage.contextTokens !== null && usage.instructionTokens !== null;
}

function addTotalTokens(total: number, usage: ChatTurnUsage): number {
  return total + usage.totalTokens;
}

/** 159.8K, 1.2M: a token count short enough for a narrow menu. */
function compact(count: number): string {
  return count.toLocaleString(portalLocale(), {
    notation: "compact",
    maximumFractionDigits: 1,
  });
}

function percent(share: number): string {
  return share.toLocaleString(portalLocale(), {
    style: "percent",
    maximumFractionDigits: 0,
  });
}
