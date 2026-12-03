import { SLACK_APP_NAME } from "@kiji-kinetics/control-api";
import { Select } from "@kiji-kinetics/ui/select";
import type {
  FirstOperationalTask,
  OnboardingActivation,
} from "@kiji-kinetics/contracts";
import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { Link } from "react-router";
import {
  Combobox,
  type ComboboxOption,
} from "@kiji-kinetics/ui/combobox";
import { workspacePagePath } from "@kiji-kinetics/ui/route";
import { MutationLedger } from "@kiji-kinetics/control/portal/mutation-state";
import { ProviderConnectAction } from "../../provider-onboarding";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  mutationBlocked,
  providerConnectionBusy,
  providerConnectionState,
  renderMutationFeedback,
  renderSetupFeedback,
  renderSetupFieldError,
  setupFieldHasError,
  setupFormHasError,
} from "./settings-support";
import type { IntegrationAccount, ProviderResource, SlackRoutingConnection } from "@kiji-kinetics/control-api/portal/settings";
import type { IntegrationsPageActions, IntegrationsPageProps, SettingsMutationFeedback, SetupFeedback, SetupFormDefaults, SlackWorkspaceCatalog } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";

const MESSAGES = defineMessages({
  en: {
    thenChooseChannel: "Then choose the channel where Pantry posts.",
    channels: "Channels",
    slackWorkspace: "Slack workspace",
    addChannel: "Add a channel",
    searchChannels: "Search channels…",
    noChannelsYet: (app: string) =>
      `No channels yet. Invite the ${app} app to a channel in Slack, then refresh the list.`,
    noChannelMatches: "No channel matches this search.",
    add: "Add",
    notInList: (app: string) =>
      `Not in the list? Invite the ${app} app to the channel in Slack.`,
    refreshList: "Refresh list",
    ownerAddsChannel: "An owner or admin can add a Slack channel.",
    noChannel: "No channel yet. Add one below.",
    channelsInUse: "Channels in use",
    threadsGoTo: (organisation: string) =>
      `New threads in these channels go to ${organisation}.`,
    yourDms: "Your Slack DMs",
    sharedWorkspace: (organisation: string) =>
      `Another organisation uses this Slack workspace too. Choose ${organisation} to start your new DMs with the agent here. Open DM threads keep their organisation.`,
    startDms: (organisation: string) => `Start my DMs in ${organisation}`,
    posting: "Posting",
    connectSlack: "Connect Slack",
    waitForSlack:
      "Finish in the Slack window. The channel step opens here when Slack approves.",
    connectAnother: "Connect another Slack workspace",
    connectAnotherInPopup: "Connect another Slack workspace in a popup",
    connectInPopup: "Connect Slack in a popup",
    activationRunning: (phase: string) => `Activation in progress: ${phase}…`,
    activationAttention: (reason: string) =>
      `Activation needs attention: ${reason}.`,
    activationStopped: (reason: string) => `Activation stopped: ${reason}.`,
    /** The text around the support reference, which shows as code. */
    supportReference: { before: " Support reference: ", after: "." },
    firstTask: "Your first operational task",
    firstTaskDetail: "Review recent activity from your commerce system.",
    openTask: "Open task",
    approvalSignIn: "Approval sign-in method",
    seamsPayMissing:
      "Your approval policy asks for Seams Pay on high-value changes, but no approver has linked Seams Pay yet. Those approvals stay unavailable until an approver links it; everything else keeps working.",
    passkeyMissing:
      "Your approval policy asks for a passkey on high-value changes, but no passkey is registered yet. Those approvals stay unavailable until a passkey is added; everything else keeps working.",
    approvalSignInNotReady:
      "A selected approval sign-in method is not ready yet.",
    connectSlackFirst: "Connect Slack first",
  },
  ja: {
    thenChooseChannel: "次に、Pantry が投稿するチャンネルを選びます。",
    channels: "チャンネル",
    slackWorkspace: "Slack ワークスペース",
    addChannel: "チャンネルを追加",
    searchChannels: "チャンネルを検索…",
    noChannelsYet: (app) =>
      `チャンネルがまだありません。Slack で ${app} アプリをチャンネルに招待してから、一覧を更新してください。`,
    noChannelMatches: "この検索に一致するチャンネルはありません。",
    add: "追加",
    notInList: (app) =>
      `一覧にない場合は、Slack で ${app} アプリをそのチャンネルに招待してください。`,
    refreshList: "一覧を更新",
    ownerAddsChannel:
      "Slack チャンネルを追加できるのは、オーナーか管理者です。",
    noChannel: "チャンネルはまだありません。下で追加してください。",
    channelsInUse: "使用中のチャンネル",
    threadsGoTo: (organisation) =>
      `これらのチャンネルの新しいスレッドは ${organisation} に届きます。`,
    yourDms: "あなたの Slack DM",
    sharedWorkspace: (organisation) =>
      `この Slack ワークスペースは、ほかの組織も使っています。エージェントとの新しい DM をここで始めるには、${organisation} を選んでください。進行中の DM スレッドは、元の組織のままです。`,
    startDms: (organisation) => `${organisation} で DM を始める`,
    posting: "投稿中",
    connectSlack: "Slack を接続",
    waitForSlack:
      "Slack のウィンドウで操作を完了してください。Slack が承認すると、ここでチャンネルの設定が開きます。",
    connectAnother: "別の Slack ワークスペースを接続",
    connectAnotherInPopup: "別の Slack ワークスペースをポップアップで接続",
    connectInPopup: "Slack をポップアップで接続",
    activationRunning: (phase) => `有効化しています: ${phase}…`,
    activationAttention: (reason) => `有効化に確認が必要です: ${reason}。`,
    activationStopped: (reason) => `有効化が停止しました: ${reason}。`,
    supportReference: { before: "サポート用の参照番号: ", after: "。" },
    firstTask: "最初の業務タスク",
    firstTaskDetail: "販売システムの最近の動きを確認します。",
    openTask: "タスクを開く",
    approvalSignIn: "承認のログイン方法",
    seamsPayMissing:
      "承認ポリシーでは、高額の変更に Seams Pay が必要です。しかし、Seams Pay をリンクした承認者はまだいません。承認者がリンクするまで、その承認はできません。ほかの機能はそのまま使えます。",
    passkeyMissing:
      "承認ポリシーでは、高額の変更にパスキーが必要です。しかし、パスキーはまだ登録されていません。パスキーを追加するまで、その承認はできません。ほかの機能はそのまま使えます。",
    approvalSignInNotReady:
      "選んだ承認のログイン方法は、まだ準備ができていません。",
    connectSlackFirst: "先に Slack を接続してください",
  },
});

