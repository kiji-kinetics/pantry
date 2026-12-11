import React from "react";
import { MoreHorizontal } from "lucide-react";
import { StatusChip } from "@kiji-kinetics/ui/page-components";
import { MutationLedger } from "@kiji-kinetics/control/portal/mutation-state";
import {
  providerDisconnectedConsequence,
  providerLabel,
} from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import { assertNever } from "@kiji-kinetics/std";
import { authorizationServiceName } from "./provider-authorization";
import {
  awaitingAccountAuthorization,
  formatSelectedResource,
  integrationAccountBusy,
  integrationLifecycleStatus,
  isFullMailboxGmailAccount,
  reconnectableProvider,
  renderMutationFeedback,
} from "./settings-support";
import type {
  IntegrationsPageActions,
  PendingProviderAuthorization,
  SettingsMutationFeedback,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { IntegrationAccount } from "@kiji-kinetics/control-api/portal/settings";
import { ConfirmButton } from "./workspace";
import {
  ActionMenu,
  Button,
  ConfirmInPlace,
  type ActionMenuSection,
} from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  INTEGRATIONS_MESSAGES,
  nameBeforeParticle,
  type IntegrationsMessages,
} from "./integrations-messages";
import { PROVIDER_ONBOARDING_MESSAGES } from "../../provider-onboarding";

