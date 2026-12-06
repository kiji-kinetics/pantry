import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { useLocation } from "react-router";
import {
  EmptyState,
  ProviderTile,
  StatusChip,
  type StatusChipStatus,
} from "@kiji-kinetics/ui/page-components";
import {
  MutationLedger,
  type OrganisationMutation,
} from "@kiji-kinetics/control/portal/mutation-state";
import type { ProviderAttemptDiagnostics } from "../../provider-onboarding";
import { emailReplyIsOpenable, gmailMailboxStatus, gmailMailboxSummary, type MailboxInstallationOption } from "@kiji-kinetics/area-inbox-contract/ui/pages/agent-mailbox";
import type { AgentMailboxView, EmailReplyQueueItem, EmailOperationalQueueItem } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import { PROVIDER_PRESENTATION } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import { ConnectionDialog } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/connection-dialog";
import type { EmailReviewMutation } from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/review";
import { assertNever } from "@kiji-kinetics/std";
import { matchesRequestedIntegrationAccountId } from "./integrations-page";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";
import {
  GmailConnectionSetup,
  GmailMailboxDetail,
  MAILBOX_MESSAGES,
} from "./mailbox";
import {
  GMAIL_VIEW_FOCUS_ID,
  integrationAccountIsConnected,
  integrationLifecycleStatus,
  isFullMailboxGmailAccount,
  isSendOnlyGmailAccount,
  mutationBlocked,
  mutationFeedbackMessage,
  providerConnectionState,
} from "./settings-support";
import type { IntegrationAccount } from "@kiji-kinetics/control-api/portal/settings";
import type { IntegrationsPageActions, PendingProviderAuthorization, SettingsMutationFeedback } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";

const MESSAGES = defineMessages({
  en: {
    draftsWaiting: (count: number) =>
      count === 0
        ? "No drafts waiting"
        : `${count} ${count === 1 ? "draft" : "drafts"} waiting`,
    sendOnly: "Send only",
    sendOnlySummary:
      "Send only. Kiji Pantry sends email from this address after you approve it. It reads no mail.",
    noSettingsSummary:
      "Connected. Mailbox settings are not available for this account yet.",
    sendsApproved: (waiting: string) => `Sends approved email · ${waiting}`,
    noSettingsYet: "No mailbox settings yet",
    noAgent: (waiting: string) => `No agent · ${waiting}`,
    agentAssigned: "Agent assigned",
    addMailbox: "Add mailbox",
    noneConnected: "No mailbox is connected",
    noneConnectedDetail:
      "A workspace admin can connect a Gmail mailbox for an agent to read and answer.",
    noneYet: "No mailbox yet",
    noneYetDetail:
      "Connect a Gmail support address. The agent reads its mail and prepares replies.",
    addAMailbox: "Add a mailbox",
  },
  ja: {
    draftsWaiting: (count) =>
      count === 0
        ? "確認待ちの下書きはありません"
        : `確認待ちの下書き ${count}件`,
    sendOnly: "送信専用",
    sendOnlySummary:
      "送信専用。承認したメールを、Kiji Pantry がこのアドレスから送信します。メールは読みません。",
    noSettingsSummary:
      "接続済み。このアカウントでは、メールボックスの設定はまだ使えません。",
    sendsApproved: (waiting) => `承認したメールを送信 · ${waiting}`,
    noSettingsYet: "メールボックスの設定はまだありません",
    noAgent: (waiting) => `エージェントなし · ${waiting}`,
    agentAssigned: "エージェント割り当て済み",
    addMailbox: "メールボックスを追加",
    noneConnected: "接続したメールボックスはありません",
    noneConnectedDetail:
      "エージェントが読んで返信する Gmail のメールボックスは、ワークスペースの管理者が接続します。",
    noneYet: "メールボックスはまだありません",
    noneYetDetail:
      "問い合わせ用の Gmail アドレスを接続してください。エージェントがメールを読み、返信を用意します。",
    addAMailbox: "メールボックスを追加",
  },
});

type GmailMessages = (typeof MESSAGES)["en"];

export type GmailIntegrationPanelProps = {
  readonly accounts: readonly IntegrationAccount[];
  /** The `account` query parameter: one mailbox's view, or null for the list. */
  readonly selectedAccountId: string | null;
  readonly agentMailboxes: readonly AgentMailboxView[];
  readonly emailReplies: readonly EmailReplyQueueItem[];
  readonly emailOperational: readonly EmailOperationalQueueItem[];
  readonly installations: readonly MailboxInstallationOption[];
  readonly canManage: boolean;
  readonly mutations: MutationLedger;
  readonly pendingAuthorization: PendingProviderAuthorization | null;
  readonly pendingConfirm: string | null;
  readonly requestConfirm: (key: string) => void;
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
  readonly actions: IntegrationsPageActions;
  readonly feedback: SettingsMutationFeedback;
};