type SlackMessages = (typeof MESSAGES)["en"];

/** The Slack text in the Portal's language, for code outside a component. */
function slackMessages(): SlackMessages {
  return MESSAGES[portalLanguage()];
}

/**
 * When Slack connects while this panel shows, the Connect button that had
 * the focus is gone. The focus moves to the channel step that replaced it.
 */
function focusChannelStepOnConnect(
  heading: React.RefObject<HTMLHeadingElement | null>,
  wasConnected: React.RefObject<boolean>,
  connected: boolean,
): void {
  if (connected && !wasConnected.current)
    heading.current?.focus({ preventScroll: true });
  wasConnected.current = connected;
}

export function SlackSetup(props: {
  readonly defaults: SetupFormDefaults;
  readonly accounts: readonly IntegrationAccount[];
  /** A Slack window is open; the connect action already says what is next. */
  readonly connecting: boolean;
  readonly destinations: readonly SlackWorkspaceCatalog[];
  readonly routing: readonly SlackRoutingConnection[];
  readonly organisationName: string;
  readonly setupFeedback: SetupFeedback;
  readonly organisationIsActive: boolean;
  readonly canManage: boolean;
  readonly mutations: MutationLedger;
  readonly actions: IntegrationsPageActions;
  readonly mutationFeedback: SettingsMutationFeedback;
}): React.ReactNode {
  const [workspaceId, setWorkspaceId] = React.useState(
    props.defaults.workspaceId,
  );
  const messages = useMessages(MESSAGES);
  const connected = props.accounts.length > 0;
  const heading = React.useRef<HTMLHeadingElement>(null);
  const wasConnected = React.useRef(connected);
  React.useEffect(
    focusChannelStepOnConnect.bind(null, heading, wasConnected, connected),
    [connected],
  );
  if (!connected) {
    // No workspace to configure yet, but a failed save still has to report
    // itself: dropping the feedback here would swallow the error entirely.
    return (
      <>
        {props.connecting ? null : (
          <p className="notice-text">{messages.thenChooseChannel}</p>
        )}
        {renderSetupFeedback(props.setupFeedback)}
        {renderMutationFeedback(props.mutationFeedback, { kind: "readiness" })}
        {renderMutationFeedback(props.mutationFeedback, { kind: "activation" })}
      </>
    );
  }
  const selectedAccount =
    props.accounts.find(accountMatchesWorkspace.bind(null, workspaceId)) ??
    props.accounts.find(
      accountMatchesWorkspace.bind(null, props.defaults.workspaceId),
    ) ??
    props.accounts[0] ??
    null;
  const selectedWorkspaceId = selectedAccount?.providerAccountId ?? "";
  const channels =
    props.destinations.find(
      catalogMatchesWorkspace.bind(null, selectedWorkspaceId),
    )?.channels ?? [];
  return (
    <div className="slack-setup">
      <div className="slack-setup-heading">
        <h4 ref={heading} tabIndex={-1}>
          {messages.channels}
        </h4>
      </div>
      <SlackChannelList
        connections={props.routing}
        accounts={props.accounts}
        destinations={props.destinations}
        organisationName={props.organisationName}
      />
      {props.canManage ? (
        <form
          key={props.defaults.key}
          className="slack-add-channel"
          onSubmit={props.actions.saveSetup}
        >
          <input
            type="hidden"
            name="capabilityProfile"
            value={props.defaults.capabilityProfile}
          />
          <input
            type="hidden"
            name="cuePresetId"
            value={props.defaults.cuePresetId}
          />
          {/* With one workspace there is nothing to choose. */}
          {props.accounts.length === 1 ? (
            <input
              type="hidden"
              name="workspaceId"
              value={selectedWorkspaceId}
            />
          ) : (
            <label className="slack-add-field">
              <span>{messages.slackWorkspace}</span>
              <Select.Root
                name="workspaceId"
                items={slackWorkspaceItems(messages, props.accounts)}
                value={selectedWorkspaceId}
                onValueChange={updateSlackWorkspace.bind(null, setWorkspaceId)}
              >
                <Select.Trigger
                  aria-invalid={setupFieldHasError(
                    props.setupFeedback,
                    "workspace",
                  )}
                  aria-describedby={
                    setupFieldHasError(props.setupFeedback, "workspace")
                      ? "setup-workspace-error"
                      : undefined
                  }
                >
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {renderSlackWorkspaceOptions(messages, props.accounts)}
                </Select.Popup>
              </Select.Root>
              {renderSetupFieldError(
                props.setupFeedback,
                "workspace",
                "setup-workspace-error",
              )}
            </label>
          )}
          <label className="slack-add-label" htmlFor="setup-channel">
            {messages.addChannel}
          </label>
          <div className="slack-add-row">
            <Combobox
              key={selectedWorkspaceId}
              id="setup-channel"
              name="channelId"
              options={destinationOptions(channels)}
              defaultValue={
                selectedWorkspaceId === props.defaults.workspaceId
                  ? props.defaults.channelId
                  : ""
              }
              placeholder={messages.searchChannels}
              emptyLabel={
                channels.length === 0
                  ? messages.noChannelsYet(SLACK_APP_NAME)
                  : messages.noChannelMatches
              }
              invalid={
                setupFieldHasError(props.setupFeedback, "channel") === true
              }
              describedBy={
                setupFieldHasError(props.setupFeedback, "channel")
                  ? "setup-channel-error"
                  : "slack-add-hint"
              }
              disabled={false}
              onSelect={null}
            />
            <Button
              type="submit"
              variant="primary"
              aria-describedby={
                setupFormHasError(props.setupFeedback)
                  ? "setup-form-error"
                  : undefined
              }
              disabled={
                props.accounts.length === 0 ||
                mutationBlocked(props.mutations, { kind: "setup" })
              }
            >
              {messages.add}
            </Button>
          </div>
          {renderSetupFieldError(
            props.setupFeedback,
            "channel",
            "setup-channel-error",
          )}
          <p id="slack-add-hint" className="slack-add-hint">
            <span>{messages.notInList(SLACK_APP_NAME)}</span>
            <Button
              variant="link"
              data-account-id={selectedAccount?.integrationAccountId}
              onClick={props.actions.refreshAccountResources}
              disabled={
                selectedAccount === null ||
                mutationBlocked(props.mutations, {
                  kind: "integration_account",
                  integrationAccountId:
                    selectedAccount?.integrationAccountId ?? "",
                })
              }
            >
              {messages.refreshList}
            </Button>
          </p>
        </form>
      ) : (
        <p className="slack-add-hint">{messages.ownerAddsChannel}</p>
      )}
      <SlackDirectMessages
        connections={props.routing}
        accounts={props.accounts}
        organisationName={props.organisationName}
        mutations={props.mutations}
        actions={props.actions}
      />
      {renderSetupFeedback(props.setupFeedback)}
      {renderMutationFeedback(props.mutationFeedback, { kind: "readiness" })}
      {renderMutationFeedback(props.mutationFeedback, { kind: "activation" })}
    </div>
  );
}

