import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { ProviderTile, formatRelativeTime } from "@kiji-kinetics/ui/page-components";
import { PROVIDER_PRESENTATION } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import {
  LastAttemptNotice,
  ProviderConnectAction,
  providerAttemptFailureCopy,
  type ProviderAttemptDiagnostics,
  type ProviderConnectionState,
} from "../../provider-onboarding";
import { gmailPauseCopy } from "@kiji-kinetics/area-inbox-contract/ui/pages/agent-mailbox";
import type { AgentMailboxView } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import { ConsentPoint } from "./connect-consent-dialog";
import { EmailReviewSurface } from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/review";
import { mailboxCanTurnOn, turnOnHint } from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/model";
import {
  MailboxModelConsent,
  useMailboxModelConsent,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/model-consent";
import {
  useMailboxSetup,
  type MailboxSetupControl,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/use-mailbox-setup";
import {
  type IntegrationAccountCommands,
  integrationAccountCommands,
  renderConnectionProblem,
} from "./accounts";
import {
  type GmailIntegrationPanelProps,
  type GmailMailboxEntry,
  gmailMailboxEntrySummary,
  settingsEmailReviewBusy,
  settingsEmailReviewFeedback,
} from "./gmail";
import {
  GMAIL_VIEW_FOCUS_ID,
  mutationBlocked,
  renderMutationFeedback,
} from "./settings-support";
import type { IntegrationsPageActions } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import { Button, ConfirmInPlace } from "@kiji-kinetics/ui/index";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";

/** The text of the Email dialog: its list of mailboxes and one mailbox. */
export const MAILBOX_MESSAGES = defineMessages({
  en: {
    mailboxes: "Mailboxes",
    addAnotherMailbox: "Add another mailbox",
    connectGmailMailbox: "Connect a Gmail mailbox",
    answersNewMail: "The agent answers new mail",
    answersNewMailDetail:
      "Routine replies go out after you turn the mailbox on. Sensitive replies wait as drafts for you.",
    useShopAddress: "Use a shop address",
    useShopAddressDetail:
      "Not a personal inbox. Kiji Pantry can read all mail in the account.",
    inControl: "You stay in control",
    inControlDetail: "Turn the mailbox off or remove it at any time.",
    continueWithGoogle: "Continue with Google",
    waitForGoogle:
      "Finish the sign-in in the Google window. This page updates by itself.",
    finePrint:
      "Kiji keeps no message text, attachments or reply text. Your AI model provider reads the mail that the agent answers, under its own data terms.",
    addSendOnly: "Add another send-only Gmail",
    connectSendOnly: "Connect send-only Gmail",
    sendOnlyHelp:
      "Only to send the messages you approve. Kiji Pantry reads no mail.",
    turnOff: "Turn off",
    finishSetup: "Finish setup",
    acceptTermsAgain:
      "The agent answers no new mail until you accept the terms of the AI model again. The model changed, or Kiji's review of it ended.",
    /** Follows the hint that says that Kiji has not reviewed the model. */
    notReviewed: (hint: string) =>
      `${hint} The agent answers no new mail with it.`,
    lostAccess: (agent: string) =>
      `${agent} lost access that it needs to answer mail. Finish setup gives it back.`,
    turnOn: "Turn on",
    setupNotChecked: "Kiji Pantry could not check what this mailbox needs.",
    reconnectFirst:
      "Reconnect Gmail first. Kiji Pantry reads no mail while Gmail refuses it.",
    checkingSetup: "Kiji Pantry checks what this mailbox needs.",
    syncStopped:
      "Gmail stopped the mail sync. Restart it to read new mail from now. Mail that arrived in between stays in Gmail, unread.",
    restartSync: "Restart mail sync",
    connectedAgain:
      "Gmail is connected again. Resume to read the new mail that waits in Gmail.",
    resume: "Resume",
    paused: (reason: string, when: string) =>
      `${reason} Paused ${when}. New mail stays in Gmail, unread.`,
    skipAndResume: "Skip this message and resume",
    removeEllipsis: (address: string) => `Remove ${address}…`,
    removeQuestion: (address: string) => `Remove ${address}?`,
    removeConsequence:
      "Kiji Pantry stops reading mail, cancels emails waiting to send, deletes the drafts it made and its Google sign-in. To use this mailbox again, connect it again.",
    removeAddress: (address: string) => `Remove ${address}`,
  },
  ja: {
    mailboxes: "メールボックス",
    addAnotherMailbox: "別のメールボックスを追加",
    connectGmailMailbox: "Gmail のメールボックスを接続",
    answersNewMail: "エージェントが新しいメールに返信します",
    answersNewMailDetail:
      "メールボックスをオンにすると、定型の返信が送信されます。慎重な対応が必要な返信は、下書きとしてあなたの確認を待ちます。",
    useShopAddress: "お店のアドレスを使う",
    useShopAddressDetail:
      "個人の受信トレイは使わないでください。Kiji Pantry はアカウント内のすべてのメールを読めます。",
    inControl: "いつでも管理できます",
    inControlDetail:
      "メールボックスは、いつでもオフにしたり削除したりできます。",
    continueWithGoogle: "Google で続ける",
    waitForGoogle:
      "Google のウィンドウでログインを完了してください。このページは自動で更新されます。",
    finePrint:
      "Kiji はメール本文、添付ファイル、返信の本文を保存しません。エージェントが返信するメールは、AI モデルのプロバイダーが自社のデータ規約のもとで読みます。",
    addSendOnly: "送信専用の Gmail をもう1つ追加",
    connectSendOnly: "送信専用の Gmail を接続",
    sendOnlyHelp:
      "承認したメッセージの送信にだけ使います。Kiji Pantry はメールを読みません。",
    turnOff: "オフにする",
    finishSetup: "設定を完了",
    acceptTermsAgain:
      "AI モデルの規約にもう一度同意するまで、エージェントは新しいメールに返信しません。モデルが変わったか、Kiji によるモデルの審査期間が終わりました。",
    notReviewed: (hint) =>
      `${hint}このモデルでは、エージェントは新しいメールに返信しません。`,
    lostAccess: (agent) =>
      `${agent} は、メールに返信するために必要なアクセスを失いました。「設定を完了」でアクセスを戻します。`,
    turnOn: "オンにする",
    setupNotChecked:
      "Kiji Pantry は、このメールボックスに必要なものを確認できませんでした。",
    reconnectFirst:
      "先に Gmail を再接続してください。Gmail が拒否している間、Kiji Pantry はメールを読みません。",
    checkingSetup:
      "Kiji Pantry がこのメールボックスに必要なものを確認しています。",
    syncStopped:
      "Gmail がメールの同期を止めました。同期を再開すると、今から届くメールを読みます。その間に届いたメールは、未読のまま Gmail に残ります。",
    restartSync: "メールの同期を再開",
    connectedAgain:
      "Gmail に再接続しました。再開すると、Gmail で待っている新しいメールを読みます。",
    resume: "再開",
    paused: (reason, when) =>
      `${reason}${when}に一時停止しました。新しいメールは未読のまま Gmail に残ります。`,
    skipAndResume: "このメッセージを飛ばして再開",
    removeEllipsis: (address) => `${address} を削除…`,
    removeQuestion: (address) => `${address} を削除しますか？`,
    removeConsequence:
      "Kiji Pantry はメールの読み込みを止め、送信待ちのメールを取り消し、作成した下書きと Google のログイン情報を削除します。このメールボックスをもう一度使うには、接続し直してください。",
    removeAddress: (address) => `${address} を削除`,
  },
});

/**
 * The email onboarding card, built like the consent sheet: three short points
 * and one action. The points are the consent, so the action opens Google
 * itself. The send-only choice is one secondary button.
 */
export function GmailConnectionSetup(props: {
  readonly connected: boolean;
  readonly sendOnlyConnected: boolean;
  readonly state: ProviderConnectionState;
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MAILBOX_MESSAGES);
  const language = useLanguage();
  return (
    <section
      className="provider-consent"
      aria-label={
        props.connected
          ? messages.addAnotherMailbox
          : messages.connectGmailMailbox
      }
    >
      <ul className="connect-consent-points">
        <ConsentPoint
          title={messages.answersNewMail}
          detail={messages.answersNewMailDetail}
        />
        <ConsentPoint
          title={messages.useShopAddress}
          detail={messages.useShopAddressDetail}
          mark="caution"
        />
        <ConsentPoint
          title={messages.inControl}
          detail={messages.inControlDetail}
        />
      </ul>
      <ProviderConnectAction
        id="gmail-setup"
        service="Google"
        label={messages.continueWithGoogle}
        state={props.state}
        disabled={false}
        connect={props.actions.connectGmail}
        cancel={props.actions.cancelProviderAuthorization}
        help={null}
        waitingHint={messages.waitForGoogle}
        language={language}
      />
      {props.lastAttempt === null ? null : (
        <LastAttemptNotice
          attempt={props.lastAttempt}
          copy={providerAttemptFailureCopy(
            "Google",
            props.lastAttempt.reasonCode,
            language,
          )}
          language={language}
        />
      )}
      <p className="connection-fine-print">{messages.finePrint}</p>
      <div className="connection-actions provider-onboarding-actions">
        <Button
          onClick={props.actions.connectGmailSendOnly}
          disabled={
            props.state.kind === "opening" || props.state.kind === "waiting"
          }
          aria-describedby="gmail-send-only-help"
        >
          {props.sendOnlyConnected
            ? messages.addSendOnly
            : messages.connectSendOnly}
        </Button>
        <p id="gmail-send-only-help" className="notice-text">
          {messages.sendOnlyHelp}
        </p>
      </div>
    </section>
  );
}

/**
 * One mailbox's own view, in one column: the switch, what holds the mailbox
 * back, the emails that wait for review, and one remove action. Every
 * control names or carries this mailbox's account and no other mailbox
 * renders, so an action cannot reach the wrong one.
 */
export function GmailMailboxDetail(props: {
  readonly panel: GmailIntegrationPanelProps;
  readonly entry: GmailMailboxEntry;
  readonly listHref: string;
  /** The back link's label; the dialog's list of mailboxes by default. */
  readonly backLabel?: string;
  /** A page of its own: the address is the page's heading. */
  readonly page?: boolean;
}): React.ReactNode {
  const messages = useMessages(MAILBOX_MESSAGES);
  const language = useLanguage();
  const panel = props.panel;
  const entry = props.entry;
  const mailbox = entry.kind === "mailbox" ? entry.mailbox : null;
  const commands =
    entry.account === null || !panel.canManage
      ? null
      : integrationAccountCommands(
          panel.actions,
          {
            mutations: panel.mutations,
            pendingAuthorization: panel.pendingAuthorization,
            pendingConfirm: panel.pendingConfirm,
            requestConfirm: panel.requestConfirm,
            feedback: panel.feedback,
          },
          entry.account,
          entry.address,
        );
  const busy = mutationBlocked(panel.mutations, {
    kind: "agent_mailbox",
    integrationAccountId: entry.integrationAccountId,
  });
  // A person who can change the mailbox sees what it still needs. The setup
  // is read for a mailbox whose Gmail connection works.
  const setup = useMailboxSetup(
    panel.actions.readMailboxSetup,
    mailbox !== null &&
      panel.canManage &&
      mailbox.connectionLifecycle === "active"
      ? mailbox.integrationAccountId
      : null,
    mailbox === null
      ? ""
      : `${mailbox.binding?.mailboxBindingId ?? ""}:${String(mailbox.binding?.currentRevision ?? 0)}:${mailbox.policy.kind}`,
    !busy,
  );
  const ownsProposal = proposalBelongsToAccount.bind(
    null,
    entry.integrationAccountId,
  );
  return (
    <article
      className="mailbox-detail"
      data-presentation={props.page === true ? "page" : undefined}
      aria-labelledby={GMAIL_VIEW_FOCUS_ID}
    >
      <a className="mailbox-back" href={props.listHref}>
        <span aria-hidden="true">←</span>{" "}
        {props.backLabel ?? messages.mailboxes}
      </a>
      <header
        className="mailbox-detail-head"
        id={`integration-account-${entry.integrationAccountId}`}
      >
        <ProviderTile
          provider={PROVIDER_PRESENTATION.gmail.tile}
          label="Gmail"
        />
        <div>
          {props.page === true ? (
            <h1 id={GMAIL_VIEW_FOCUS_ID} tabIndex={-1}>
              {entry.address}
            </h1>
          ) : (
            <h3 id={GMAIL_VIEW_FOCUS_ID} tabIndex={-1}>
              {entry.address}
            </h3>
          )}
          {/* The sentence starts with the state, so the view needs no chip. */}
          <p>{gmailMailboxEntrySummary(panel.installations, entry)}</p>
        </div>
      </header>
      {mailbox === null || !panel.canManage ? null : (
        <GmailMailboxSwitch
          mailbox={mailbox}
          busy={busy}
          setup={setup}
          actions={panel.actions}
        />
      )}
      {renderMutationFeedback(panel.feedback, {
        kind: "agent_mailbox",
        integrationAccountId: entry.integrationAccountId,
      })}
      {renderMutationFeedback(panel.feedback, {
        kind: "integration_account",
        integrationAccountId: entry.integrationAccountId,
      })}
      <GmailMailboxRepair
        entry={entry}
        commands={commands}
        busy={busy}
        canManage={panel.canManage}
        actions={panel.actions}
      />
      <EmailReviewSurface
        queue={{
          replies: panel.emailReplies.filter(ownsProposal),
          operational: panel.emailOperational.filter(ownsProposal),
        }}
        canManage={panel.canManage}
        context="workspace"
        actions={panel.actions}
        isBusy={settingsEmailReviewBusy.bind(null, panel.mutations)}
        feedback={settingsEmailReviewFeedback.bind(null, panel.feedback)}
        language={language}
      />
      {panel.canManage ? (
        <GmailRemoveSection
          address={entry.address}
          mailbox={mailbox}
          commands={commands}
          busy={busy}
          actions={panel.actions}
        />
      ) : null}
    </article>
  );
}

function proposalBelongsToAccount(
  integrationAccountId: string,
  proposal: { readonly integrationAccountId: string },
): boolean {
  return proposal.integrationAccountId === integrationAccountId;
}

/**
 * The one control of the mailbox. While it is off, Turn on makes every change
 * that the mailbox needs and turns it on with the default limits, in one
 * press. Kiji must have reviewed the workspace's AI model for email, and
 * the checkbox above Turn on accepts its data terms. While it is on, Turn
 * off stops it. Finish setup shows only when someone removed access that
 * the agent needs, and Continue only when the model changed or its review
 * ended, so its terms need a new acceptance.
 */
function GmailMailboxSwitch(props: {
  readonly mailbox: AgentMailboxView;
  readonly busy: boolean;
  readonly setup: MailboxSetupControl;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MAILBOX_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const language = useLanguage();
  const tryAgain = shared.tryAgain;
  const mailbox = props.mailbox;
  const setup = props.setup.state;
  const plan = setup.kind === "ready" ? setup.plan : null;
  const consent = useMailboxModelConsent(plan);
  const hintId = `mailbox-switch-hint-${mailbox.integrationAccountId}`;
  const settling = props.busy || props.setup.reading;
  const press = (turnOn: boolean): (() => void) | undefined =>
    plan === null
      ? undefined
      : props.actions.setUpMailbox.bind(null, {
          integrationAccountId: mailbox.integrationAccountId,
          address: mailbox.observedAddress,
          agent: plan.agent,
          turnOn,
          accepted: consent.accepted,
        });
  const consentField =
    consent.review === null ? null : (
      <MailboxModelConsent
        review={consent.review}
        accepted={consent.accepted !== null}
        disabled={settling}
        onChange={consent.setAccepted}
        language={language}
      />
    );
  if (mailbox.policy.kind === "enabled") {
    const unfinished = plan !== null && plan.next !== null;
    return (
      <div className="mailbox-switch">
        <div className="connection-actions">
          <Button
            data-account-id={mailbox.integrationAccountId}
            onClick={props.actions.disableMailbox}
            disabled={props.busy}
          >
            {messages.turnOff}
          </Button>
          {consent.review === null && unfinished ? (
            <Button
              aria-describedby={hintId}
              onClick={press(false)}
              disabled={settling}
            >
              {messages.finishSetup}
            </Button>
          ) : null}
        </div>
        {consent.review !== null ? (
          <>
            <p className="notice-text" id={hintId}>
              {messages.acceptTermsAgain}
            </p>
            {consentField}
            <div className="connection-actions">
              <Button
                variant="primary"
                onClick={press(false)}
                disabled={consent.accepted === null || settling}
              >
                {shared.continue}
              </Button>
            </div>
          </>
        ) : plan !== null && plan.model.kind === "not_reviewed" ? (
          <p className="notice-text" id={hintId}>
            {messages.notReviewed(turnOnHint(plan, language))}
          </p>
        ) : unfinished && plan !== null ? (
          <p className="notice-text" id={hintId}>
            {messages.lostAccess(plan.agent.name)}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mailbox-switch">
      {consentField}
      <Button
        variant="primary"
        aria-describedby={hintId}
        onClick={press(true)}
        disabled={
          plan === null || !mailboxCanTurnOn(plan, consent.accepted) || settling
        }
      >
        {messages.turnOn}
      </Button>
      <p className="notice-text" id={hintId}>
        {plan !== null
          ? turnOnHint(plan, language)
          : setup.kind === "failed"
            ? messages.setupNotChecked
            : setup.kind === "absent"
              ? messages.reconnectFirst
              : messages.checkingSetup}
      </p>
      {setup.kind === "failed" ? (
        <div className="connection-actions">
          <Button onClick={props.setup.retry}>{tryAgain}</Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What holds the mailbox back, with the one action that repairs it. A mail
 * sync that Gmail stopped comes first, with Restart. A Gmail connection that
 * Google refuses comes next, with Reconnect, because no resume works before
 * it. A pause comes last, with Resume. A mailbox that works shows nothing
 * here.
 */
function GmailMailboxRepair(props: {
  readonly entry: GmailMailboxEntry;
  readonly commands: IntegrationAccountCommands | null;
  readonly busy: boolean;
  readonly canManage: boolean;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MAILBOX_MESSAGES);
  const language = useLanguage();
  const account = props.entry.account;
  const mailbox = props.entry.kind === "mailbox" ? props.entry.mailbox : null;
  // Gmail no longer serves the point where the mail sync stopped. The
  // sign-in still works, so the sync starts again from now.
  if (
    mailbox !== null &&
    mailbox.policy.kind === "enabled" &&
    account !== null &&
    account.lifecycle.kind === "degraded" &&
    account.lifecycle.reasonCode === "gmail_history_expired"
  ) {
    return (
      <div className="notice notice-warning mailbox-banner" role="status">
        <p>{messages.syncStopped}</p>
        {props.canManage ? (
          <div className="connection-actions">
            <Button
              data-account-id={mailbox.integrationAccountId}
              onClick={props.actions.reconnectMailbox}
              disabled={props.busy}
            >
              {messages.restartSync}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }
  if (account !== null && gmailRefuses(account.lifecycle.kind)) {
    return (
      <div className="notice notice-warning mailbox-banner" role="status">
        {renderConnectionProblem(account)}
        {props.commands === null ? null : (
          <div className="connection-actions">
            {props.commands.primary}
            {props.commands.cancel}
          </div>
        )}
      </div>
    );
  }
  const paused =
    mailbox?.runtime?.processing.kind === "paused"
      ? mailbox.runtime.processing
      : null;
  if (mailbox === null || paused === null) return null;
  const reason = paused.reason;
  // Gmail refused the sign-in and works again after a reconnect. The mail
  // sync starts again from where it stopped, so no mail is skipped.
  if (reason.kind === "authorization_expired") {
    return (
      <div className="notice notice-warning mailbox-banner" role="status">
        <p>{messages.connectedAgain}</p>
        {props.canManage ? (
          <div className="connection-actions">
            <Button
              data-account-id={mailbox.integrationAccountId}
              onClick={props.actions.reconnectMailbox}
              disabled={props.busy}
            >
              {messages.resume}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="notice notice-warning mailbox-banner" role="status">
      <p>
        {messages.paused(
          gmailPauseCopy(reason, language),
          formatRelativeTime(paused.pausedAt),
        )}
      </p>
      {props.canManage ? (
        <div className="connection-actions">
          <Button
            data-account-id={mailbox.integrationAccountId}
            onClick={props.actions.resumeMailbox}
            disabled={props.busy}
          >
            {messages.resume}
          </Button>
          {reason.providerMessageId === null ? null : (
            <Button
              data-account-id={mailbox.integrationAccountId}
              data-message-id={reason.providerMessageId}
              onClick={props.actions.skipAndResumeMailbox}
              disabled={props.busy}
            >
              {messages.skipAndResume}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Google refuses Kiji Pantry, so only a new Google sign-in repairs it. */
function gmailRefuses(lifecycle: string): boolean {
  return (
    lifecycle === "degraded" ||
    lifecycle === "reauth_required" ||
    lifecycle === "disabled"
  );
}

/**
 * The one action that cuts a mailbox off. It is destructive, so it confirms
 * in place and names every consequence before it runs. Turn off already
 * pauses a mailbox, so no second, softer remove action exists. A send-only
 * connection has no mailbox: it shows the account's own remove action.
 */
function GmailRemoveSection(props: {
  readonly address: string;
  readonly mailbox: AgentMailboxView | null;
  readonly commands: IntegrationAccountCommands | null;
  readonly busy: boolean;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const messages = useMessages(MAILBOX_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const mailbox = props.mailbox;
  if (mailbox === null) {
    const disconnect = props.commands === null ? [] : props.commands.danger;
    if (disconnect.length === 0) return null;
    return (
      <section
        className="mailbox-section mailbox-danger"
        aria-label={shared.remove}
      >
        {disconnect}
      </section>
    );
  }
  return (
    <section
      className="mailbox-section mailbox-danger"
      aria-label={shared.remove}
    >
      <ConfirmInPlace
        label={messages.removeEllipsis(props.address)}
        question={messages.removeQuestion(props.address)}
        consequence={messages.removeConsequence}
        confirmLabel={messages.removeAddress(props.address)}
        busy={props.busy}
        onConfirm={props.actions.revokeMailbox}
        data={{ "account-id": mailbox.integrationAccountId }}
      />
    </section>
  );
}
