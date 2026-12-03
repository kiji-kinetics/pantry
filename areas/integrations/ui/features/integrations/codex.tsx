import React from "react";
import { formatRelativeTime } from "@kiji-kinetics/ui/page-components";
import { formatAbsoluteTime } from "@kiji-kinetics/ui/formatting";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button, ConfirmInPlace } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import type { CodexAllowance } from "@kiji-kinetics/control-api";
import { AI_ACCOUNT_MESSAGES, AI_SOURCES } from "./ai-account";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";
import { emptySettingsCleanup } from "./provider-authorization";
import type { IntegrationsPageActions } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { OrganisationCodexConnection } from "@kiji-kinetics/control-api/portal/settings";

const CHATGPT = AI_SOURCES.codex_subscription.name;

const MESSAGES = defineMessages({
  en: {
    /** The sign-in step; with `approve`, the step also approves the access. */
    signInWithPlan: (approve: boolean) =>
      `Sign in with the ChatGPT account that pays for Kiji Pantry${approve ? ", then approve the access." : "."}`,
    connectChatGpt: "Connect ChatGPT",
    ownerConnects: "A workspace owner can connect ChatGPT.",
    plan: "ChatGPT plan",
    lastVerified: "Last verified",
    oldSignIn:
      "OpenAI no longer accepts the old sign-in of this connection. Select Reconnect to sign in with ChatGPT again.",
    ownerChanges: "A workspace owner can change this connection.",
    reconnectChatGpt: "Reconnect ChatGPT",
    copyThisCode: "Copy this code",
    oneTimeCode: (code: string) => `One-time code ${code}`,
    openOpenAi: "Open OpenAI",
    openOpenAiAndEnter: "Open OpenAI and enter the code",
    comeBack: "Come back to this page",
    comeBackDetail: (time: string) =>
      `It updates by itself after the sign-in. The code expires at ${time}.`,
    copyAndOpen: "Copy code and open OpenAI",
    cancelSignIn: "Cancel sign-in",
    allowInChatGpt: "Allow Kiji Pantry in ChatGPT",
    usePayingAccount: "Use the ChatGPT account that pays for Kiji Pantry.",
    copyAddress: "Copy the address of the next page",
    copyAddressDetail:
      "A page at 127.0.0.1 that does not load is expected. Copy its full address from the address bar.",
    pasteHere: "Paste it here",
    pageAddress: "Address of the page",
    signInExpires: (time: string) => `The sign-in expires at ${time}.`,
    ownerFinishes: "A workspace owner can finish this sign-in.",
    openChatGpt: "Open ChatGPT",
    codeCopied: "One-time code copied.",
    copyManually: "Select and copy the one-time code manually.",
    allowanceNotReported: {
      before: "OpenAI does not report the remaining allowance to apps. ",
      link: "See your usage in ChatGPT",
      after: ".",
    },
    includedAllowance: "Included allowance",
    remaining: (percent: number) => `${percent}% remaining`,
    remainingLabel: (percent: number) =>
      `${percent} percent of the included OpenAI allowance remains`,
    resets: (time: string) => `Resets ${time}`,
    credits: "Credits are available for usage beyond the included allowance.",
    actionRequired: {
      authorization_expired:
        "The ChatGPT authorization expired. Reconnect to resume agent turns.",
      workspace_access_revoked:
        "This account no longer has access to its OpenAI workspace. Reconnect an eligible account.",
      device_authorization_unavailable:
        "OpenAI device authorization is unavailable for this account or workspace.",
      account_unavailable:
        "OpenAI could not verify this account. Reconnect to resume agent turns.",
    },
  },
  ja: {
    signInWithPlan: (approve) =>
      approve
        ? "Kiji Pantry の料金を支払う ChatGPT アカウントでログインし、アクセスを承認してください。"
        : "Kiji Pantry の料金を支払う ChatGPT アカウントでログインしてください。",
    connectChatGpt: "ChatGPT を接続",
    ownerConnects: "ChatGPT の接続はワークスペースのオーナーが行います。",
    plan: "ChatGPT のプラン",
    lastVerified: "最終確認",
    oldSignIn:
      "OpenAI は、この接続の古いログイン方法を受け付けなくなりました。「再接続」を選んで、ChatGPT でもう一度ログインしてください。",
    ownerChanges: "この接続の変更はワークスペースのオーナーが行います。",
    reconnectChatGpt: "ChatGPT を再接続",
    copyThisCode: "このコードをコピー",
    oneTimeCode: (code) => `ワンタイムコード ${code}`,
    openOpenAi: "OpenAI を開く",
    openOpenAiAndEnter: "OpenAI を開いてコードを入力",
    comeBack: "このページに戻る",
    comeBackDetail: (time) =>
      `ログインのあと、このページは自動で更新されます。コードの有効期限は ${time} です。`,
    copyAndOpen: "コードをコピーして OpenAI を開く",
    cancelSignIn: "ログインをキャンセル",
    allowInChatGpt: "ChatGPT で Kiji Pantry を許可",
    usePayingAccount:
      "Kiji Pantry の料金を支払う ChatGPT アカウントを使ってください。",
    copyAddress: "次のページのアドレスをコピー",
    copyAddressDetail:
      "127.0.0.1 のページが読み込まれないのは正常です。アドレスバーからアドレス全体をコピーしてください。",
    pasteHere: "ここに貼り付け",
    pageAddress: "ページのアドレス",
    signInExpires: (time) => `ログインの有効期限は ${time} です。`,
    ownerFinishes: "このログインはワークスペースのオーナーが完了します。",
    openChatGpt: "ChatGPT を開く",
    codeCopied: "ワンタイムコードをコピーしました。",
    copyManually: "ワンタイムコードを選択して、手動でコピーしてください。",
    allowanceNotReported: {
      before: "OpenAI は残りの利用枠をアプリに知らせません。",
      link: "ChatGPT で使用量を確認",
      after: "してください。",
    },
    includedAllowance: "プランの利用枠",
    remaining: (percent) => `残り ${percent}%`,
    remainingLabel: (percent) => `OpenAI の利用枠の残りは ${percent}% です`,
    resets: (time) => `${time} にリセット`,
    credits: "利用枠を超えた分には、クレジットを使えます。",
    actionRequired: {
      authorization_expired:
        "ChatGPT の認証の期限が切れました。再接続すると、エージェントが作業を再開します。",
      workspace_access_revoked:
        "このアカウントは OpenAI のワークスペースにアクセスできなくなりました。条件を満たすアカウントで再接続してください。",
      device_authorization_unavailable:
        "このアカウントまたはワークスペースでは、OpenAI のデバイス認証を使えません。",
      account_unavailable:
        "OpenAI がこのアカウントを確認できませんでした。再接続すると、エージェントが作業を再開します。",
    },
  },
});

