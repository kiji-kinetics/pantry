import type { OutsideAppsView } from "@kiji-kinetics/control-api/portal/outside-apps";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { CopyValue } from "@kiji-kinetics/ui/copy-value";
import {
  formatMediumDate,
  formatRelativeTime,
} from "@kiji-kinetics/ui/formatting";
import {
  Button,
  ConfirmInPlace,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { SettingsCard, SettingsRow } from "@kiji-kinetics/ui/settings-card";
import { Switch } from "@kiji-kinetics/ui/toggle-switch";
import React from "react";
import {
  changeConnectedApps,
  readConnectedApps,
  type ConnectedAppsChange,
} from "./requests";

const MESSAGES = defineMessages({
  en: {
    title: "Connected apps",
    loading: "Loading the connected apps",
    notLoaded: "The connected apps could not be loaded.",
    notSaved: "This change could not be saved. Try again.",
    allow: "Allow outside apps",
    allowNote:
      "Members can connect Claude, ChatGPT, Codex or Antigravity. The app reads the shop records that the member’s role sees, and it changes nothing. It gets no customer data, mail, chats, payroll or Vault. What it reads goes to the maker of the app.",
    offNote: "If you turn this off, each connection ends.",
    adminAllows: "An owner or admin can allow outside apps for the shop.",
    address: "Address of the shop",
    addressNote:
      "Add this address to the app, as a connector or an MCP server. The app then opens Pantry, and you sign in.",
    none: "No app is connected.",
    ofPerson: (app: string, person: string) => `${app} · ${person}`,
    since: (day: string) => `Connected on ${day}.`,
    notUsed: "Not used yet.",
    lastUse: (time: string) => `Last used ${time}.`,
    read: (names: string) => `Read: ${names}.`,
    disconnect: "Disconnect",
    question: (app: string) => `Disconnect ${app}?`,
    consequence: "The app can then read nothing more here.",
    more: "The shop has more connections than this list shows.",
    sentences: (parts: readonly string[]) => parts.join(" "),
  },
  ja: {
    title: "接続済みアプリ",
    loading: "接続済みアプリを読み込んでいます",
    notLoaded: "接続済みアプリを読み込めませんでした。",
    notSaved: "変更を保存できませんでした。もう一度お試しください。",
    allow: "外部アプリを許可",
    allowNote:
      "メンバーがClaude、ChatGPT、Codex、Antigravityを接続できます。アプリが読めるのは、そのメンバーの役割で見えるショップの記録だけで、変更はできません。お客様の情報、メール、チャット、給与、Vaultは渡しません。読んだ内容は、アプリの提供元に渡ります。",
    offNote: "オフにすると、すべての接続が解除されます。",
    adminAllows: "外部アプリは、オーナーか管理者が許可できます。",
    address: "ショップのアドレス",
    addressNote:
      "このアドレスを、コネクターまたはMCPサーバーとしてアプリに追加してください。アプリからPantryが開くので、サインインします。",
    none: "接続されているアプリはありません。",
    ofPerson: (app, person) => `${app} · ${person}`,
    since: (day) => `${day}に接続。`,
    notUsed: "まだ使われていません。",
    lastUse: (time) => `最終利用：${time}。`,
    read: (names) => `読んだ内容：${names}。`,
    disconnect: "接続を解除",
    question: (app) => `${app}の接続を解除しますか？`,
    consequence: "解除すると、アプリはこのショップの記録を読めなくなります。",
    more: "この一覧に表示されていない接続があります。",
    sentences: (parts) => parts.join(""),
  },
});

/** Settings › Connected apps: the AI apps outside Pantry that read this shop. */
export function ConnectedAppsSection(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const { read, reload, retry } = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readConnectedApps(organisationId, signal),
      [organisationId],
    ),
  );
  const change = useMutation(
    (asked: ConnectedAppsChange, idempotencyKey: string) =>
      changeConnectedApps(organisationId, asked, idempotencyKey),
    reload,
  );
  return (
    <section className="portal-band" aria-labelledby="connected-apps-title">
      <div className="section-heading">
        <h2 id="connected-apps-title">{messages.title}</h2>
      </div>
      {read.kind === "loading" ? (
        <p className="pantry-settings-muted" role="status">
          {messages.loading}
        </p>
      ) : read.kind === "failed" ? (
        <p role="alert">
          {messages.notLoaded}{" "}
          <Button onClick={() => void retry()}>{common.tryAgain}</Button>
        </p>
      ) : (
        <ConnectedApps view={read.value} change={change} />
      )}
    </section>
  );
}