/**
 * One Gmail connection as the Email dialog lists it. A full mailbox carries
 * the agent's view of it. A send-only account, or a mailbox whose agent view
 * the workspace cannot read yet, carries the connection alone.
 */
export type GmailMailboxEntry =
  | {
      readonly kind: "mailbox";
      readonly integrationAccountId: string;
      readonly address: string;
      readonly mailbox: AgentMailboxView;
      readonly account: IntegrationAccount | null;
    }
  | {
      readonly kind: "connection";
      readonly integrationAccountId: string;
      readonly address: string;
      readonly account: IntegrationAccount;
    };

/**
 * The Email dialog. With no mailbox selected it lists every connection. With
 * one selected it shows that mailbox alone, so that no control on screen can
 * change another mailbox.
 */
export function GmailIntegrationPanel(
  props: GmailIntegrationPanelProps,
): React.ReactNode {
  const location = useLocation();
  const entries = gmailMailboxEntries(props.accounts, props.agentMailboxes);
  const selectedId =
    props.selectedAccountId ??
    emailReviewAccountId(
      location.hash,
      props.emailReplies,
      props.emailOperational,
    );
  const selected =
    selectedId === null
      ? null
      : (entries.find(matchesGmailMailboxEntry.bind(null, selectedId)) ?? null);
  const shownId = selected === null ? null : selected.integrationAccountId;
  const previousShownId = React.useRef<string | null | undefined>(undefined);
  React.useEffect(
    focusGmailViewAfterSwitch.bind(null, previousShownId, shownId),
    [shownId],
  );
  React.useEffect(focusEmailReviewFromLocationHash, [
    props.emailReplies,
    props.emailOperational,
    shownId,
  ]);
  if (selected === null) {
    return (
      <GmailMailboxList
        panel={props}
        entries={entries}
        pathname={location.pathname}
        search={location.search}
      />
    );
  }
  return (
    <GmailMailboxDetail
      key={selected.integrationAccountId}
      panel={props}
      entry={selected}
      listHref={gmailMailboxHref(location.pathname, location.search, null)}
    />
  );
}

export function gmailMailboxEntries(
  accounts: readonly IntegrationAccount[],
  mailboxes: readonly AgentMailboxView[],
): readonly GmailMailboxEntry[] {
  const entries: GmailMailboxEntry[] = [];
  const listed = new Set<string>();
  for (const mailbox of mailboxes) {
    listed.add(mailbox.integrationAccountId);
    entries.push({
      kind: "mailbox",
      integrationAccountId: mailbox.integrationAccountId,
      address: mailbox.observedAddress,
      mailbox,
      account:
        accounts.find(
          matchesRequestedIntegrationAccountId.bind(
            null,
            mailbox.integrationAccountId,
          ),
        ) ?? null,
    });
  }
  for (const account of accounts) {
    if (listed.has(account.integrationAccountId)) continue;
    entries.push({
      kind: "connection",
      integrationAccountId: account.integrationAccountId,
      address: account.displayName,
      account,
    });
  }
  return entries;
}

export function matchesGmailMailboxEntry(
  integrationAccountId: string,
  entry: GmailMailboxEntry,
): boolean {
  return entry.integrationAccountId === integrationAccountId;
}

/**
 * The link for one mailbox's view, or for the list when `accountId` is null.
 * It keeps every other query parameter and drops the hash, so the list link
 * also leaves a review that the hash had opened.
 */
function gmailMailboxHref(
  pathname: string,
  search: string,
  accountId: string | null,
): string {
  const parameters = new URLSearchParams(search);
  if (accountId === null) parameters.delete("account");
  else parameters.set("account", accountId);
  const query = parameters.toString();
  return query.length === 0 ? pathname : `${pathname}?${query}`;
}

/**
 * A link to one review (`#email-review-<proposal>`) names no mailbox. Reviews
 * live in a mailbox's own view, so the link opens the mailbox that owns the
 * proposal.
 */
function emailReviewAccountId(
  hash: string,
  replies: readonly EmailReplyQueueItem[],
  operational: readonly EmailOperationalQueueItem[],
): string | null {
  const encodedId = hash.slice(1);
  if (!encodedId.startsWith("email-review-")) return null;
  let proposalId: string;
  try {
    proposalId = decodeURIComponent(encodedId).slice("email-review-".length);
  } catch {
    return null;
  }
  for (const proposal of [...replies, ...operational]) {
    if (proposal.proposalId === proposalId)
      return proposal.integrationAccountId;
  }
  return null;
}