type CodexMessages = (typeof MESSAGES)["en"];

type CodexConnectionProps = Readonly<{
  connection: OrganisationCodexConnection;
  /** The saved source is ChatGPT, so agents need this account. */
  inUse: boolean;
  canConnect: boolean;
  busy: boolean;
  actions: IntegrationsPageActions;
}>;

/** The setup of the ChatGPT account, under its row in the account list. */
export function CodexConnectionPanel(
  props: CodexConnectionProps,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const account = useMessages(AI_ACCOUNT_MESSAGES);
  switch (props.connection.kind) {
    case "disconnected":
      return (
        <div className="ai-account-state">
          <p>
            {messages.signInWithPlan(false)}
            {props.inUse ? account.agentsWaitForSignIn : ""}
          </p>
          {props.canConnect ? (
            <div className="connection-actions">
              <Button
                variant="primary"
                onClick={props.actions.connectCodex}
                disabled={props.busy}
              >
                {messages.connectChatGpt}
              </Button>
            </div>
          ) : (
            <p className="field-hint">{messages.ownerConnects}</p>
          )}
        </div>
      );
    case "authorizing":
      return props.connection.attempt.method === "pasted_callback" ? (
        <ChatGptPastedSignIn {...props} attempt={props.connection.attempt} />
      ) : (
        <CodexSignIn {...props} attempt={props.connection.attempt} />
      );
    case "connected":
      return (
        <div className="ai-account-state">
          <dl className="codex-connection-details">
            <div>
              <dt>{messages.plan}</dt>
              <dd>{formatCodexPlan(props.connection.planType)}</dd>
            </div>
            <div>
              <dt>{messages.lastVerified}</dt>
              <dd>{formatRelativeTime(props.connection.verifiedAt)}</dd>
            </div>
          </dl>
          {renderCodexAllowance(messages, props.connection.allowance)}
          {props.connection.signIn === "codex_device" ? (
            <p className="field-hint">{messages.oldSignIn}</p>
          ) : null}
          {props.canConnect ? (
            <CodexConnectedActions {...props} />
          ) : (
            <p className="field-hint">{messages.ownerChanges}</p>
          )}
        </div>
      );
    case "action_required":
      return (
        <div className="ai-account-state">
          <p>{messages.actionRequired[props.connection.reason]}</p>
          {renderCodexAllowance(messages, props.connection.allowance)}
          {props.canConnect ? (
            <div className="connection-actions">
              <Button
                variant="primary"
                onClick={props.actions.reconnectCodex}
                disabled={props.busy}
              >
                {messages.reconnectChatGpt}
              </Button>
            </div>
          ) : null}
        </div>
      );
    default:
      return assertNever(props.connection, "Unexpected settings state");
  }
}

