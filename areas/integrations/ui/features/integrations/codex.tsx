import React from "react";
import { formatRelativeTime } from "@kiji-kinetics/ui/page-components";
import { formatAbsoluteTime } from "@kiji-kinetics/ui/formatting";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { Button, ConfirmInPlace } from "@kiji-kinetics/ui/index";
import type { CodexAllowance } from "@kiji-kinetics/control-api";
import { emptySettingsCleanup } from "./provider-authorization";
import type { IntegrationsPageActions } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { OrganisationCodexConnection } from "@kiji-kinetics/control-api/portal/settings";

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
  switch (props.connection.kind) {
    case "disconnected":
      return (
        <div className="ai-account-state">
          <p>
            Sign in with the ChatGPT account that pays for Kiji Pantry.
            {props.inUse ? " Agents cannot work until you sign in." : ""}
          </p>
          {props.canConnect ? (
            <div className="connection-actions">
              <Button
                variant="primary"
                onClick={props.actions.connectCodex}
                disabled={props.busy}
              >
                Connect ChatGPT
              </Button>
            </div>
          ) : (
            <p className="field-hint">A workspace owner can connect ChatGPT.</p>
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
              <dt>ChatGPT plan</dt>
              <dd>{formatCodexPlan(props.connection.planType)}</dd>
            </div>
            <div>
              <dt>Last verified</dt>
              <dd>{formatRelativeTime(props.connection.verifiedAt)}</dd>
            </div>
          </dl>
          {renderCodexAllowance(props.connection.allowance)}
          {props.connection.signIn === "codex_device" ? (
            <p className="field-hint">
              OpenAI no longer accepts the old sign-in of this connection.
              Select Reconnect to sign in with ChatGPT again.
            </p>
          ) : null}
          {props.canConnect ? (
            renderCodexConnectedActions(props)
          ) : (
            <p className="field-hint">
              A workspace owner can change this connection.
            </p>
          )}
        </div>
      );
    case "action_required":
      return (
        <div className="ai-account-state">
          <p>{codexActionRequiredMessage(props.connection)}</p>
          {renderCodexAllowance(props.connection.allowance)}
          {props.canConnect ? (
            <div className="connection-actions">
              <Button
                variant="primary"
                onClick={props.actions.reconnectCodex}
                disabled={props.busy}
              >
                Reconnect ChatGPT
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
  const [copyStatus, setCopyStatus] = React.useState("");
  const code = props.attempt.userCode;
  const copied = copyStatus === CODEX_CODE_COPIED;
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
            <span className="codex-sign-in-step-title">Copy this code</span>
            <div
              className="codex-device-code"
              aria-label={`One-time code ${code}`}
            >
              <code>{code}</code>
              <Button
                onClick={copyCodexCode.bind(null, code, setCopyStatus)}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </li>
        )}
        <li>
          <span className="codex-sign-in-step-title">
            {code === null ? "Open OpenAI" : "Open OpenAI and enter the code"}
          </span>
          <small>
            Sign in with the ChatGPT account that pays for Kiji Pantry
            {code === null ? ", then approve the access." : "."}
          </small>
        </li>
        <li>
          <span className="codex-sign-in-step-title">
            Come back to this page
          </span>
          <small>
            It updates by itself after the sign-in. The code expires at{" "}
            {formatClockTime(props.attempt.expiresAt)}.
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
          {code === null ? "Open OpenAI" : "Copy code and open OpenAI"}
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
            Cancel sign-in
          </Button>
        ) : null}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {copyStatus}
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
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(revealCodexSignIn.bind(null, ref), []);
  return (
    <div ref={ref} className="ai-account-state">
      <ol className="codex-sign-in-steps">
        <li>
          <span className="codex-sign-in-step-title">
            Allow Kiji Pantry in ChatGPT
          </span>
          <small>
            Use the ChatGPT account that pays for Kiji Pantry.
          </small>
        </li>
        <li>
          <span className="codex-sign-in-step-title">
            Copy the address of the next page
          </span>
          <small>
            A page at 127.0.0.1 that does not load is expected. Copy its full
            address from the address bar.
          </small>
        </li>
        <li>
          <span className="codex-sign-in-step-title">Paste it here</span>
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
                <span className="visually-hidden">Address of the page</span>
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
                The sign-in expires at{" "}
                {formatClockTime(props.attempt.expiresAt)}.
              </small>
              <div className="connection-actions">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={props.busy}
                >
                  {props.busy ? "Connecting…" : "Connect ChatGPT"}
                </Button>
              </div>
            </form>
          ) : (
            <small>A workspace owner can finish this sign-in.</small>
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
          Open ChatGPT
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
            Cancel sign-in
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

const CODEX_CODE_COPIED = "One-time code copied.";

function revealCodexSignIn(ref: React.RefObject<HTMLDivElement | null>): void {
  ref.current?.scrollIntoView({ block: "nearest" });
}

/** "Copied" goes back to "Copy" after a moment, so a second copy reads true. */
function clearCodexCopyStatus(
  copied: boolean,
  setCopyStatus: React.Dispatch<React.SetStateAction<string>>,
): () => void {
  if (!copied) return emptySettingsCleanup;
  const timer = window.setTimeout(setCopyStatus.bind(null, ""), 2_000);
  return window.clearTimeout.bind(window, timer);
}

/** The link opens OpenAI by itself; the copy runs beside it. */
function copyCodexCodeOnOpen(
  code: string,
  setCopyStatus: React.Dispatch<React.SetStateAction<string>>,
): void {
  void copyCodexCode(code, setCopyStatus);
}

function formatClockTime(value: number): string {
  return new Date(value).toLocaleTimeString(undefined, { timeStyle: "short" });
}

function renderCodexConnectedActions(
  props: CodexConnectionProps,
): React.ReactNode {
  return (
    <div className="connection-actions">
      <Button onClick={props.actions.reconnectCodex} disabled={props.busy}>
        Reconnect
      </Button>
      <ConfirmInPlace
        label="Disconnect"
        question="Disconnect ChatGPT?"
        consequence={
          props.inUse
            ? "Agents stop until you sign in again."
            : "You can sign in again later."
        }
        confirmLabel="Disconnect"
        labelVariant="secondary"
        busy={props.busy}
        onConfirm={props.actions.disconnectCodex}
      />
    </div>
  );
}

function renderCodexAllowance(allowance: CodexAllowance): React.ReactNode {
  if (allowance.kind === "not_reported") {
    return (
      <p className="field-hint">
        OpenAI does not report the remaining allowance to apps.{" "}
        <a
          href="https://chatgpt.com/settings/usage"
          target="_blank"
          rel="noreferrer"
        >
          See your usage in ChatGPT
        </a>
        .
      </p>
    );
  }
  const remaining = Math.max(0, 100 - allowance.usedPercent);
  const percent = Math.round(remaining);
  return (
    <div className={`codex-allowance ${codexAllowanceLevel(percent)}`}>
      <div>
        <span>Included allowance</span>
        <strong>{percent}% remaining</strong>
      </div>
      <progress
        max={100}
        value={remaining}
        aria-label={`${percent} percent of the included OpenAI allowance remains`}
      />
      {allowance.resetsAt === null ? null : (
        <p>
          Resets{" "}
          {formatAbsoluteTime(normalizeProviderTimestamp(allowance.resetsAt))}
        </p>
      )}
      {allowance.credits === "available" ? (
        <p>Credits are available for usage beyond the included allowance.</p>
      ) : null}
    </div>
  );
}

/** The meter changes colour before the allowance runs out, not after. */
function codexAllowanceLevel(percent: number): string {
  if (percent <= 10) return "is-critical";
  if (percent <= 25) return "is-low";
  return "is-healthy";
}

function codexActionRequiredMessage(
  connection: Variant<OrganisationCodexConnection, "action_required">,
): string {
  switch (connection.reason) {
    case "authorization_expired":
      return "The ChatGPT authorization expired. Reconnect to resume agent turns.";
    case "workspace_access_revoked":
      return "This account no longer has access to its OpenAI workspace. Reconnect an eligible account.";
    case "device_authorization_unavailable":
      return "OpenAI device authorization is unavailable for this account or workspace.";
    case "account_unavailable":
      return "OpenAI could not verify this account. Reconnect to resume agent turns.";
    default:
      return assertNever(connection.reason, "Unexpected settings state");
  }
}

async function copyCodexCode(
  code: string,
  setCopyStatus: React.Dispatch<React.SetStateAction<string>>,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    setCopyStatus(CODEX_CODE_COPIED);
  } catch {
    setCopyStatus("Select and copy the one-time code manually.");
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