/**
 * A click on a row or on the back link removes the element that had focus.
 * Focus moves to the new view, so a keyboard or screen-reader user lands on
 * it. The first render leaves focus where the dialog put it.
 */
function focusGmailViewAfterSwitch(
  previous: React.RefObject<string | null | undefined>,
  shownId: string | null,
): void {
  const switched =
    previous.current !== undefined && previous.current !== shownId;
  previous.current = shownId;
  if (switched) document.getElementById(GMAIL_VIEW_FOCUS_ID)?.focus();
}

function emailDraftsWaiting(
  replies: readonly EmailReplyQueueItem[],
  operational: readonly EmailOperationalQueueItem[],
  integrationAccountId: string,
): number {
  let waiting = 0;
  for (const proposal of [...replies, ...operational]) {
    if (
      proposal.integrationAccountId === integrationAccountId &&
      emailReplyIsOpenable(proposal.lifecycleKind)
    )
      waiting += 1;
  }
  return waiting;
}

/** The assigned agent's name, or null when the list of agents lacks it. */
function mailboxAgentName(
  installations: readonly MailboxInstallationOption[],
  mailbox: AgentMailboxView,
): string | null {
  if (mailbox.binding === null) return null;
  return (
    installations.find(
      matchesMailboxInstallation.bind(null, mailbox.binding.installationId),
    )?.label ?? null
  );
}

function matchesMailboxInstallation(
  installationId: string,
  option: MailboxInstallationOption,
): boolean {
  return option.installationId === installationId;
}

function gmailMailboxEntryStatus(
  messages: GmailMessages,
  connected: string,
  entry: GmailMailboxEntry,
): StatusChipStatus {
  if (entry.kind === "mailbox")
    return gmailMailboxStatus(entry.mailbox, portalLanguage());
  if (entry.account.lifecycle.kind !== "active")
    return integrationLifecycleStatus(entry.account.lifecycle.kind);
  return isSendOnlyGmailAccount(entry.account)
    ? { kind: "neutral", label: messages.sendOnly }
    : { kind: "neutral", label: connected };
}

export function gmailMailboxEntrySummary(
  installations: readonly MailboxInstallationOption[],
  entry: GmailMailboxEntry,
): string {
  if (entry.kind === "mailbox") {
    return gmailMailboxSummary(
      entry.mailbox,
      mailboxAgentName(installations, entry.mailbox),
      portalLanguage(),
    );
  }
  const messages = MESSAGES[portalLanguage()];
  return isSendOnlyGmailAccount(entry.account)
    ? messages.sendOnlySummary
    : messages.noSettingsSummary;
}

/** The second line of a list row: who answers the mail, and what waits. */
function gmailMailboxRowDetail(
  messages: GmailMessages,
  panel: GmailIntegrationPanelProps,
  entry: GmailMailboxEntry,
): string {
  const waiting = messages.draftsWaiting(
    emailDraftsWaiting(
      panel.emailReplies,
      panel.emailOperational,
      entry.integrationAccountId,
    ),
  );
  if (entry.kind === "connection") {
    return isSendOnlyGmailAccount(entry.account)
      ? messages.sendsApproved(waiting)
      : messages.noSettingsYet;
  }
  if (entry.mailbox.binding === null) return messages.noAgent(waiting);
  const agent = mailboxAgentName(panel.installations, entry.mailbox);
  return `${agent ?? messages.agentAssigned} · ${waiting}`;
}

/**
 * The list view: one row for each connection and nothing that changes a
 * mailbox. A row opens that mailbox's own view.
 */