type CodexAuthorizationAttempt = Variant<
  OrganisationCodexConnection,
  "authorizing"
>["attempt"];

/**
 * The device sign-in as three numbered steps. One action copies the code and
 * opens OpenAI together, so the usual path is one press and one paste.
 */
function CodexSignIn(props: {
  readonly attempt: CodexAuthorizationAttempt;
  readonly canConnect: boolean;
  readonly busy: boolean;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const [copyStatus, setCopyStatus] = React.useState<CopyStatus>(null);
  const code = props.attempt.userCode;
  const copied = copyStatus === "copied";
  const ref = React.useRef<HTMLDivElement>(null);
  // The sign-in is taller than the button it replaces; it is the task now.
  React.useEffect(revealCodexSignIn.bind(null, ref), []);
  React.useEffect(
    clearCodexCopyStatus.bind(null, copied, setCopyStatus),
    [copied],
  );
  return (
    <div ref={ref} className="ai-account-state">
      <ol className="codex-sign-in-steps">
        {code === null ? null : (
          <li>
            <span className="codex-sign-in-step-title">
              {messages.copyThisCode}
            </span>
            <div
              className="codex-device-code"
              aria-label={messages.oneTimeCode(code)}
            >
              <code>{code}</code>
              <Button
                onClick={copyCodexCode.bind(null, code, setCopyStatus)}
              >
                {copied ? shared.copied : shared.copy}
              </Button>
            </div>
          </li>
        )}
        <li>
          <span className="codex-sign-in-step-title">
            {code === null ? messages.openOpenAi : messages.openOpenAiAndEnter}
          </span>
          <small>{messages.signInWithPlan(code === null)}</small>
        </li>
        <li>
          <span className="codex-sign-in-step-title">{messages.comeBack}</span>
          <small>
            {messages.comeBackDetail(formatClockTime(props.attempt.expiresAt))}
          </small>
        </li>
      </ol>
      <div className="connection-actions">
        <a
          className="button-link connection-primary-action"
          href={props.attempt.verificationUrl}
          target="_blank"
          rel="noreferrer"
          onClick={
            code === null
              ? undefined
              : copyCodexCodeOnOpen.bind(null, code, setCopyStatus)
          }
        >
          {code === null ? messages.openOpenAi : messages.copyAndOpen}
        </a>
        {props.canConnect ? (
          <Button
            onClick={cancelCodexFromPanel.bind(
              null,
              props.actions,
              props.attempt.attemptId,
            )}
            disabled={props.busy}
          >
            {messages.cancelSignIn}
          </Button>
        ) : null}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {copyStatus === null
          ? ""
          : copyStatus === "copied"
            ? messages.codeCopied
            : messages.copyManually}
      </p>
    </div>
  );
}

/**
 * "Sign in with ChatGPT" (Plan 74B). OpenAI sends the browser to a loopback
 * address where nothing listens, so the person copies that address from the
 * address bar and pastes it here. Connect already opened OpenAI in a new
 * tab; the link opens it again.
 */
function ChatGptPastedSignIn(props: {
  readonly attempt: CodexAuthorizationAttempt;
  readonly canConnect: boolean;
  readonly busy: boolean;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(revealCodexSignIn.bind(null, ref), []);
  return (
    <div ref={ref} className="ai-account-state">
      <ol className="codex-sign-in-steps">
        <li>
          <span className="codex-sign-in-step-title">
            {messages.allowInChatGpt}
          </span>
          <small>{messages.usePayingAccount}</small>
        </li>
        <li>
          <span className="codex-sign-in-step-title">
            {messages.copyAddress}
          </span>
          <small>{messages.copyAddressDetail}</small>
        </li>
        <li>
          <span className="codex-sign-in-step-title">{messages.pasteHere}</span>
          {props.canConnect ? (
            <form
              className="codex-callback-form"
              onSubmit={submitChatGptCallback.bind(
                null,
                props.actions,
                props.attempt.attemptId,
              )}
            >
              <label>
                <span className="visually-hidden">{messages.pageAddress}</span>
                <input
                  name="chatgptCallback"
                  type="text"
                  inputMode="url"
                  placeholder="http://127.0.0.1:1455/auth/callback?code=…"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={8192}
                  disabled={props.busy}
                />
              </label>
              <small>
                {messages.signInExpires(
                  formatClockTime(props.attempt.expiresAt),
                )}
              </small>
              <div className="connection-actions">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={props.busy}
                >
                  {props.busy ? shared.connecting : messages.connectChatGpt}
                </Button>
              </div>
            </form>
          ) : (
            <small>{messages.ownerFinishes}</small>
          )}
        </li>
      </ol>
      <div className="connection-actions">
        <a
          className="button-link"
          href={props.attempt.verificationUrl}
          target="_blank"
          rel="noreferrer"
        >
          {messages.openChatGpt}
        </a>
        {props.canConnect ? (
          <Button
            onClick={cancelCodexFromPanel.bind(
              null,
              props.actions,
              props.attempt.attemptId,
            )}
            disabled={props.busy}
          >
            {messages.cancelSignIn}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

async function submitChatGptCallback(
  actions: IntegrationsPageActions,
  attemptId: string,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const form = event.currentTarget;
  const address = new FormData(form).get("chatgptCallback");
  if (typeof address !== "string" || address.trim().length === 0) return;
  await actions.completeCodexAuthorization(attemptId, address.trim());
}

/** The result of the last copy of the one-time code, for a screen reader. */
type CopyStatus = "copied" | "failed" | null;

function revealCodexSignIn(ref: React.RefObject<HTMLDivElement | null>): void {
  ref.current?.scrollIntoView({ block: "nearest" });
}

/** "Copied" goes back to "Copy" after a moment, so a second copy reads true. */
function clearCodexCopyStatus(
  copied: boolean,
  setCopyStatus: React.Dispatch<React.SetStateAction<CopyStatus>>,
): () => void {
  if (!copied) return emptySettingsCleanup;
  const timer = window.setTimeout(setCopyStatus.bind(null, null), 2_000);
  return window.clearTimeout.bind(window, timer);
}

/** The link opens OpenAI by itself; the copy runs beside it. */
function copyCodexCodeOnOpen(
  code: string,
  setCopyStatus: React.Dispatch<React.SetStateAction<CopyStatus>>,
): void {
  void copyCodexCode(code, setCopyStatus);
}

function formatClockTime(value: number): string {
  return new Date(value).toLocaleTimeString(portalLocale(), {
    timeStyle: "short",
  });
}

function CodexConnectedActions(props: CodexConnectionProps): React.ReactNode {
  const account = useMessages(AI_ACCOUNT_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  return (
    <div className="connection-actions">
      <Button onClick={props.actions.reconnectCodex} disabled={props.busy}>
        {shared.reconnect}
      </Button>
      <ConfirmInPlace
        label={shared.disconnect}
        question={account.disconnectQuestion(CHATGPT)}
        consequence={props.inUse ? account.agentsStop : account.signInLater}
        confirmLabel={shared.disconnect}
        labelVariant="secondary"
        busy={props.busy}
        onConfirm={props.actions.disconnectCodex}
      />
    </div>
  );
}

function renderCodexAllowance(
  messages: CodexMessages,
  allowance: CodexAllowance,
): React.ReactNode {
  if (allowance.kind === "not_reported") {
    const text = messages.allowanceNotReported;
    return (
      <p className="field-hint">
        {text.before}
        <a
          href="https://chatgpt.com/settings/usage"
          target="_blank"
          rel="noreferrer"
        >
          {text.link}
        </a>
        {text.after}
      </p>
    );
  }
  const remaining = Math.max(0, 100 - allowance.usedPercent);
  const percent = Math.round(remaining);
  return (
    <div className={`codex-allowance ${codexAllowanceLevel(percent)}`}>
      <div>
        <span>{messages.includedAllowance}</span>
        <strong>{messages.remaining(percent)}</strong>
      </div>
      <progress
        max={100}
        value={remaining}
        aria-label={messages.remainingLabel(percent)}
      />
      {allowance.resetsAt === null ? null : (
        <p>
          {messages.resets(
            formatAbsoluteTime(normalizeProviderTimestamp(allowance.resetsAt)),
          )}
        </p>
      )}
      {allowance.credits === "available" ? <p>{messages.credits}</p> : null}
    </div>
  );
}

/** The meter changes colour before the allowance runs out, not after. */
function codexAllowanceLevel(percent: number): string {
  if (percent <= 10) return "is-critical";
  if (percent <= 25) return "is-low";
  return "is-healthy";
}

async function copyCodexCode(
  code: string,
  setCopyStatus: React.Dispatch<React.SetStateAction<CopyStatus>>,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    setCopyStatus("copied");
  } catch {
    setCopyStatus("failed");
  }
}

async function cancelCodexFromPanel(
  actions: IntegrationsPageActions,
  attemptId: string,
): Promise<void> {
  await actions.cancelCodexAuthorization(attemptId);
}

function formatCodexPlan(planType: string): string {
  return planType.replaceAll("_", " ").replace(/\b\w/gu, uppercaseCharacter);
}

function uppercaseCharacter(character: string): string {
  return character.toUpperCase();
}

function normalizeProviderTimestamp(value: number): number {
  return value < 1_000_000_000_000 ? value * 1_000 : value;
}