const MESSAGES = defineMessages({
  en: {
    serviceTurnedOff: (service: string) => `${service} is turned off.`,
    reconnectToRestore: (consequence: string) =>
      `${consequence} Reconnect it when you want that back.`,
    accessRevoked: (service: string) => `${service} access was revoked.`,
    connectFromScratch: (consequence: string, service: string) =>
      `${consequence} You will need to connect ${service} again from scratch.`,
    /** What broke, by the reason code of the connection. */
    causes: {
      oauth_scope_revoked: (service: string) =>
        `${service} removed a permission Kiji Pantry was given.`,
      credential_revoked: (service: string) =>
        `The key Kiji Pantry uses for ${service} was revoked.`,
      credential_rotated: (service: string) =>
        `The key Kiji Pantry uses for ${service} was replaced.`,
      authorization_expired: (service: string) =>
        `The ${service} authorization expired.`,
      provider_grant_refused: (service: string) =>
        `${service} refused the sign-in that Kiji Pantry uses. It expired, or someone removed the access.`,
      authorization_cancelled: (service: string) =>
        `The ${service} authorization was closed before it finished.`,
      provider_manifest_unhealthy: (service: string) =>
        `${service} stopped answering the checks Kiji Pantry runs against it.`,
      provider_webhook_unhealthy: (service: string) =>
        `${service} stopped delivering updates to Kiji Pantry.`,
      provider_rejected: (service: string) =>
        `${service} rejected the last request Kiji Pantry made.`,
      provider_configuration_missing: (service: string) =>
        `Kiji Pantry is missing the settings it needs to reach ${service}.`,
      account_disabled: (service: string) =>
        `The ${service} account Kiji Pantry connects to is disabled.`,
      account_removed: (service: string) =>
        `The ${service} account Kiji Pantry connects to was removed.`,
      automatic_inactivity: (service: string) =>
        `${service} went quiet for long enough that Kiji Pantry paused it.`,
      other: (service: string) => `${service} needs to be reconnected.`,
    },
    connectedTo: (resources: string) => `Connected to ${resources}`,
    /** What the account lets Kiji Pantry do, by provider. */
    access: {
      google_drive:
        "Read only the files you pick. The rest of the Drive stays private.",
      gmailMailbox:
        "Read mail, save replies as drafts, and send the replies you approve.",
      gmailSendOnly:
        "Send email only after you approve it. It cannot read your mail.",
      slack: "Post and answer in the channels you add.",
      square: "Take Square Terminal payments and refunds through this account.",
      whatsapp: "Receive customer messages and send replies.",
    },
    noScopes: "None reported",
    reconnectInPopup: (service: string) => `Reconnect ${service} in a popup`,
    reconnectService: (service: string) => `Reconnect ${service}`,
    refreshLocations: "Refresh locations and devices",
    removeOpen: (subject: string) => `Remove ${subject}…`,
    removeQuestion: (subject: string) => `Remove ${subject}?`,
    removeConsequence:
      "Kiji Pantry stops using it at once and deletes its access. To use it again, connect it again.",
    removeConfirm: (subject: string) => `Remove ${subject}`,
    accountOptions: (account: string) => `Options for ${account}`,
    disable: "Disable",
    disableSubject: (subject: string) => `Disable ${subject}`,
    confirmDisable: "Confirm disable",
    confirmDisableSubject: (subject: string) => `Confirm: disable ${subject}`,
    makeDefault: "Make default",
    thisSlackWorkspace: "this Slack workspace",
    thisAccount: (service: string) => `this ${service} account`,
  },
  ja: {
    serviceTurnedOff: (service) => `${service} はオフです。`,
    reconnectToRestore: (consequence) =>
      `${consequence}元に戻すには、再接続してください。`,
    accessRevoked: (service) => `${service} へのアクセスは取り消されました。`,
    connectFromScratch: (consequence, service) =>
      `${consequence}${service} を最初から接続し直す必要があります。`,
    causes: {
      oauth_scope_revoked: (service) =>
        `${service} が、Kiji Pantry に与えた権限を取り消しました。`,
      credential_revoked: (service) =>
        `Kiji Pantry が ${service} に使うキーは取り消されました。`,
      credential_rotated: (service) =>
        `Kiji Pantry が ${service} に使うキーは置き換えられました。`,
      authorization_expired: (service) =>
        `${service} の認可の期限が切れました。`,
      provider_grant_refused: (service) =>
        `${service} が Kiji Pantry のログインを拒否しました。期限が切れたか、誰かがアクセスを取り消しました。`,
      authorization_cancelled: (service) =>
        `${service} の認可は、終わる前に閉じられました。`,
      provider_manifest_unhealthy: (service) =>
        `${service} が Kiji Pantry の確認に応答しなくなりました。`,
      provider_webhook_unhealthy: (service) =>
        `${service} から Kiji Pantry に更新が届かなくなりました。`,
      provider_rejected: (service) =>
        `${service} が、Kiji Pantry の最後のリクエストを拒否しました。`,
      provider_configuration_missing: (service) =>
        `${service} に接続するための設定が Kiji Pantry にありません。`,
      account_disabled: (service) =>
        `Kiji Pantry が接続する ${service} アカウントは無効になっています。`,
      account_removed: (service) =>
        `Kiji Pantry が接続する ${service} アカウントは削除されました。`,
      automatic_inactivity: (service) =>
        `${service} の動きがしばらくなかったため、Kiji Pantry が一時停止しました。`,
      other: (service) => `${service} を再接続する必要があります。`,
    },
    connectedTo: (resources) => `接続先: ${resources}`,
    access: {
      google_drive:
        "選んだファイルだけを読みます。ドライブのほかのファイルは非公開のままです。",
      gmailMailbox:
        "メールを読み、返信を下書きとして保存し、承認した返信を送ります。",
      gmailSendOnly:
        "承認したメールだけを送ります。メールを読むことはできません。",
      slack: "追加したチャンネルで投稿し、返信します。",
      square: "このアカウントで Square Terminal の決済と返金を処理します。",
      whatsapp: "お客様のメッセージを受け取り、返信を送ります。",
    },
    noScopes: "報告なし",
    reconnectInPopup: (service) => `ポップアップで ${service} を再接続`,
    reconnectService: (service) => `${service} を再接続`,
    refreshLocations: "店舗と端末を更新",
    removeOpen: (subject) => `${nameBeforeParticle(subject)}を削除…`,
    removeQuestion: (subject) =>
      `${nameBeforeParticle(subject)}を削除しますか？`,
    removeConsequence:
      "Kiji Pantry はすぐに使用を停止し、アクセスを削除します。もう一度使うには、再接続してください。",
    removeConfirm: (subject) => `${nameBeforeParticle(subject)}を削除`,
    accountOptions: (account) => `${account} のオプション`,
    disable: "無効にする",
    disableSubject: (subject) => `${nameBeforeParticle(subject)}を無効にする`,
    confirmDisable: "無効化を確定",
    confirmDisableSubject: (subject) =>
      `確定: ${nameBeforeParticle(subject)}を無効にする`,
    makeDefault: "既定にする",
    thisSlackWorkspace: "この Slack ワークスペース",
    thisAccount: (service) => `この ${service} アカウント`,
  },
});

