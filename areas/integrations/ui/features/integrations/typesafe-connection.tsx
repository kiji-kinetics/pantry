import React from "react";
import { isRecord } from "@kiji-kinetics/std";
import {
  controlRead,
  controlSecretMutation,
  refusedBody,
} from "@kiji-kinetics/control/portal/control-client";
import {
  type Configuration,
  parseConfiguration,
} from "@kiji-kinetics/control-api/portal/typesafe-connection";
import { Button, ConfirmInPlace } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { AI_ACCOUNT_MESSAGES } from "./ai-account";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";

const MESSAGES = defineMessages({
  en: {
    title: "TypeSafe AI connection",
    billing: "TypeSafe bills your organisation for usage.",
    adminManages: "An organisation administrator can manage this connection.",
    loading: "Loading connection…",
    retry: "Retry",
    lastTest: (time: string) => `Last successful test: ${time}`,
    replaceKey: "Replace your key",
    yourKey: "Your TypeSafe key",
    apiKey: "TypeSafe API key",
    keyHelp:
      "Kiji Pantry encrypts your key and never shows it again. Saving runs a small test that TypeSafe bills to you. After you replace a key, turn on each feature again.",
    working: "Working…",
    testAndSave: "Test and save key",
    getKey: "Get a TypeSafe key",
    test: "Test connection",
    disconnect: "Disconnect TypeSafe…",
    disconnectConsequence:
      "Every feature that uses TypeSafe turns off at once, and Kiji Pantry deletes the key. To use them again, save a key again.",
    confirmDisconnect: "Disconnect TypeSafe",
    signInAgain: "Sign in again to manage this connection.",
    disconnected: "Disconnected. The features that use TypeSafe are off.",
    works: "Connection works.",
    notUpdated: "The connection could not be updated.",
    /** The problem that each error code of the platform names. */
    problems: {
      jev_connection_invalid:
        "Enter a valid API key for the selected provider.",
      jev_credential_rejected:
        "TypeSafe rejected this key. Check the key and its permissions.",
      jev_budget_exhausted:
        "Your TypeSafe account needs credits or a higher spending limit.",
      jev_unavailable:
        "TypeSafe could not be reached. Check its availability and try again.",
      jev_rate_limited:
        "TypeSafe is busy. Wait a minute, then test the key again.",
      jev_response_invalid:
        "TypeSafe returned an invalid response. Try again or check its service status.",
      jev_cancelled: "The provider test timed out. Try again.",
      jev_test_rate_limited: "Please wait 30 seconds between connection tests.",
      typesafe_revision_conflict:
        "The connection changed. Review its current state and try again.",
    },
    notVerified:
      "The connection could not be verified. Check provider availability and try again.",
  },
  ja: {
    title: "TypeSafe AI の接続",
    billing: "使用量の料金は、TypeSafe から組織に請求されます。",
    adminManages: "この接続は組織の管理者が管理します。",
    loading: "接続を読み込んでいます…",
    retry: "再試行",
    lastTest: (time) => `最後に成功したテスト: ${time}`,
    replaceKey: "キーを置き換える",
    yourKey: "TypeSafe のキー",
    apiKey: "TypeSafe APIキー",
    keyHelp:
      "Kiji Pantry はキーを暗号化し、二度と表示しません。保存すると小さなテストを実行し、その料金は TypeSafe から請求されます。キーを置き換えたあとは、各機能をもう一度オンにしてください。",
    working: "処理しています…",
    testAndSave: "テストしてキーを保存",
    getKey: "TypeSafe のキーを取得",
    test: "接続をテスト",
    disconnect: "TypeSafe の接続を解除…",
    disconnectConsequence:
      "TypeSafe を使う機能はすべてすぐにオフになり、Kiji Pantry はキーを削除します。もう一度使うには、キーを保存し直してください。",
    confirmDisconnect: "TypeSafe の接続を解除",
    signInAgain: "この接続を管理するには、もう一度ログインしてください。",
    disconnected: "接続を解除しました。TypeSafe を使う機能はオフです。",
    works: "接続を確認しました。",
    notUpdated: "接続を更新できませんでした。",
    problems: {
      jev_connection_invalid:
        "選んだプロバイダーの有効なAPIキーを入力してください。",
      jev_credential_rejected:
        "TypeSafe がこのキーを拒否しました。キーとその権限を確認してください。",
      jev_budget_exhausted:
        "TypeSafe アカウントにクレジットを追加するか、利用上限を上げてください。",
      jev_unavailable:
        "TypeSafe に接続できませんでした。サービスの状態を確認して、もう一度お試しください。",
      jev_rate_limited:
        "TypeSafe が混み合っています。1分待ってから、もう一度キーをテストしてください。",
      jev_response_invalid:
        "TypeSafe から無効な応答がありました。もう一度お試しいただくか、サービスの状態を確認してください。",
      jev_cancelled:
        "プロバイダーのテストがタイムアウトしました。もう一度お試しください。",
      jev_test_rate_limited: "接続テストは30秒以上あけて実行してください。",
      typesafe_revision_conflict:
        "接続が変更されました。現在の状態を確認して、もう一度お試しください。",
    },
    notVerified:
      "接続を確認できませんでした。プロバイダーの状態を確認して、もう一度お試しください。",
  },
});