function GmailMailboxList(props: {
  readonly panel: GmailIntegrationPanelProps;
  readonly entries: readonly GmailMailboxEntry[];
  readonly pathname: string;
  readonly search: string;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const mailboxMessages = useMessages(MAILBOX_MESSAGES);
  const connectedLabel = useMessages(INTEGRATIONS_MESSAGES).connected;
  const language = useLanguage();
  const panel = props.panel;
  const connected = panel.accounts
    .filter(isFullMailboxGmailAccount)
    .some(integrationAccountIsConnected);
  const state = providerConnectionState(
    panel.mutations,
    panel.pendingAuthorization,
    panel.feedback,
    "gmail",
  );
  // The setup sheet opens by itself while no full mailbox is connected, a
  // Google sign-in is in progress, or the last attempt failed. The person can
  // close it; "Add mailbox" opens it again.
  const needsSetup =
    !connected || state.kind !== "idle" || panel.lastAttempt !== null;
  const [adding, setAdding] = React.useState<boolean | null>(null);
  // The sheet opens after the Email dialog around it, so that it shows above
  // that dialog. Layout effects open a child dialog before its parent.
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => setShown(true), []);
  const mailboxCount = panel.accounts
    .filter(isFullMailboxGmailAccount)
    .filter(integrationAccountIsConnected).length;
  const seenMailboxCount = React.useRef(mailboxCount);
  React.useEffect(() => {
    // A new mailbox closes a sheet that the person opened.
    if (mailboxCount > seenMailboxCount.current) setAdding(null);
    seenMailboxCount.current = mailboxCount;
  }, [mailboxCount]);
  const addMailbox = panel.canManage ? (
    <Button
      variant="primary"
      onClick={() => setAdding(true)}
    >
      {messages.addMailbox}
    </Button>
  ) : null;
  return (
    <>
      {props.entries.length === 0 || addMailbox === null ? null : (
        <div className="mailbox-list-heading">
          <h3>{mailboxMessages.mailboxes}</h3>
          {addMailbox}
        </div>
      )}
      {props.entries.length === 0 ? null : (
        <ul
          className="mailbox-list"
          id={GMAIL_VIEW_FOCUS_ID}
          aria-label={mailboxMessages.mailboxes}
          tabIndex={-1}
        >
          {props.entries.map(
            renderGmailMailboxRow.bind(
              null,
              messages,
              connectedLabel,
              panel,
              props.pathname,
              props.search,
            ),
          )}
        </ul>
      )}
      {!connected && !panel.canManage ? (
        <EmptyState
          title={messages.noneConnected}
          detail={messages.noneConnectedDetail}
        />
      ) : null}
      {props.entries.length === 0 && addMailbox !== null ? (
        <EmptyState
          title={messages.noneYet}
          detail={messages.noneYetDetail}
          action={addMailbox}
        />
      ) : null}
      {panel.canManage ? (
        <ConnectionDialog
          open={shown && (adding ?? needsSetup)}
          title={
            connected ? mailboxMessages.addAnotherMailbox : messages.addAMailbox
          }
          tile={
            <ProviderTile
              provider={PROVIDER_PRESENTATION.gmail.tile}
              label="Gmail"
            />
          }
          className="mailbox-add-sheet"
          close={() => setAdding(false)}
          language={language}
        >
          <GmailConnectionSetup
            connected={connected}
            state={state}
            lastAttempt={panel.lastAttempt}
            actions={panel.actions}
            sendOnlyConnected={panel.accounts.some(isSendOnlyGmailAccount)}
          />
        </ConnectionDialog>
      ) : null}
    </>
  );
}

function renderGmailMailboxRow(
  messages: GmailMessages,
  connected: string,
  panel: GmailIntegrationPanelProps,
  pathname: string,
  search: string,
  entry: GmailMailboxEntry,
): React.ReactNode {
  return (
    <li key={entry.integrationAccountId}>
      <a
        className="mailbox-row"
        href={gmailMailboxHref(pathname, search, entry.integrationAccountId)}
      >
        <span className="mailbox-row-identity">
          <strong>{entry.address}</strong>
          <span>{gmailMailboxRowDetail(messages, panel, entry)}</span>
        </span>
        <StatusChip
          status={gmailMailboxEntryStatus(messages, connected, entry)}
        />
      </a>
    </li>
  );
}

export function settingsEmailReviewBusy(
  mutations: MutationLedger,
  mutation: EmailReviewMutation,
): boolean {
  return mutationBlocked(mutations, emailReviewOrganisationMutation(mutation));
}

export function settingsEmailReviewFeedback(
  feedback: SettingsMutationFeedback,
  mutation: EmailReviewMutation,
): string | null {
  return mutationFeedbackMessage(
    feedback,
    emailReviewOrganisationMutation(mutation),
  );
}

function emailReviewOrganisationMutation(
  mutation: EmailReviewMutation,
): OrganisationMutation {
  switch (mutation.kind) {
    case "reply":
      return {
        kind: "email_reply",
        proposalId: mutation.proposalId,
        operation: mutation.operation,
      };
    case "operational":
      return {
        kind: "email_operational",
        proposalId: mutation.proposalId,
        operation: mutation.operation,
      };
    default:
      return assertNever(mutation, "Unexpected settings state");
  }
}

function focusEmailReviewFromLocationHash(): void {
  const encodedId = window.location.hash.slice(1);
  if (!encodedId.startsWith("email-review-")) return;
  let id: string;
  try {
    id = decodeURIComponent(encodedId);
  } catch {
    return;
  }
  const review = document.getElementById(id);
  if (!(review instanceof HTMLElement)) return;
  review.focus();
}