type AccountMessages = (typeof MESSAGES)["en"] & IntegrationsMessages;

/** The account text in the Portal's language, for the render helpers. */
function accountMessages(): AccountMessages {
  const language = portalLanguage();
  return { ...INTEGRATIONS_MESSAGES[language], ...MESSAGES[language] };
}

type IntegrationAccountControls = {
  readonly mutations: MutationLedger;
  readonly pendingAuthorization: PendingProviderAuthorization | null;
  readonly pendingConfirm: string | null;
  readonly requestConfirm: (key: string) => void;
  readonly feedback: SettingsMutationFeedback;
};

export function renderIntegrationAccounts(
  accounts: readonly IntegrationAccount[],
  actions: IntegrationsPageActions,
  mutations: MutationLedger,
  pendingAuthorization: PendingProviderAuthorization | null,
  pendingConfirm: string | null,
  requestConfirm: (key: string) => void,
  canManage: boolean,
  feedback: SettingsMutationFeedback,
): React.ReactNode {
  // Anything the operator has to act on sorts above the connections that are
  // simply working, so a broken provider is never buried under healthy ones.
  const ordered = [...accounts].sort(compareIntegrationAccountUrgency);
  if (!canManage) return ordered.map(renderReadonlyIntegrationAccountRow);
  const controls: IntegrationAccountControls = {
    mutations,
    pendingAuthorization,
    pendingConfirm,
    requestConfirm,
    feedback,
  };
  return ordered.map(
    renderIntegrationAccountRow.bind(null, actions, controls, ordered),
  );
}

export function compareIntegrationAccountUrgency(
  left: IntegrationAccount,
  right: IntegrationAccount,
): number {
  const byUrgency =
    integrationAccountUrgency(left) - integrationAccountUrgency(right);
  if (byUrgency !== 0) return byUrgency;
  const byProvider = providerLabel(left.provider).localeCompare(
    providerLabel(right.provider),
  );
  if (byProvider !== 0) return byProvider;
  const byName = left.displayName.localeCompare(right.displayName);
  return byName === 0
    ? left.integrationAccountId.localeCompare(right.integrationAccountId)
    : byName;
}

function integrationAccountUrgency(account: IntegrationAccount): number {
  switch (account.lifecycle.kind) {
    case "revoked":
      return 0;
    case "reauth_required":
      return 1;
    case "degraded":
      return 2;
    case "connecting":
    case "pending_activation":
      return 3;
    case "disabled":
      return 4;
    case "active":
      return 5;
    default:
      return assertNever(account.lifecycle, "Unexpected settings state");
  }
}

function renderReadonlyIntegrationAccountRow(
  account: IntegrationAccount,
  _index: number,
  accounts: readonly IntegrationAccount[],
): React.ReactNode {
  return (
    <div
      className="connection-card"
      id={`integration-account-${account.integrationAccountId}`}
      key={account.integrationAccountId}
      tabIndex={-1}
    >
      <div className="connection-body">
        {renderConnectionHead(account, accounts.length > 1)}
        {renderConnectionProblem(account)}
        {renderAccountAccess(account)}
      </div>
    </div>
  );
}

function renderIntegrationAccountRow(
  actions: IntegrationsPageActions,
  controls: IntegrationAccountControls,
  groupAccounts: readonly IntegrationAccount[],
  account: IntegrationAccount,
): React.ReactNode {
  const commands = integrationAccountCommands(actions, controls, account, null);
  return (
    <div
      className="connection-card"
      id={`integration-account-${account.integrationAccountId}`}
      key={account.integrationAccountId}
      tabIndex={-1}
    >
      <div className="connection-body">
        {renderConnectionHead(account, groupAccounts.length > 1)}
        {renderConnectionProblem(account)}
        {renderMutationFeedback(controls.feedback, {
          kind: "integration_account",
          integrationAccountId: account.integrationAccountId,
        })}
        {renderAccountAccess(account)}
        <div className="connection-command">
          {commands.primary}
          {commands.cancel}
          {commands.secondary}
          {commands.danger}
        </div>
      </div>
    </div>
  );
}