type TypeSafeMessages = (typeof MESSAGES)["en"];

/** The TypeSafe text for the results of requests, which run outside a render. */
function typeSafeMessages(): TypeSafeMessages {
  return MESSAGES[portalLanguage()];
}

export type TypeSafeConnectionState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; configuration: Configuration }>;

type SetState = React.Dispatch<React.SetStateAction<TypeSafeConnectionState>>;

export function useTypeSafeConnection(
  organisationId: string,
  canManage: boolean,
): readonly [TypeSafeConnectionState, SetState] {
  const [state, setState] = React.useState<TypeSafeConnectionState>({
    kind: "loading",
  });
  React.useEffect(
    loadConnection.bind(null, organisationId, canManage, setState),
    [organisationId, canManage],
  );
  return [state, setState];
}

export function TypeSafeConnectionPanel(props: {
  organisationId: string;
  canManage: boolean;
  state: TypeSafeConnectionState;
  setState: SetState;
}): React.ReactNode {
  const { state, setState } = props;
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const account = useMessages(AI_ACCOUNT_MESSAGES);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const configuration = state.kind === "ready" ? state.configuration : null;
  const connection = configuration?.connection;
  return (
    <section
      className="typesafe-connection"
      aria-labelledby="typesafe-connection-title"
    >
      <h2 id="typesafe-connection-title" className="visually-hidden">
        {messages.title}
      </h2>
      <p className="field-hint">{messages.billing}</p>
      {!props.canManage ? (
        <p>{messages.adminManages}</p>
      ) : (
        <>
          {state.kind === "loading" && <p role="status">{messages.loading}</p>}
          {state.kind === "failed" && (
            <p role="alert">
              {state.message}{" "}
              <Button
                onClick={retryConnection.bind(
                  null,
                  props.organisationId,
                  setState,
                )}
              >
                {messages.retry}
              </Button>
            </p>
          )}
          {configuration !== null && connection !== undefined && (
            <>
              <p role="status">
                {connection.kind === "connected"
                  ? configuration.credentialConfigured
                    ? shared.connected
                    : shared.needsAttention
                  : null}
              </p>
              {connection.kind === "connected" && (
                <p>
                  {messages.lastTest(
                    new Date(connection.testedAt).toLocaleString(
                      portalLocale(),
                    ),
                  )}
                </p>
              )}
              <form
                key={connection.revision}
                onSubmit={submitConnection.bind(
                  null,
                  props.organisationId,
                  connection.revision,
                  setState,
                  setBusy,
                  setMessage,
                )}
              >
                <fieldset className="setup-form" disabled={busy}>
                  <legend className="visually-hidden">
                    {connection.kind === "connected"
                      ? messages.replaceKey
                      : messages.yourKey}
                  </legend>
                  <label htmlFor="typesafe-api-key">{messages.apiKey}</label>
                  <input
                    id="typesafe-api-key"
                    name="apiKey"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    required
                    minLength={20}
                    maxLength={4096}
                    aria-describedby="typesafe-key-help"
                  />
                  <p id="typesafe-key-help" className="field-hint">
                    {messages.keyHelp}
                  </p>
                  <Button type="submit" variant="primary">
                    {busy ? messages.working : messages.testAndSave}
                  </Button>
                </fieldset>
              </form>
              <p className="field-hint">
                <a
                  className="typesafe-key-link"
                  href="https://console.typesafe.ai/keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  {messages.getKey}
                </a>
              </p>
              {connection.kind === "connected" && (
                <div className="connection-actions">
                  <Button
                    disabled={busy}
                    onClick={runMutation.bind(
                      null,
                      props.organisationId,
                      {
                        operation: "test",
                        expectedRevision: connection.revision,
                      },
                      setState,
                      setBusy,
                      setMessage,
                    )}
                  >
                    {messages.test}
                  </Button>
                </div>
              )}
              {connection.kind === "connected" && (
                <ConfirmInPlace
                  label={messages.disconnect}
                  question={account.disconnectQuestion("TypeSafe")}
                  consequence={messages.disconnectConsequence}
                  confirmLabel={messages.confirmDisconnect}
                  busy={busy}
                  onConfirm={runMutation.bind(
                    null,
                    props.organisationId,
                    {
                      operation: "disconnect",
                      expectedRevision: connection.revision,
                    },
                    setState,
                    setBusy,
                    setMessage,
                  )}
                />
              )}
            </>
          )}
          <p role="status" aria-live="polite">
            {message}
          </p>
        </>
      )}
    </section>
  );
}