type Change = ReturnType<typeof useMutation<string, ConnectedAppsChange, void>>;

const ALLOW = "allow";

function ConnectedApps(
  props: Readonly<{ view: OutsideAppsView; change: Change }>,
): React.ReactNode {
  const { view, change } = props;
  const messages = useMessages(MESSAGES);
  if (!view.allowed && !view.mayManage)
    return <p className="pantry-settings-muted">{messages.adminAllows}</p>;
  return (
    <SettingsCard>
      {view.mayManage ? (
        <SettingsRow
          title={messages.allow}
          titleId="connected-apps-allow"
          description={messages.sentences([
            messages.allowNote,
            ...(view.connections.length === 0 ? [] : [messages.offNote]),
          ])}
          descriptionId="connected-apps-allow-note"
          control={
            <Switch
              checked={view.allowed}
              busy={change.state(ALLOW).kind === "running"}
              aria-labelledby="connected-apps-allow"
              aria-describedby="connected-apps-allow-note"
              onCheckedChange={(allowed) =>
                void change.run(ALLOW, { kind: "allow", allowed })
              }
            />
          }
        >
          <NotSaved change={change} of={ALLOW} />
        </SettingsRow>
      ) : null}
      {view.allowed ? (
        <SettingsRow
          title={messages.address}
          titleId="connected-apps-address"
          description={messages.addressNote}
          control={null}
        >
          <CopyValue value={view.address} />
        </SettingsRow>
      ) : null}
      {view.connections.map((connection) => (
        <Connection
          key={connection.connectionId}
          connection={connection}
          change={change}
        />
      ))}
      {view.allowed && view.connections.length === 0 ? (
        <p className="pantry-settings-muted">{messages.none}</p>
      ) : null}
      {view.more ? <p>{messages.more}</p> : null}
    </SettingsCard>
  );
}

function Connection(
  props: Readonly<{
    connection: OutsideAppsView["connections"][number];
    change: Change;
  }>,
): React.ReactNode {
  const { connection, change } = props;
  const { connectionId, app } = connection;
  const [asked, setAsked] = React.useState(false);
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
  const used =
    connection.lastUsedAt === null
      ? messages.notUsed
      : messages.lastUse(formatRelativeTime(Date.parse(connection.lastUsedAt)));
  const names = connection.reads.map((each) => each[language]);
  return (
    <SettingsRow
      title={connection.mine ? app : messages.ofPerson(app, connection.person)}
      titleId={`connected-app-${connectionId}`}
      description={messages.sentences([
        messages.since(formatMediumDate(Date.parse(connection.connectedAt))),
        used,
        ...(names.length === 0 ? [] : [messages.read(names.join(", "))]),
      ])}
      control={
        asked ? null : (
          <Button onClick={() => setAsked(true)}>{messages.disconnect}</Button>
        )
      }
    >
      <ConfirmInPlace
        label={messages.disconnect}
        question={messages.question(app)}
        consequence={messages.consequence}
        confirmLabel={messages.disconnect}
        confirming={asked}
        onCancel={() => setAsked(false)}
        busy={change.state(connectionId).kind === "running"}
        onConfirm={async () => {
          await change.run(connectionId, { kind: "disconnect", connectionId });
        }}
      />
      <NotSaved change={change} of={connectionId} />
    </SettingsRow>
  );
}

function NotSaved(
  props: Readonly<{ change: Change; of: string }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return props.change.state(props.of).kind === "failed" ? (
    <p className="error-text" role="alert">
      {messages.notSaved}
    </p>
  ) : null;
}