/**
 * One healthy account in a dialog that is about something else (the Slack
 * channels): a single line with the account and its state. The routine
 * commands that a card shows wait behind "…", with the given items first.
 * An account that needs a repair keeps its full card instead.
 */
export function AccountLine(props: {
  readonly account: IntegrationAccount;
  readonly actions: IntegrationsPageActions;
  readonly mutations: MutationLedger;
  readonly pendingAuthorization: PendingProviderAuthorization | null;
  readonly feedback: SettingsMutationFeedback;
  readonly canManage: boolean;
  /** Items before the remove action, such as "Connect another workspace". */
  readonly items: ActionMenuSection["items"];
}): React.ReactNode {
  const [confirming, setConfirming] = React.useState(false);
  const account = props.account;
  const messages = accountMessages();
  const busy = integrationAccountBusy(
    props.mutations,
    props.pendingAuthorization,
    account.integrationAccountId,
  );
  const noun = accountNoun(messages, account);
  return (
    <div
      className="account-line"
      id={`integration-account-${account.integrationAccountId}`}
      tabIndex={-1}
    >
      <div className="account-line-head">
        <strong title={account.displayName}>{account.displayName}</strong>
        <StatusChip
          status={integrationLifecycleStatus(account.lifecycle.kind)}
        />
        {props.canManage ? (
          <ActionMenu
            label={messages.accountOptions(account.displayName)}
            align="end"
            trigger={
              <button
                type="button"
                className="icon-button account-line-more"
                aria-label={messages.accountOptions(account.displayName)}
              >
                <MoreHorizontal size={18} aria-hidden="true" />
              </button>
            }
            sections={[
              {
                id: "account",
                items: [
                  ...props.items,
                  {
                    id: "remove",
                    label: messages.removeOpen(noun),
                    tone: "danger",
                    disabled: busy,
                    onSelect: () => setConfirming(true),
                  },
                ],
              },
            ]}
          />
        ) : null}
      </div>
      <ConfirmInPlace
        confirming={confirming}
        onCancel={() => setConfirming(false)}
        label={messages.removeOpen(noun)}
        question={messages.removeQuestion(account.displayName)}
        consequence={messages.removeConsequence}
        confirmLabel={messages.removeConfirm(account.displayName)}
        busy={busy}
        onConfirm={props.actions.removeAccount}
        data={{ "account-id": account.integrationAccountId }}
      />
      {renderMutationFeedback(props.feedback, {
        kind: "integration_account",
        integrationAccountId: account.integrationAccountId,
      })}
    </div>
  );
}

/**
 * The dialog's title already names the app, so the card leads with the account.
 * "Default" only means something beside another account of the same app.
 */
function renderConnectionHead(
  account: IntegrationAccount,
  showDefault: boolean,
): React.ReactNode {
  return (
    <div className="connection-head">
      <div className="connection-identity">
        <strong title={account.displayName}>{account.displayName}</strong>
      </div>
      <div className="connection-status">
        {showDefault && account.isDefaultForProvider ? (
          <span className="connection-default-tag">
            {accountMessages().defaultAccount}
          </span>
        ) : null}
        <StatusChip
          status={integrationLifecycleStatus(account.lifecycle.kind)}
        />
      </div>
    </div>
  );
}

export function renderConnectionProblem(
  account: IntegrationAccount,
): React.ReactNode {
  const problem = connectionProblem(account);
  if (problem === null) return null;
  return (
    <p className="connection-problem">
      <strong>{problem.cause}</strong> {problem.consequence}
    </p>
  );
}

export function connectionNeedsAttention(account: IntegrationAccount): boolean {
  return connectionProblem(account) !== null;
}

type ConnectionProblem = {
  /** What went wrong, in the operator's words. */
  readonly cause: string;
  /** What stopped working while it stays broken. */
  readonly consequence: string;
};

/**
 * Turns a lifecycle plus its projection reason code into the two things an
 * operator actually needs: what broke, and what it is costing them. Reason
 * codes we have not written copy for still get an honest generic sentence
 * rather than being dropped on the floor.
 */