function path(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/integrations/typesafe`;
}

function retryConnection(organisationId: string, setState: SetState): void {
  void reloadConnection(organisationId, setState);
}

function loadConnection(
  organisationId: string,
  canManage: boolean,
  setState: SetState,
): () => void {
  const controller = new AbortController();
  if (canManage)
    void reloadConnection(organisationId, setState, controller.signal);
  return controller.abort.bind(controller);
}

async function reloadConnection(
  organisationId: string,
  setState: SetState,
  signal?: AbortSignal,
): Promise<void> {
  setState({ kind: "loading" });
  try {
    const raw = readResponse(
      await controlRead(path(organisationId)).catch(refusedBody),
    );
    const configuration = parseConfiguration(raw);
    if (!signal?.aborted) setState({ kind: "ready", configuration });
  } catch (error) {
    if (!signal?.aborted) setState({ kind: "failed", message: problem(error) });
  }
}

function submitConnection(
  organisationId: string,
  revision: number,
  setState: SetState,
  setBusy: React.Dispatch<React.SetStateAction<boolean>>,
  setMessage: React.Dispatch<React.SetStateAction<string>>,
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const body = {
    operation: "connect",
    expectedRevision: revision,
    provider: "typesafe",
    apiKey: data.get("apiKey"),
  };
  form.reset();
  void runMutation(organisationId, body, setState, setBusy, setMessage);
}

async function runMutation(
  organisationId: string,
  body: Readonly<Record<string, unknown>>,
  setState: SetState,
  setBusy: React.Dispatch<React.SetStateAction<boolean>>,
  setMessage: React.Dispatch<React.SetStateAction<string>>,
): Promise<void> {
  setBusy(true);
  setMessage("");
  const messages = typeSafeMessages();
  try {
    const csrf = csrfCookie();
    if (csrf === null) throw new Error(messages.signInAgain);
    // The body carries the API key: the secret transport keeps no copy of it.
    readResponse(
      await controlSecretMutation(path(organisationId), "POST", body).catch(
        refusedBody,
      ),
    );
    setMessage(
      body.operation === "disconnect" ? messages.disconnected : messages.works,
    );
  } catch (error) {
    setMessage(problem(error));
  } finally {
    await reloadConnection(organisationId, setState);
    setBusy(false);
  }
}

function csrfCookie(): string | null {
  for (const part of document.cookie.split(";")) {
    const value = part.trim();
    if (value.startsWith("pantry_csrf="))
      return decodeURIComponent(value.slice("pantry_csrf=".length));
  }
  return null;
}

/** An answer, or the body of a refusal: its error code names the problem. */
function readResponse(raw: unknown): unknown {
  if (!isRecord(raw) || raw.ok !== true) {
    const { problems, notVerified } = typeSafeMessages();
    const code =
      isRecord(raw) && typeof raw.error === "string" ? raw.error : "";
    throw new Error(isProblemCode(code) ? problems[code] : notVerified);
  }
  return raw.value;
}

type ProblemCode = keyof TypeSafeMessages["problems"];

function isProblemCode(code: string): code is ProblemCode {
  return Object.hasOwn(MESSAGES.en.problems, code);
}

function problem(error: unknown): string {
  return error instanceof Error ? error.message : typeSafeMessages().notUpdated;
}