/** The channels the agent posts in, one row each, or a quiet empty line. */
function SlackChannelList(props: {
  readonly connections: readonly SlackRoutingConnection[];
  readonly accounts: readonly IntegrationAccount[];
  readonly destinations: readonly SlackWorkspaceCatalog[];
  readonly organisationName: string;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const defaults = props.connections.flatMap(slackRoutingDefaults);
  if (defaults.length === 0)
    return <p className="slack-channel-empty">{messages.noChannel}</p>;
  return (
    <section
      className="slack-channel-section"
      aria-label={messages.channelsInUse}
    >
      <ul className="slack-channel-list">
        {defaults.map(
          renderSlackRoutingDefault.bind(
            null,
            messages,
            props.accounts,
            props.destinations,
          ),
        )}
      </ul>
      <p className="slack-channel-note">
        {messages.threadsGoTo(props.organisationName)}
      </p>
    </section>
  );
}

/* A Slack workspace that serves one organisation sends every DM there, so
   only a shared workspace asks each person where their DMs start. */

function SlackDirectMessages(props: {
  readonly connections: readonly SlackRoutingConnection[];
  readonly accounts: readonly IntegrationAccount[];
  readonly organisationName: string;
  readonly mutations: MutationLedger;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = props.connections.filter(isSharedActiveSlackConnection);
  if (shared.length === 0) return null;
  return (
    <section className="slack-dm-section" aria-labelledby="slack-dm-title">
      <h3 id="slack-dm-title">{messages.yourDms}</h3>
      <p className="slack-channel-note">
        {messages.sharedWorkspace(props.organisationName)}
      </p>
      <div className="slack-dm-actions">
        {shared.map(
          renderSlackDmSelection.bind(
            null,
            messages,
            props.accounts,
            props.organisationName,
            shared.length > 1,
            props.mutations,
            props.actions,
          ),
        )}
      </div>
    </section>
  );
}

function isSharedActiveSlackConnection(
  connection: SlackRoutingConnection,
): boolean {
  return connection.sharedWorkspace && connection.lifecycle === "active";
}

function renderSlackDmSelection(
  messages: SlackMessages,
  accounts: readonly IntegrationAccount[],
  organisationName: string,
  nameWorkspace: boolean,
  mutations: MutationLedger,
  actions: IntegrationsPageActions,
  connection: SlackRoutingConnection,
): React.ReactNode {
  const account = accounts.find(
    accountMatchesIntegrationId.bind(null, connection.integrationAccountId),
  );
  return (
    <Button
      key={connection.installationId}
      data-installation-id={connection.installationId}
      data-account-id={connection.integrationAccountId}
      onClick={actions.selectSlackDmOrganisation}
      disabled={mutationBlocked(mutations, {
        kind: "integration_account",
        integrationAccountId: connection.integrationAccountId,
      })}
    >
      {messages.startDms(organisationName)}
      {nameWorkspace
        ? ` (${account?.displayName ?? connection.workspaceId})`
        : ""}
    </Button>
  );
}

type SlackRoutingDefaultView = {
  readonly key: string;
  readonly integrationAccountId: string;
  readonly workspaceId: string;
  readonly channelId: string;
};

function slackRoutingDefaults(
  connection: SlackRoutingConnection,
): readonly SlackRoutingDefaultView[] {
  return connection.channelDefaults.map(
    buildSlackRoutingDefault.bind(null, connection),
  );
}

function buildSlackRoutingDefault(
  connection: SlackRoutingConnection,
  channelDefault: SlackRoutingConnection["channelDefaults"][number],
): SlackRoutingDefaultView {
  return {
    key: `${connection.installationId}:${channelDefault.channelId}`,
    integrationAccountId: connection.integrationAccountId,
    workspaceId: connection.workspaceId,
    channelId: channelDefault.channelId,
  };
}

/** A channel by its Slack name; the workspace shows only when there are several. */
function renderSlackRoutingDefault(
  messages: SlackMessages,
  accounts: readonly IntegrationAccount[],
  destinations: readonly SlackWorkspaceCatalog[],
  route: SlackRoutingDefaultView,
): React.ReactNode {
  const account = accounts.find(
    accountMatchesIntegrationId.bind(null, route.integrationAccountId),
  );
  const channel = destinations
    .find(catalogMatchesWorkspace.bind(null, route.workspaceId))
    ?.channels.find(resourceHasId.bind(null, route.channelId));
  const name = (channel?.displayLabel ?? route.channelId).replace(/^#/u, "");
  return (
    <li key={route.key} className="slack-channel-row">
      <span className="slack-channel-mark" aria-hidden="true">
        #
      </span>
      <span className="slack-channel-name">
        <strong>{name}</strong>
        {accounts.length > 1 ? (
          <span>{account?.displayName ?? route.workspaceId}</span>
        ) : null}
      </span>
      <span className="slack-channel-status">
        <span className="slack-channel-dot" aria-hidden="true" />
        {messages.posting}
      </span>
    </li>
  );
}

function resourceHasId(
  canonicalResourceId: string,
  resource: ProviderResource,
): boolean {
  return resource.canonicalResourceId === canonicalResourceId;
}

function accountMatchesIntegrationId(
  integrationAccountId: string,
  account: IntegrationAccount,
): boolean {
  return account.integrationAccountId === integrationAccountId;
}

function updateSlackWorkspace(
  setWorkspaceId: React.Dispatch<React.SetStateAction<string>>,
  workspaceId: string | null,
): void {
  if (workspaceId !== null) setWorkspaceId(workspaceId);
}

export function accountMatchesWorkspace(
  workspaceId: string,
  account: IntegrationAccount,
): boolean {
  return account.providerAccountId === workspaceId;
}

function catalogMatchesWorkspace(
  workspaceId: string,
  catalog: SlackWorkspaceCatalog,
): boolean {
  return catalog.workspaceId === workspaceId;
}

/**
 * The first Slack connection. While the Slack window is open the button
 * waits and a Cancel shows; when Slack approves, the channel step takes its
 * place in the same dialog.
 */
export function renderSlackFirstConnection(
  props: IntegrationsPageProps,
): React.ReactNode {
  if (!props.canManage) return null;
  const messages = slackMessages();
  return (
    <ProviderConnectAction
      id="slack-connect"
      service="Slack"
      label={messages.connectSlack}
      state={providerConnectionState(
        props.mutations,
        props.pendingAuthorization,
        props.feedback,
        "slack",
      )}
      disabled={false}
      connect={props.actions.connectSlack}
      cancel={props.actions.cancelProviderAuthorization}
      help={null}
      waitingHint={messages.waitForSlack}
      language={portalLanguage()}
    />
  );
}

export function renderSlackConnectAction(
  props: IntegrationsPageProps,
): React.ReactNode {
  if (!props.canManage) return null;
  const hasSlack = props.accounts.some(
    (account) => account.provider === "slack",
  );
  const messages = slackMessages();
  const label = hasSlack ? messages.connectAnother : messages.connectSlack;
  const popupLabel = hasSlack
    ? messages.connectAnotherInPopup
    : messages.connectInPopup;
  return (
    <div className="connection-actions">
      <Button
        variant={hasSlack ? "secondary" : "primary"}
        aria-label={popupLabel}
        onClick={props.actions.connectSlack}
        disabled={providerConnectionBusy(
          props.mutations,
          props.pendingAuthorization,
          "slack",
        )}
      >
        {label}
      </Button>
      {renderMutationFeedback(props.feedback, {
        kind: "connect_provider",
        provider: "slack",
      })}
    </div>
  );
}

function SlackSetupActivationLabel(
  messages: SlackMessages,
  activation: OnboardingActivation,
): string {
  switch (activation.kind) {
    case "running":
      return messages.activationRunning(formatLifecycle(activation.phase));
    case "failed_retryable":
      return messages.activationAttention(
        formatLifecycle(activation.reason_code),
      );
    case "failed_terminal":
      return messages.activationStopped(
        formatLifecycle(activation.reason_code),
      );
    default:
      return "";
  }
}

export function renderActivationProjection(
  activation: OnboardingActivation,
  firstTask: FirstOperationalTask | null,
  supportReference: string | null,
  organisationHandle: string,
  workspaceHandle: string,
): React.ReactNode {
  const messages = slackMessages();
  switch (activation.kind) {
    case "idle":
      return null;
    case "running":
      return (
        <p className="readiness-evaluating" role="status">
          {SlackSetupActivationLabel(messages, activation)}
        </p>
      );
    case "failed_retryable":
    case "failed_terminal":
      return (
        <p className="error-text" role="alert">
          {SlackSetupActivationLabel(messages, activation)}
          {supportReference === null ? null : (
            <>
              {messages.supportReference.before}
              <code>{supportReference}</code>
              {messages.supportReference.after}
            </>
          )}
        </p>
      );
    case "succeeded":
      return firstTask === null ? null : (
        <section className="first-task" aria-labelledby="first-task-title">
          <h3 id="first-task-title">{messages.firstTask}</h3>
          <p role="status">{messages.firstTaskDetail}</p>
          <Link
            className="task-link"
            to={workspacePagePath(
              organisationHandle,
              workspaceHandle,
              "orders",
            )}
          >
            {messages.openTask}
          </Link>
        </section>
      );
    default:
      return assertNever(activation, "Unexpected settings state");
  }
}

export function renderApprovalAuthenticationReports(
  reports: readonly {
    readonly branch: string;
    readonly ready: boolean;
    readonly reason: string | null;
  }[],
): React.ReactNode {
  const unready = reports.filter((report) => !report.ready);
  if (unready.length === 0) return null;
  const messages = slackMessages();
  return (
    <div className="blocker-list" role="status">
      <strong>{messages.approvalSignIn}</strong>
      <ul>
        {unready.map((report) => (
          <li key={`${report.branch}:${report.reason ?? "unready"}`}>
            {approvalAuthenticationMessage(messages, report.branch)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function approvalAuthenticationMessage(
  messages: SlackMessages,
  branch: string,
): string {
  if (branch === "seams_nep413") return messages.seamsPayMissing;
  if (branch === "webauthn_step_up") return messages.passkeyMissing;
  return messages.approvalSignInNotReady;
}

function slackWorkspaceItems(
  messages: SlackMessages,
  accounts: readonly IntegrationAccount[],
): readonly { value: string; label: string }[] {
  if (accounts.length === 0)
    return [{ value: "", label: messages.connectSlackFirst }];
  return accounts.map((account) => ({
    value: account.providerAccountId,
    label: account.displayName,
  }));
}

function renderSlackWorkspaceOptions(
  messages: SlackMessages,
  accounts: readonly IntegrationAccount[],
): React.ReactNode {
  if (accounts.length === 0)
    return <Select.Item value="">{messages.connectSlackFirst}</Select.Item>;
  return accounts.map(renderSlackWorkspaceOption);
}

function renderSlackWorkspaceOption(
  account: IntegrationAccount,
): React.ReactNode {
  return (
    <Select.Item
      key={account.integrationAccountId}
      value={account.providerAccountId}
    >
      {account.displayName}
    </Select.Item>
  );
}

function destinationOptions(
  destinations: readonly ProviderResource[],
): readonly ComboboxOption[] {
  return destinations.map(destinationOption);
}

function destinationOption(destination: ProviderResource): ComboboxOption {
  return {
    value: destination.canonicalResourceId,
    label: destination.displayLabel,
    detail: null,
    unavailable: destination.accessState !== "accessible",
  };
}