function connectionProblem(
  account: IntegrationAccount,
): ConnectionProblem | null {
  const messages = accountMessages();
  const service = providerLabel(account.provider);
  const consequence = providerDisconnectedConsequence(
    account.provider,
    portalLanguage(),
  );
  switch (account.lifecycle.kind) {
    case "active":
    case "connecting":
    case "pending_activation":
      return null;
    case "disabled":
      return {
        cause: messages.serviceTurnedOff(service),
        consequence: messages.reconnectToRestore(consequence),
      };
    case "revoked":
      return {
        cause: messages.accessRevoked(service),
        consequence: messages.connectFromScratch(consequence, service),
      };
    case "degraded":
    case "reauth_required":
      return {
        cause: connectionCause(messages, account.lifecycle.reasonCode)(service),
        consequence,
      };
    default:
      return assertNever(account.lifecycle, "Unexpected settings state");
  }
}

function connectionCause(
  messages: AccountMessages,
  reasonCode: string,
): (service: string) => string {
  const causes = messages.causes;
  switch (reasonCode) {
    case "oauth_scope_revoked":
      return causes.oauth_scope_revoked;
    case "provider_credential_revoked":
    case "credential_revoked":
      return causes.credential_revoked;
    case "provider_credential_rotated":
    case "credential_rotated":
      return causes.credential_rotated;
    case "authorization_expired":
      return causes.authorization_expired;
    case "provider_grant_refused":
      return causes.provider_grant_refused;
    case "authorization_cancelled":
      return causes.authorization_cancelled;
    case "provider_manifest_unhealthy":
      return causes.provider_manifest_unhealthy;
    case "provider_webhook_unhealthy":
      return causes.provider_webhook_unhealthy;
    case "provider_rejected":
      return causes.provider_rejected;
    case "provider_configuration_missing":
      return causes.provider_configuration_missing;
    case "provider_account_disabled":
    case "merchant_disabled":
      return causes.account_disabled;
    case "provider_account_removed":
      return causes.account_removed;
    case "automatic_inactivity":
      return causes.automatic_inactivity;
    default:
      return causes.other;
  }
}

/**
 * One sentence says what the account lets Kiji Pantry do, and a second one
 * names what it reaches when that is more than the account itself.
 */
function renderAccountAccess(account: IntegrationAccount): React.ReactNode {
  const messages = accountMessages();
  return (
    <>
      <p className="connection-meta">
        {describeAccountAccess(messages, account)}
      </p>
      {account.selectedResources.length === 0 ||
      account.provider === "slack" ? null : (
        <p className="connection-meta">
          {messages.connectedTo(
            account.selectedResources.map(formatSelectedResource).join(" · "),
          )}
        </p>
      )}
    </>
  );
}

/**
 * Scopes are the provider's vocabulary. For the connections this page
 * onboards, the row says what the granted scope set lets Pantry do instead.
 */
function describeAccountAccess(
  messages: AccountMessages,
  account: IntegrationAccount,
): string {
  const access = messages.access;
  switch (account.provider) {
    case "google_drive":
    case "slack":
    case "square":
    case "whatsapp":
      return access[account.provider];
    case "gmail":
      return isFullMailboxGmailAccount(account)
        ? access.gmailMailbox
        : access.gmailSendOnly;
    default:
      return account.scopes.length === 0
        ? messages.noScopes
        : account.scopes.join(", ");
  }
}

/**
 * Every card offers at most one filled button (the move that its current state
 * actually calls for). The other actions stay visible beside it as quiet ones,
 * so a person can tell repair from routine without opening anything.
 */
export type IntegrationAccountCommands = {
  /** The repair action that the card's state calls for. */
  readonly primary: React.ReactNode | null;
  /** "Cancel" while a consent window is open. */
  readonly cancel: React.ReactNode | null;
  /** Everything else that keeps the connection. */
  readonly secondary: readonly React.ReactNode[];
  /**
   * The commands that cut the connection off. A card lists them after
   * `secondary`; a view of one account gives them their own section.
   */
  readonly danger: readonly React.ReactNode[];
};

/**
 * `subject` names the account on the commands that cut it off ("Disconnect
 * support@example.com"). A view that shows one account passes it; a card in a
 * list already carries the account's name and passes null.
 */
export function integrationAccountCommands(
  actions: IntegrationsPageActions,
  controls: IntegrationAccountControls,
  account: IntegrationAccount,
  subject: string | null,
): IntegrationAccountCommands {
  const provider = reconnectableProvider(account.provider);
  const rowBusy = integrationAccountBusy(
    controls.mutations,
    controls.pendingAuthorization,
    account.integrationAccountId,
  );
  const messages = accountMessages();
  const service = providerLabel(account.provider);
  const waiting = awaitingAccountAuthorization(
    controls.pendingAuthorization,
    account.integrationAccountId,
  );
  // Reconnect is a repair: it shows only when the account needs one.
  const reconnectButton = (): React.ReactNode =>
    provider === null ? null : (
      <Button
        key="reconnect"
        variant="primary"
        data-provider={provider}
        data-account-id={account.integrationAccountId}
        onClick={actions.reconnectAccount}
        aria-label={messages.reconnectInPopup(service)}
        disabled={rowBusy}
      >
        {waiting
          ? PROVIDER_ONBOARDING_MESSAGES[portalLanguage()].waitingFor(
              authorizationServiceName(account.provider),
            )
          : messages.reconnectService(service)}
      </Button>
    );
  const refreshResources =
    account.provider === "square" ? (
      <Button
        key="refresh-resources"
        data-account-id={account.integrationAccountId}
        onClick={actions.refreshAccountResources}
        disabled={rowBusy}
      >
        {messages.refreshLocations}
      </Button>
    ) : null;
  const cancelAuthorization = waiting ? (
    <Button
      key="cancel-authorization"
      onClick={actions.cancelProviderAuthorization}
    >
      {messages.cancel}
    </Button>
  ) : null;
  // The one action that cuts the account off. Removal revokes the stored
  // sign-in or key and erases what the account held, so a softer
  // "Disconnect" beside it would only leave a second, weaker way out.
  const remove = (
    <ConfirmInPlace
      key="remove"
      label={messages.removeOpen(subject ?? accountNoun(messages, account))}
      question={messages.removeQuestion(subject ?? account.displayName)}
      consequence={messages.removeConsequence}
      confirmLabel={messages.removeConfirm(subject ?? account.displayName)}
      busy={
        rowBusy ||
        (account.lifecycle.kind === "disabled" &&
          account.isDefaultForProvider &&
          account.accountKind !== "mailbox")
      }
      onConfirm={actions.removeAccount}
      data={{ "account-id": account.integrationAccountId }}
    />
  );

  switch (account.lifecycle.kind) {
    case "connecting":
    case "pending_activation":
      return {
        primary: null,
        cancel: cancelAuthorization,
        secondary: [],
        danger: [
          <ConfirmButton
            key="disable"
            confirmKey={`disable:${account.integrationAccountId}`}
            pendingConfirm={controls.pendingConfirm}
            requestConfirm={controls.requestConfirm}
            onConfirmed={actions.disableAccount}
            disabled={rowBusy}
            label={
              subject === null
                ? messages.disable
                : messages.disableSubject(subject)
            }
            confirmLabel={
              subject === null
                ? messages.confirmDisable
                : messages.confirmDisableSubject(subject)
            }
            data={{ "account-id": account.integrationAccountId }}
          />,
        ],
      };
    case "active":
      return {
        // A sign-in window that is already open still shows what it waits for.
        primary: waiting ? reconnectButton() : null,
        cancel: cancelAuthorization,
        secondary: [
          account.isDefaultForProvider ? null : (
            <Button
              key="default"
              data-account-id={account.integrationAccountId}
              onClick={actions.setDefaultAccount}
              disabled={rowBusy}
            >
              {messages.makeDefault}
            </Button>
          ),
          refreshResources,
        ].filter(Boolean),
        danger: [remove],
      };
    case "degraded":
    case "reauth_required":
      return {
        primary: reconnectButton(),
        cancel: cancelAuthorization,
        secondary: [refreshResources].filter(Boolean),
        danger: [remove],
      };
    case "disabled":
      return {
        primary: reconnectButton(),
        cancel: cancelAuthorization,
        secondary: [],
        danger: [remove],
      };
    case "revoked":
      return { primary: null, cancel: null, secondary: [], danger: [] };
    default:
      return assertNever(account.lifecycle, "Unexpected settings state");
  }
}

/** What the card's own remove action calls the account. */
function accountNoun(
  messages: AccountMessages,
  account: IntegrationAccount,
): string {
  return account.provider === "slack"
    ? messages.thisSlackWorkspace
    : messages.thisAccount(providerLabel(account.provider));
}
