import { DecisionButtons } from "@kiji-kinetics/ui/index";
import { EMAIL_REPLY_DECISION_TEXT } from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/decision-labels";
import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { inboxText } from "./inbox-messages";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  takesNoReplies,
  type MailInboxThreadMessage,
  type MailInboxWork,
  type MailReplyAttachment,
  type MailReplyDocument,
  type MailWorkAssignment,
  type MailWorkCaseState,
  type MailWorkReply,
  type MailWorkReplyState,
} from "@kiji-kinetics/control-api";
import { formatAbsoluteTime } from "@kiji-kinetics/ui/formatting";
import {
  emailReplyIsOpenable,
  emailReplyLifecycleLabel,
} from "@kiji-kinetics/area-inbox-contract/ui/pages/agent-mailbox";
import type { EmailReplyPreviewResult } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import {
  createEmailReviewActions,
  EmailReplyDraftStaleError,
  readEmailReplyPreview,
} from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/api";
import { ReplyDraftEditor } from "./reply-draft-editor";
import {
  MailDraftBody,
  MailDraftSources,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-inbox/draft-sources";
import {
  ClaimSummary,
  ClaimTrace,
  draftClaims,
  focusNumber,
  relocateSources,
  type ClaimFocus,
  type DraftClaim,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-inbox/claim-trace";
import { readMailInbox, sendMailPersonReply } from "./api";
import { MailRelationshipCorrection } from "./relationship";
import { MailSenderSupplier } from "./sender-supplier";
import { Reply } from "lucide-react";
import { MailReplyComposer } from "./reply-composer";
import {
  conversationSender,
  MailThreadMessages,
  senderParts,
  type MailThreadDraft,
} from "./thread";

const CONVERSATION_TEXT = defineMessages({
  en: {
    unexpectedWork: "Conversation work returned an unexpected response.",
    otherConversation:
      "This reply belongs to a different conversation. Refresh conversation work.",
    stillSyncing: "Your last change is still syncing. Save again in a moment.",
    notConfirmed:
      "Gmail did not confirm this send. Kiji Pantry does not retry it. Check the exact message in Gmail first.",
    notSentYet: "Gmail does not show this reply as sent yet.",
    checkSendState: "Check send state in Gmail",
    fetchingDraft: "Fetching the current draft from Gmail…",
    to: (address: string) => `To ${address}`,
    selectIt: "Select it",
    changeIt: "Change it",
    youEdited: "You edited this draft.",
    personNotConfirmed:
      "Gmail did not confirm this send. Kiji Pantry does not retry it. Check the thread in Gmail.",
    replyFailed: "The reply did not go. Try again.",
    replyTo: (name: string) => `Reply to ${name}`,
    continueReply: "Continue your reply",
    noSubject: "(no subject)",
    loadGmailVersion: "Load the Gmail version",
    sources: "Sources",
    subject: "Subject",
    expires: "Expires",
    changeCancels:
      "A changed recipient, subject or thread in Gmail cancels this draft.",
    activity: "Activity and receipts",
    assignments: "Assignments",
    noAssignments: "No assignments recorded.",
    recentAssignments: "Showing the 20 most recent assignments.",
    replies: "Replies",
    noReplies: "No reply proposals recorded.",
    recentReplies: "Showing the 20 most recent proposals.",
    details: "Conversation details",
    loadingWork: "Loading conversation work…",
    senderTakesNoReplies: "This sender does not take replies.",
    lifecycle: (label: string) => `${label}.`,
    gone: {
      missing: "The Gmail draft is gone, so there is nothing to approve.",
      unsupported:
        "The Gmail draft gained an attachment or rich content, which cancelled this draft reply.",
      changed:
        "A recipient, subject or thread changed in Gmail, which cancelled this draft reply.",
      expired: "This draft reply expired before approval.",
    },
    pending: {
      approve: "Sending the reply…",
      save: "Saving the draft…",
      reject: "Rejecting the draft…",
      resolve: "Checking Gmail…",
    },
    version: (version: number) => ` · Version ${version}`,
    gmailReceipt: (id: string) => `Gmail receipt ${id}`,
    gmailConfirmed: "Gmail confirmed the send ·",
    started: "Started",
    finished: "Finished",
    assignment: {
      assigned: "Assigned",
      running: "Running",
      completed: "Completed",
      cancelled: "Cancelled",
      failed: "Failed",
      budget_exhausted: "Budget exhausted",
    } satisfies Record<MailWorkAssignment["kind"], string>,
    caseState: {
      open: "Case open",
      waiting: "Waiting for approval",
    } satisfies Record<MailWorkCaseState["kind"], string>,
    workFailed: "Conversation work could not be loaded. Refresh to try again.",
    reviewFailed: "The email review action could not be completed. Try again.",
  },
  ja: {
    unexpectedWork: "会話の作業の読み込みで、予期しない応答がありました。",
    otherConversation:
      "この返信は別の会話のものです。会話の作業を更新してください。",
    stillSyncing:
      "最後の変更をまだ同期しています。少し待ってから、もう一度保存してください。",
    notConfirmed:
      "Gmail はこの送信を確認できませんでした。Kiji Pantry は再送しません。まず Gmail で該当のメッセージを確認してください。",
    notSentYet: "Gmail では、この返信はまだ送信済みになっていません。",
    checkSendState: "Gmail で送信状態を確認",
    fetchingDraft: "Gmail から最新の下書きを取得中…",
    to: (address) => `宛先: ${address}`,
    selectIt: "選択する",
    changeIt: "変更する",
    youEdited: "この下書きは編集済みです。",
    personNotConfirmed:
      "Gmail はこの送信を確認できませんでした。Kiji Pantry は再送しません。Gmail でスレッドを確認してください。",
    replyFailed: "返信を送信できませんでした。もう一度お試しください。",
    replyTo: (name) => `${name} に返信`,
    continueReply: "返信の続きを書く",
    noSubject: "（件名なし）",
    loadGmailVersion: "Gmail の版を読み込む",
    sources: "参照元",
    subject: "件名",
    expires: "期限",
    changeCancels:
      "Gmail で宛先、件名、スレッドを変えると、この下書きは取り消されます。",
    activity: "アクティビティと受領記録",
    assignments: "割り当て",
    noAssignments: "割り当ての記録はありません。",
    recentAssignments: "最新の割り当て20件を表示しています。",
    replies: "返信",
    noReplies: "返信の提案の記録はありません。",
    recentReplies: "最新の提案20件を表示しています。",
    details: "会話の詳細",
    loadingWork: "会話の作業を読み込み中…",
    senderTakesNoReplies: "この送信者には返信できません。",
    lifecycle: (label) => `${label}。`,
    gone: {
      missing: "Gmail の下書きがないため、承認するものはありません。",
      unsupported:
        "Gmail の下書きに添付ファイルか装飾された内容が加わったため、この返信の下書きは取り消されました。",
      changed:
        "Gmail で宛先、件名、スレッドのいずれかが変わったため、この返信の下書きは取り消されました。",
      expired: "この返信の下書きは、承認の前に期限が切れました。",
    },
    pending: {
      approve: "返信を送信中…",
      save: "下書きを保存中…",
      reject: "下書きを却下中…",
      resolve: "Gmail を確認中…",
    },
    version: (version) => ` · バージョン ${version}`,
    gmailReceipt: (id) => `Gmail の受領番号 ${id}`,
    gmailConfirmed: "Gmail が送信を確認しました ·",
    started: "開始",
    finished: "終了",
    assignment: {
      assigned: "割り当て済み",
      running: "実行中",
      completed: "完了",
      cancelled: "キャンセル済み",
      failed: "失敗",
      budget_exhausted: "予算切れ",
    },
    caseState: {
      open: "ケース対応中",
      waiting: "承認待ち",
    },
    workFailed:
      "会話の作業を読み込めませんでした。更新して再試行してください。",
    reviewFailed:
      "メールの確認の操作を完了できませんでした。もう一度お試しください。",
  },
});

type ConversationText = (typeof CONVERSATION_TEXT)["en"];

function conversationText(): ConversationText {
  return CONVERSATION_TEXT[portalLanguage()];
}

type Load<T> =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; value: T }>;
type LinkedWork = Variant<MailInboxWork, "linked">;
type CurrentDraft = Variant<EmailReplyPreviewResult, "current">;
/** The reply draft that waits in this thread, as Gmail holds it now. */
type Draft =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "loading"; proposalId: string }>
  | Readonly<{ kind: "failed"; proposalId: string; message: string }>
  | Readonly<{
      kind: "ready";
      proposalId: string;
      result: EmailReplyPreviewResult;
    }>
  | Readonly<{ kind: "editing"; proposalId: string; result: CurrentDraft }>;
type Change = "approve" | "edit" | "reject" | "resolve" | "correct";
type Mutation =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "running"; change: Change }>
  /** `stale`: Gmail holds a newer version than the shared draft started from. */
  | Readonly<{ kind: "failed"; message: string; stale: boolean }>;
/** A decision that ended the draft that waited. */
export type MailDraftDecision = Readonly<{
  proposalId: string;
  outcome: "sent" | "approved" | "rejected";
}>;
type Props = Readonly<{
  organisationId: string;
  accountId: string;
  threadId: string;
  messages: readonly MailInboxThreadMessage[];
  /** The addresses that the mailbox sends from. */
  mailboxAddresses: readonly string[];
  /** The Inbox already knows that a draft waits in this thread. */
  draftExpected: boolean;
  /**
   * The conversation opened by itself, after the person decided the draft
   * before it. Its decision buttons stand where that person pressed, so they
   * wait a moment: a second press must not send a reply that nobody read.
   */
  openedByDecision: boolean;
  canManage: boolean;
  supplierHref: (supplierId: string) => string;
  orderHref: (orderId: string) => string;
  /** The Brain page with one Memory open. */
  memoryHref: (memoryId: string) => string;
  /** The Suppliers page. */
  suppliersPath: string;
  /** Resolves when the Inbox shows the thread as Gmail holds it now. */
  onReviewChanged: () => Promise<void>;
  /**
   * The person approved or rejected the draft, and its new state is read. A
   * send that Gmail did not confirm is not a decision: its card stays.
   */
  onDecided: (decision: MailDraftDecision) => void;
  /** A person wrote a reply, and Gmail holds it. */
  onPersonReplied?: (threadId: string) => void;
  /** More content for the details, after the conversation's own. */
  children?: React.ReactNode;
}>;
type State = Readonly<{
  /** What the person writes when no draft waits. */
  personReply: string;
  personSend: "idle" | "sending" | "unconfirmed" | "failed";
  /** The reply takes the whole pane while the person writes it. */
  personReplyOpen: boolean;
  personReplyExpanded: boolean;
  work: Load<MailInboxWork>;
  draft: Draft;
  /** The decision buttons wait (`openedByDecision`). */
  decisionHeld: boolean;
  mutation: Mutation;
  correcting: boolean;
  /** The last change that the person made. Its result shows one time. */
  settled: Readonly<{ proposalId: string; change: Change }> | null;
  /** The source whose words are marked in the draft. */
  activeSource: number | null;
  /** Whether the Sources fold is open. Source numbers show then. */
  /** Whether the claims of the draft show beside their records. */
  traceOpen: boolean;
  /** The claim or the record that the person points at in the trace. */
  claimFocus: ClaimFocus | null;
  /** The shared draft's text while the person edits it. */
  editorBody: string | null;
}>;

/** How long the decision buttons wait in a conversation that opened itself. */
const DECISION_HOLD_MS = 1_000;

/** The space between the bar and the newest message, in pixels. */
const NEWEST_MESSAGE_ROOM = 16;

/**
 * One open conversation: its messages, the suggested reply that waits with
 * its actions, what the agent checked, and one closed Sources disclosure with
 * the cited records and the other work on the thread.
 */
export class MailConversation extends React.Component<Props, State> {
  state: State = {
    personReply: "",
    personSend: "idle",
    // The reply stands open under the mail until the person closes it.
    personReplyOpen: true,
    personReplyExpanded: false,
    work: { kind: "loading" },
    draft: { kind: "none" },
    decisionHeld: this.props.openedByDecision,
    mutation: { kind: "idle" },
    correcting: false,
    settled: null,
    activeSource: null,
    traceOpen: false,
    claimFocus: null,
    editorBody: null,
  };
  private actions = createEmailReviewActions(
    this.props.organisationId,
    portalLanguage,
  );
  private request: AbortController | null = null;
  private root = React.createRef<HTMLDivElement>();
  private scroller = React.createRef<HTMLDivElement>();
  private replyEditor = React.createRef<ReplyDraftEditor>();
  private editButton = React.createRef<HTMLButtonElement>();
  private correctionButton = React.createRef<HTMLButtonElement>();
  private disposed = false;
  /** True from a reply send's first step until it ends; state lags a render. */
  private personSending = false;
  /**
   * The idempotency key of the reply that the person tries to send, kept in
   * memory until a send is answered. A changed reply takes a new key.
   */
  private personSendAttempt: Readonly<{
    key: string;
    text: string;
    document: string;
    attachments: readonly MailReplyAttachment[];
  }> | null = null;

  componentDidMount(): void {
    this.disposed = false;
    this.showNewestMessage();
    void this.loadWork();
  }
  componentDidUpdate(_props: Props, previous: State): void {
    // The reply box takes room when the draft arrives.
    if (previous.draft.kind !== this.state.draft.kind) this.showNewestMessage();
  }
  componentWillUnmount(): void {
    this.disposed = true;
    this.request?.abort();
    this.composerObserver?.disconnect();
    window.clearTimeout(this.decisionTimer);
  }

  private decisionTimer: number | undefined;

  /** Gives the decision buttons a moment after the draft came on screen. */
  private releaseDecision(): void {
    window.clearTimeout(this.decisionTimer);
    this.decisionTimer = window.setTimeout(
      () => this.setState({ decisionHeld: false }),
      DECISION_HOLD_MS,
    );
  }

  private composerObserver: ResizeObserver | null = null;

  /**
   * The person's reply floats over the foot of the messages, so the mail
   * scrolls under it. The messages keep `--mail-reply-room` free at their
   * foot, so the last line can scroll clear of the reply.
   */
  private observeComposer = (composer: HTMLDivElement | null): void => {
    this.composerObserver?.disconnect();
    this.composerObserver = null;
    // The parent is the root; its ref is not set yet on the first mount.
    const root = composer?.parentElement ?? this.root.current;
    if (composer === null || typeof ResizeObserver === "undefined") {
      root?.style.removeProperty("--mail-reply-room");
      return;
    }
    const publish = (): void => {
      root?.style.setProperty(
        "--mail-reply-room",
        `${composer.getBoundingClientRect().height}px`,
      );
    };
    this.composerObserver = new ResizeObserver(publish);
    this.composerObserver.observe(composer);
    publish();
  };

  /** Opens at the foot, or at the newest message if it is too tall to fit. */
  private showNewestMessage(): void {
    const scroller = this.scroller.current;
    if (scroller === null) return;
    const messages = scroller.querySelectorAll<HTMLElement>(
      ".mail-inbox-message, .mail-inbox-own",
    );
    const newest = messages.item(messages.length - 1);
    const foot = scroller.scrollHeight - scroller.clientHeight;
    scroller.scrollTop =
      newest === null
        ? foot
        : Math.min(Math.max(newest.offsetTop - NEWEST_MESSAGE_ROOM, 0), foot);
  }

  /**
   * Reads the work, then the draft that waits. A newer read replaces it. The
   * work read is returned, or null when the read failed or was replaced.
   */
  private loadWork = async (): Promise<MailInboxWork | null> => {
    if (this.disposed) return null;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.setState({
      work: { kind: "loading" },
      draft: { kind: "none" },
      correcting: false,
    });
    let work: MailInboxWork;
    try {
      const result = await readMailInbox(
        this.props.organisationId,
        {
          kind: "work",
          integrationAccountId: this.props.accountId,
          threadId: this.props.threadId,
        },
        request.signal,
      );
      if (request.signal.aborted) return null;
      if (result.kind !== "work" || result.threadId !== this.props.threadId)
        throw new Error(conversationText().unexpectedWork);
      work = result.work;
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ work: { kind: "failed", message: workError(error) } });
      return null;
    }
    const waiting = waitingReply(work);
    if (waiting === null) {
      this.setState({ work: { kind: "ready", value: work } });
      return work;
    }
    const proposalId = waiting.proposalId;
    this.setState({
      work: { kind: "ready", value: work },
      draft: { kind: "loading", proposalId },
    });
    let draft: Draft;
    try {
      const result = await readEmailReplyPreview(
        this.props.organisationId,
        proposalId,
        request.signal,
        portalLanguage(),
      );
      if (
        result.kind === "current" &&
        result.proposal.gmailThreadId !== this.props.threadId
      )
        throw new Error(conversationText().otherConversation);
      draft = { kind: "ready", proposalId, result };
    } catch (error) {
      draft = { kind: "failed", proposalId, message: reviewProblem(error) };
    }
    if (request.signal.aborted) return null;
    this.setState({ draft });
    if (this.state.decisionHeld) this.releaseDecision();
    // A draft that Gmail no longer holds leaves the Inbox's list as well.
    if (draft.kind === "ready" && draft.result.kind !== "current")
      void this.props.onReviewChanged();
    return work;
  };

  /** Reads the thread's work again. The conversation's menu offers it. */
  refresh(): void {
    void this.refreshWork();
  }

  private refreshWork = async (): Promise<void> => {
    this.setState({ mutation: { kind: "idle" }, settled: null });
    await this.loadWork();
  };

  private retry = async (): Promise<void> => {
    await this.loadWork();
    if (!this.disposed) this.setState({ settled: null }, this.focusOutcome);
  };

  /**
   * A decision or a saved draft changes the thread in Gmail and what waits in
   * the Inbox. The thread is read again first, so that the new draft does not
   * show beside its old text. Focus goes to the result when the page shows it.
   */
  private reviewChanged = async (
    settled: State["settled"],
  ): Promise<MailInboxWork | null> => {
    this.request?.abort();
    this.setState({
      work: { kind: "loading" },
      draft: { kind: "none" },
      correcting: false,
      settled: null,
    });
    await this.props.onReviewChanged();
    const work = await this.loadWork();
    if (!this.disposed) this.setState({ settled }, this.focusOutcome);
    return work;
  };

  /** A failed change also reads the draft again: its state can be new. */
  private change = async (
    change: Change,
    proposalId: string,
    run: () => Promise<void>,
  ): Promise<void> => {
    if (this.state.mutation.kind === "running") return;
    this.setState({ mutation: { kind: "running", change }, settled: null });
    let mutation: Mutation = { kind: "idle" };
    try {
      await run();
    } catch (error) {
      mutation = {
        kind: "failed",
        message: reviewProblem(error),
        stale: error instanceof EmailReplyDraftStaleError,
      };
    }
    if (this.disposed) return;
    this.setState({ mutation });
    const work = await this.reviewChanged(
      mutation.kind === "idle" ? { proposalId, change } : null,
    );
    if (mutation.kind === "idle" && work !== null && !this.disposed)
      this.reportDecision(work, proposalId, change);
  };

  private reportDecision(
    work: MailInboxWork,
    proposalId: string,
    change: Change,
  ): void {
    if (change !== "approve" && change !== "reject") return;
    if (work.kind !== "linked") return;
    for (const reply of work.replies) {
      if (reply.proposalId !== proposalId) continue;
      const outcome = reply.state.kind;
      if (
        outcome === "sent" ||
        outcome === "approved" ||
        outcome === "rejected"
      )
        this.props.onDecided({ proposalId, outcome });
      return;
    }
  }

  private approve = async (): Promise<void> => {
    const draft = this.state.draft;
    if (draft.kind !== "ready" || draft.result.kind !== "current") return;
    const { proposal, challenge } = draft.result;
    await this.change(
      "approve",
      draft.proposalId,
      this.actions.approveEmailReply.bind(null, proposal.proposalId, {
        version: proposal.version,
        snapshotDigest: proposal.snapshotDigest,
        challenge,
      }),
    );
  };

  private reject = async (): Promise<void> => {
    const draft = this.state.draft;
    if (draft.kind !== "ready" || draft.result.kind !== "current") return;
    await this.change(
      "reject",
      draft.proposalId,
      this.actions.rejectEmailReply.bind(null, draft.proposalId),
    );
  };

  /** Plan 40D: saves the shared draft as the next Gmail version. */
  private saveSharedDraft = async (): Promise<void> => {
    const draft = this.state.draft;
    if (draft.kind !== "editing") return;
    if (this.replyEditor.current?.hasUnsyncedEdits() === true) {
      this.setState({
        mutation: {
          kind: "failed",
          message: conversationText().stillSyncing,
          stale: false,
        },
      });
      return;
    }
    await this.change(
      "edit",
      draft.proposalId,
      this.actions.saveEmailReplyDraft.bind(null, draft.proposalId),
    );
  };

  /** Drops the shared draft's unsaved text and loads the Gmail version. */
  private reloadSharedDraft = async (): Promise<void> => {
    const draft = this.state.draft;
    if (draft.kind !== "editing" && draft.kind !== "ready") return;
    await this.change(
      "edit",
      draft.proposalId,
      this.actions.reloadEmailReplyDraft.bind(null, draft.proposalId),
    );
  };

  private sharedDraftClosed = (): void => {
    void this.refreshWork();
  };

  private resolve = async (reply: MailWorkReply): Promise<void> => {
    await this.change(
      "resolve",
      reply.proposalId,
      this.actions.resolveEmailReply.bind(
        null,
        reply.proposalId,
        reply.version,
      ),
    );
  };

  private startEdit = (): void => {
    this.openEditor(this.focusEditor);
  };
  private openEditor(opened: () => void): void {
    const draft = this.state.draft;
    if (draft.kind !== "ready" || draft.result.kind !== "current") return;
    this.setState(
      {
        draft: {
          kind: "editing",
          proposalId: draft.proposalId,
          result: draft.result,
        },
        editorBody: null,
        claimFocus: null,
      },
      opened,
    );
  }

  /** Selects the words of a claim with no source in the shared draft. */
  private editClaim = (claim: DraftClaim): void => {
    const select = (): void => {
      this.replyEditor.current?.selectText(claim.text);
    };
    if (this.state.draft.kind === "editing") select();
    else this.openEditor(select);
  };
  private editorBodyChanged = (editorBody: string): void => {
    this.setState({ editorBody });
  };
  private traceToggled = (): void => {
    this.setState((state) => ({
      traceOpen: !state.traceOpen,
      claimFocus: null,
    }));
  };
  private claimFocused = (claimFocus: ClaimFocus | null): void => {
    this.setState({ claimFocus });
  };
  private cancelEdit = (): void => {
    const draft = this.state.draft;
    if (draft.kind !== "editing") return;
    this.setState(
      {
        draft: {
          kind: "ready",
          proposalId: draft.proposalId,
          result: draft.result,
        },
      },
      this.focusEditButton,
    );
  };
  private startCorrection = (): void => {
    this.setState({ correcting: true });
  };
  private closeCorrection = (): void => {
    this.setState({ correcting: false }, this.focusCorrectionButton);
  };
  private correctionChanged = async (proposalId: string): Promise<void> => {
    this.setState({ mutation: { kind: "idle" } });
    await this.reviewChanged({ proposalId, change: "correct" });
  };

  private focusEditor = (): void => {
    this.replyEditor.current?.focus();
  };
  private focusEditButton = (): void => {
    this.editButton.current?.focus();
  };
  private focusCorrectionButton = (): void => {
    this.correctionButton.current?.focus();
  };
  // The control that the person used can be gone. Focus goes to the result,
  // else to the title.
  private focusOutcome = (): void => {
    const outcome = this.root.current?.querySelector<HTMLElement>(
      "[data-mail-outcome]",
    );
    outcome?.focus();
    if (outcome == null || document.activeElement !== outcome)
      document.getElementById("mail-case-title")?.focus();
  };

  private threadDraft(): MailThreadDraft {
    const { work, draft } = this.state;
    switch (draft.kind) {
      case "none":
        return work.kind === "loading" && this.props.draftExpected
          ? { kind: "unread" }
          : { kind: "none" };
      case "loading":
      case "failed":
        return { kind: "unread" };
      case "ready":
        return draft.result.kind === "current"
          ? { kind: "read", body: draft.result.proposal.body }
          : { kind: "none" };
      case "editing":
        return { kind: "read", body: draft.result.proposal.body };
      default:
        return assertNever(draft);
    }
  }

  private renderSettled(work: LinkedWork | null): React.ReactNode {
    const settled = this.state.settled;
    if (settled === null || work === null) return null;
    for (const reply of work.replies) {
      if (reply.proposalId !== settled.proposalId) continue;
      const notice = settledNotice(reply.state);
      return notice === null ? null : (
        <p className="mail-conversation-notice" data-mail-outcome tabIndex={-1}>
          {notice}
        </p>
      );
    }
    return null;
  }

  private renderUnconfirmed = (reply: MailWorkReply): React.ReactNode => {
    if (reply.state.kind !== "send_indeterminate") return null;
    const settled = this.state.settled;
    const text = conversationText();
    return (
      <section
        key={reply.proposalId}
        className="mail-draft"
        data-draft="unconfirmed"
        aria-labelledby={`mail-unconfirmed-${reply.proposalId}`}
      >
        <h3
          id={`mail-unconfirmed-${reply.proposalId}`}
          className="mail-draft-chip"
          data-mail-outcome
          tabIndex={-1}
        >
          {inboxText().sendNotConfirmed}
        </h3>
        <p>{text.notConfirmed}</p>
        {settled?.proposalId === reply.proposalId &&
        settled.change === "resolve" ? (
          <p className="mail-inbox-note">{text.notSentYet}</p>
        ) : null}
        {this.props.canManage ? (
          <button
            type="button"
            onClick={this.resolve.bind(this, reply)}
            disabled={this.state.mutation.kind === "running"}
          >
            {text.checkSendState}
          </button>
        ) : null}
      </section>
    );
  };

  private renderDraft(): React.ReactNode {
    const { work, draft, mutation } = this.state;
    const text = conversationText();
    const words = inboxText();
    if (
      draft.kind === "loading" ||
      (draft.kind === "none" &&
        work.kind === "loading" &&
        this.props.draftExpected)
    )
      return <p role="status">{text.fetchingDraft}</p>;
    if (draft.kind === "none") return null;
    if (draft.kind === "failed")
      return (
        <div className="mail-conversation-problem">
          <p role="alert">{draft.message}</p>
          <button type="button" onClick={this.retry}>
            {words.tryAgain}
          </button>
        </div>
      );
    const result = draft.result;
    if (result.kind !== "current")
      return (
        <p className="mail-conversation-notice" data-mail-outcome tabIndex={-1}>
          {goneDraftNotice(result)}
        </p>
      );
    const proposal = result.proposal;
    // While the person edits, the claims follow the shared text.
    const body =
      draft.kind === "editing" && this.state.editorBody !== null
        ? this.state.editorBody
        : proposal.body;
    const sources = relocateSources(proposal.body, result.sources, body);
    const claims = draftClaims(body, sources);
    const focus = this.state.claimFocus;
    const traceId = `mail-claim-trace-${draft.proposalId}`;
    return (
      <section className="mail-draft" aria-labelledby="mail-draft-title">
        <h3
          id="mail-draft-title"
          className="mail-draft-title"
          data-mail-outcome
          tabIndex={-1}
        >
          {words.suggestedReply}
        </h3>
        <p className="mail-draft-to">{text.to(proposal.to)}</p>
        {draft.kind === "editing" ? (
          <ReplyDraftEditor
            ref={this.replyEditor}
            organisationId={this.props.organisationId}
            proposalId={draft.proposalId}
            disabled={mutation.kind === "running"}
            onClosed={this.sharedDraftClosed}
            onBody={this.editorBodyChanged}
          />
        ) : (
          <MailDraftBody
            body={proposal.body}
            sources={result.sources}
            active={this.state.activeSource ?? focusNumber(focus, claims)}
            showNumbers
            unsourced={claims.filter((claim) => claim.numbers.length === 0)}
            activeUnsourced={focus?.kind === "claim" ? focus.key : null}
          />
        )}
        <ClaimSummary
          language={portalLanguage()}
          claims={claims}
          open={this.state.traceOpen}
          controls={traceId}
          onToggle={this.traceToggled}
        />
        {this.state.traceOpen && claims.length > 0 ? (
          <ClaimTrace
            language={portalLanguage()}
            id={traceId}
            claims={claims}
            sources={sources}
            links={{
              orderHref: this.props.orderHref,
              supplierHref: this.props.supplierHref,
              memoryHref: this.props.memoryHref,
            }}
            focus={focus}
            onFocus={this.claimFocused}
            unsourcedAction={
              !this.props.canManage
                ? null
                : {
                    label:
                      draft.kind === "editing" ? text.selectIt : text.changeIt,
                    run: this.editClaim,
                  }
            }
          />
        ) : null}
        {proposal.bodyEdited || proposal.version > 1 ? (
          <p className="mail-inbox-note">{text.youEdited}</p>
        ) : (
          <p className="mail-inbox-note">{words.waitsForApproval}</p>
        )}
      </section>
    );
  }

  /**
   * The address that a person's reply goes to, when a person can write one:
   * no draft waits or comes, and the person can manage the mailbox.
   */
  private personReplyAddress(): string | null {
    const { work, draft } = this.state;
    if (
      !this.props.canManage ||
      this.props.draftExpected ||
      work.kind !== "ready" ||
      draft.kind !== "none"
    )
      return null;
    return conversationSender(this.props.messages, this.props.mailboxAddresses);
  }

  /**
   * With no draft, a person can write the reply (Plan 83). It starts open as
   * an email composer with a formatting toolbar, and it can take the whole
   * pane. Closed, it is one Reply bar and keeps what the person wrote.
   */
  private renderPersonReply(): React.ReactNode {
    const { personReply, personSend, personReplyOpen, personReplyExpanded } =
      this.state;
    const address = this.personReplyAddress();
    if (address === null || takesNoReplies(address)) return null;
    const recipient = this.replyRecipient(address);
    const text = conversationText();
    const problem =
      personSend === "unconfirmed" ? (
        <p role="alert" className="mail-reply-problem">
          {text.personNotConfirmed}
        </p>
      ) : personSend === "failed" ? (
        <p role="alert" className="mail-reply-problem">
          {text.replyFailed}
        </p>
      ) : null;
    return (
      <>
        {personReplyOpen ? null : (
          <section
            className="mail-reply-closed"
            aria-label={inboxText().yourReply}
          >
            {problem}
            <button
              type="button"
              className="mail-reply-open"
              onClick={this.openPersonReply}
            >
              <Reply size={16} aria-hidden="true" />
              <span className="mail-reply-open-label">
                {personReply.trim() === ""
                  ? text.replyTo(recipient.name)
                  : text.continueReply}
              </span>
              {personReply.trim() === "" ? null : (
                <span className="mail-reply-open-preview">{personReply}</span>
              )}
            </button>
          </section>
        )}
        <MailReplyComposer
          recipient={{ name: recipient.name, address }}
          subject={this.replySubject()}
          hidden={!personReplyOpen}
          sending={personSend === "sending"}
          expanded={personReplyExpanded}
          problem={personReplyOpen ? problem : null}
          onText={this.personReplyChanged}
          onToggleExpanded={this.togglePersonReplyExpanded}
          onClose={this.closePersonReply}
          onDiscard={this.discardPersonReply}
          onSend={this.sendPersonReply}
        />
      </>
    );
  }

  /** The person that the reply goes to, by name when the thread has one. */
  private replyRecipient(address: string): Readonly<{ name: string }> {
    for (let index = this.props.messages.length - 1; index >= 0; index -= 1) {
      const from = this.props.messages[index]?.from;
      if (from === undefined || !from.includes(address)) continue;
      return { name: senderParts(from).name };
    }
    return { name: address };
  }

  /** Gmail keeps the reply in the thread, under the thread's subject. */
  private replySubject(): string {
    const subject = this.props.messages[0]?.subject.trim() ?? "";
    if (subject === "") return conversationText().noSubject;
    return /^re:/iu.test(subject) ? subject : `Re: ${subject}`;
  }

  private openPersonReply = (): void => {
    this.setState({ personReplyOpen: true });
  };

  private closePersonReply = (): void => {
    this.setState({ personReplyOpen: false, personReplyExpanded: false });
  };

  private togglePersonReplyExpanded = (): void => {
    this.setState((state) => ({
      personReplyExpanded: !state.personReplyExpanded,
    }));
  };

  private discardPersonReply = (): void => {
    this.personSendAttempt = null;
    this.setState({
      personReply: "",
      personSend: "idle",
      personReplyOpen: false,
      personReplyExpanded: false,
    });
  };

  private personReplyChanged = (text: string): void => {
    this.setState({ personReply: text, personSend: "idle" });
  };

  private sendPersonReply = async (
    document: MailReplyDocument,
    text: string,
    attachments: readonly MailReplyAttachment[],
  ): Promise<boolean> => {
    if (text.trim() === "" || this.personSending) return false;
    this.personSending = true;
    this.setState({ personSend: "sending" });
    const key = this.personSendKey(document, text, attachments);
    try {
      const result = await sendMailPersonReply(
        this.props.organisationId,
        this.props.accountId,
        this.props.threadId,
        key,
        text,
        document,
        attachments,
      );
      if (this.personSendAttempt?.key === key) this.personSendAttempt = null;
      if (this.disposed) return true;
      this.setState({
        personSend: result === "send_indeterminate" ? "unconfirmed" : "idle",
        personReply: "",
        personReplyOpen: false,
        personReplyExpanded: false,
      });
      if (result === "send_indeterminate") return true;
      await this.props.onReviewChanged();
      this.props.onPersonReplied?.(this.props.threadId);
      return true;
    } catch {
      if (!this.disposed) this.setState({ personSend: "failed" });
      return false;
    } finally {
      this.personSending = false;
    }
  };

  /** The same reply keeps its key; a changed text or file takes a new one. */
  private personSendKey(
    document: MailReplyDocument,
    text: string,
    attachments: readonly MailReplyAttachment[],
  ): string {
    const shape = JSON.stringify(document);
    const last = this.personSendAttempt;
    if (
      last !== null &&
      last.text === text &&
      last.document === shape &&
      last.attachments.length === attachments.length &&
      last.attachments.every(
        (file, index) =>
          file.name === attachments[index]?.name &&
          file.type === attachments[index]?.type &&
          file.data === attachments[index]?.data,
      )
    )
      return last.key;
    const key = `portal-${crypto.randomUUID()}`;
    this.personSendAttempt = { key, text, document: shape, attachments };
    return key;
  }

  /**
   * The bar ends the conversation, so that it stays in view while the person
   * reads a message or works in the details.
   */
  private renderBar(): React.ReactNode {
    const { draft, mutation } = this.state;
    const editing = draft.kind === "editing";
    const actions =
      this.props.canManage &&
      (editing || (draft.kind === "ready" && draft.result.kind === "current"));
    if (!actions && mutation.kind === "idle") return null;
    const busy = mutation.kind === "running";
    const words = inboxText();
    const decision = EMAIL_REPLY_DECISION_TEXT[portalLanguage()].decision;
    return (
      <div className="mail-draft-bar">
        {mutation.kind === "failed" ? (
          <p role="alert">{mutation.message}</p>
        ) : null}
        {mutation.kind === "failed" &&
        mutation.stale &&
        this.props.canManage ? (
          <button type="button" onClick={this.reloadSharedDraft}>
            {conversationText().loadGmailVersion}
          </button>
        ) : null}
        {mutation.kind === "running" ? (
          <p role="status">{pendingMessage(mutation.change)}</p>
        ) : null}
        {actions ? (
          <div
            className="mail-draft-actions"
            role="group"
            aria-label={words.draftReplyActions}
          >
            {editing ? (
              <>
                <button
                  type="button"
                  className="connection-primary-action"
                  onClick={this.saveSharedDraft}
                  disabled={busy}
                >
                  {words.saveDraft}
                </button>
                <button type="button" onClick={this.cancelEdit} disabled={busy}>
                  {words.close}
                </button>
              </>
            ) : (
              <DecisionButtons
                disabled={busy || this.state.decisionHeld}
                allow={{
                  label: decision.sendLabel,
                  className: "connection-primary-action",
                  onSelect: this.approve,
                }}
                between={
                  <button
                    type="button"
                    ref={this.editButton}
                    onClick={this.startEdit}
                    disabled={busy}
                  >
                    {words.edit}
                  </button>
                }
                refuse={{
                  label: decision.discardLabel,
                  onSelect: this.reject,
                }}
              />
            )}
          </div>
        ) : null}
      </div>
    );
  }

  /**
   * The records that the agent checked for the draft: what the draft cites,
   * then the accepted Memory it was shown.
   */
  private renderSources(): React.ReactNode {
    const draft = this.state.draft;
    if (
      (draft.kind !== "ready" && draft.kind !== "editing") ||
      draft.result.kind !== "current"
    )
      return null;
    return (
      <section className="mail-details-section">
        <h4>{conversationText().sources}</h4>
        <MailDraftSources
          language={portalLanguage()}
          sources={draft.result.sources}
          active={this.state.activeSource}
          links={{
            orderHref: this.props.orderHref,
            supplierHref: this.props.supplierHref,
            memoryHref: this.props.memoryHref,
          }}
          onActive={this.activateSource}
        />
      </section>
    );
  }

  private activateSource = (activeSource: number | null): void => {
    this.setState({ activeSource });
  };

  private renderDraftFacts(): React.ReactNode {
    const draft = this.state.draft;
    if (
      (draft.kind !== "ready" && draft.kind !== "editing") ||
      draft.result.kind !== "current"
    )
      return null;
    const proposal = draft.result.proposal;
    const text = conversationText();
    return (
      // The facts of the suggested reply below: it has one name.
      <section className="mail-details-section">
        <dl className="mail-details-facts">
          <div>
            <dt>{text.subject}</dt>
            <dd>{proposal.subject}</dd>
          </div>
          <div>
            <dt>{text.expires}</dt>
            <dd>{formatAbsoluteTime(proposal.expiresAt)}</dd>
          </div>
        </dl>
        <p className="mail-inbox-note">{text.changeCancels}</p>
        <a
          href={`https://mail.google.com/mail/#all/${encodeURIComponent(proposal.gmailThreadId)}`}
          target="_blank"
          rel="noreferrer"
        >
          {inboxText().openInGmail}
        </a>
      </section>
    );
  }

  /** The supplier that the conversation's sender is linked to. */
  private renderSender(): React.ReactNode {
    const address = conversationSender(
      this.props.messages,
      this.props.mailboxAddresses,
    );
    return address === null ? null : (
      <MailSenderSupplier
        key={address}
        organisationId={this.props.organisationId}
        accountId={this.props.accountId}
        address={address}
        canManage={this.props.canManage}
        supplierHref={this.props.supplierHref}
        suppliersPath={this.props.suppliersPath}
      />
    );
  }

  /** The correction sits below the thread. The draft and its bar stay. */
  private renderCorrection(work: LinkedWork | null): React.ReactNode {
    const waiting = work === null ? null : waitingReply(work);
    if (waiting === null || !this.props.canManage) return null;
    return (
      <section className="mail-details-section">
        {this.state.correcting ? (
          <MailRelationshipCorrection
            organisationId={this.props.organisationId}
            proposalId={waiting.proposalId}
            onChanged={this.correctionChanged.bind(this, waiting.proposalId)}
            onClose={this.closeCorrection}
            supplierHref={this.props.supplierHref}
          />
        ) : (
          <button
            type="button"
            ref={this.correctionButton}
            onClick={this.startCorrection}
          >
            {inboxText().correctPurchasingLink}
          </button>
        )}
      </section>
    );
  }

  private renderActivity(work: LinkedWork): React.ReactNode {
    const text = conversationText();
    return (
      <section className="mail-details-section">
        <h4>{text.activity}</h4>
        <h5>{text.assignments}</h5>
        {work.assignments.length === 0 ? (
          <p className="mail-inbox-note">{text.noAssignments}</p>
        ) : (
          <ul className="mail-work-list">
            {work.assignments.map(renderAssignment.bind(null, text))}
          </ul>
        )}
        {work.moreAssignments ? (
          <p className="mail-inbox-note">{text.recentAssignments}</p>
        ) : null}
        <h5>{text.replies}</h5>
        {work.replies.length === 0 ? (
          <p className="mail-inbox-note">{text.noReplies}</p>
        ) : (
          <ul className="mail-work-list">
            {work.replies.map(renderReply.bind(null, text))}
          </ul>
        )}
        {work.moreReplies ? (
          <p className="mail-inbox-note">{text.recentReplies}</p>
        ) : null}
      </section>
    );
  }

  render(): React.ReactNode {
    const work = this.state.work;
    const linked =
      work.kind === "ready" && work.value.kind === "linked" ? work.value : null;
    const sources = this.renderSources();
    const correction = this.renderCorrection(linked);
    const activity = linked === null ? null : this.renderActivity(linked);
    const draft = this.renderDraft();
    const reply = draft ?? this.renderPersonReply();
    const bar = this.renderBar();
    const text = conversationText();
    return (
      <div
        className="mail-conversation"
        ref={this.root}
        data-replying={
          this.state.personReplyOpen && this.personReplyAddress() !== null
            ? this.state.personReplyExpanded
              ? "expanded"
              : ""
            : undefined
        }
      >
        <div className="mail-conversation-scroll" ref={this.scroller}>
          <MailThreadMessages
            messages={this.props.messages}
            addresses={this.props.mailboxAddresses}
            draft={this.threadDraft()}
          />
          {work.kind === "failed" ? (
            <div className="mail-conversation-problem">
              <p role="alert">{work.message}</p>
              <button type="button" onClick={this.retry}>
                {inboxText().tryAgain}
              </button>
            </div>
          ) : null}
          {this.renderSettled(linked)}
          {linked?.replies.map(this.renderUnconfirmed)}
          {sources}
          <section className="mail-case-details" aria-label={text.details}>
            {this.renderDraftFacts()}
            {this.renderSender()}
            {/* A suggested reply with its actions says that it waits. */}
            {linked === null ||
            (draft !== null && waitsForApproval(linked.state)) ? null : (
              <div className="mail-details-section mail-details-case">
                <p className="mail-details-state">{caseLabel(linked.state)}</p>
              </div>
            )}
          </section>
          {work.kind === "loading" ? (
            <p className="mail-inbox-status" role="status">
              {text.loadingWork}
            </p>
          ) : null}
          {correction}
          {activity}
          {this.props.children}
        </div>
        {reply === null && bar === null ? null : (
          <div
            className="mail-composer"
            ref={this.observeComposer}
            data-kind={draft === null ? "person" : "draft"}
          >
            {reply}
            {bar}
          </div>
        )}
        {reply === null && takesNoReplies(this.personReplyAddress() ?? "") ? (
          <p className="mail-inbox-note mail-no-reply">
            {text.senderTakesNoReplies}
          </p>
        ) : null}
      </div>
    );
  }
}

/** The source whose words the draft marks for a focus in the trace. */
/** The newest draft that waits. Its card shows with the conversation. */
function waitingReply(work: MailInboxWork): MailWorkReply | null {
  if (work.kind !== "linked") return null;
  for (const reply of work.replies)
    if (emailReplyIsOpenable(reply.state.kind)) return reply;
  return null;
}

function settledNotice(state: MailWorkReplyState): string | null {
  const words = inboxText();
  switch (state.kind) {
    case "awaiting_approval":
    case "send_indeterminate":
      return null;
    case "sent":
      return words.replySent;
    case "rejected":
      return words.draftRejected;
    case "approved":
      return words.replyApproved;
    case "draft_creation_indeterminate":
    case "proposal_missing":
    case "expired":
    case "superseded":
    case "revoked":
    case "operator_attested_present":
    case "operator_attested_absent":
    case "invalidated":
      return conversationText().lifecycle(
        emailReplyLifecycleLabel(state.kind, portalLanguage()),
      );
    default:
      return assertNever(state);
  }
}

function goneDraftNotice(
  result: Exclude<EmailReplyPreviewResult, CurrentDraft>,
): string {
  const text = conversationText().gone;
  switch (result.kind) {
    case "proposal_missing":
      return text.missing;
    case "invalidated":
      return result.reason === "unsupported_content"
        ? text.unsupported
        : text.changed;
    case "expired":
      return text.expired;
    default:
      return assertNever(result);
  }
}

function pendingMessage(change: Change): string {
  const text = conversationText().pending;
  switch (change) {
    case "approve":
      return text.approve;
    case "edit":
    case "correct":
      return text.save;
    case "reject":
      return text.reject;
    case "resolve":
      return text.resolve;
    default:
      return assertNever(change);
  }
}

function renderReply(
  text: ConversationText,
  reply: MailWorkReply,
): React.ReactNode {
  return (
    <li key={reply.proposalId} className="mail-work-reply">
      <p>
        <strong>
          {emailReplyLifecycleLabel(reply.state.kind, portalLanguage())}
        </strong>
        {text.version(reply.version)}
      </p>
      {reply.state.kind === "sent" ? (
        <p title={text.gmailReceipt(reply.state.providerMessageId)}>
          {text.gmailConfirmed}{" "}
          <time dateTime={new Date(reply.state.sentAt).toISOString()}>
            {formatAbsoluteTime(reply.state.sentAt)}
          </time>
        </p>
      ) : null}
    </li>
  );
}

function renderAssignment(
  text: ConversationText,
  assignment: MailWorkAssignment,
): React.ReactNode {
  return (
    <li key={assignment.assignmentId}>
      <strong>{text.assignment[assignment.kind]}</strong>
      {assignment.kind !== "assigned" ? (
        <p className="mail-inbox-note">
          {assignment.kind === "running" ? text.started : text.finished}{" "}
          <time
            dateTime={new Date(
              assignment.kind === "running"
                ? assignment.startedAt
                : assignment.settledAt,
            ).toISOString()}
          >
            {formatAbsoluteTime(
              assignment.kind === "running"
                ? assignment.startedAt
                : assignment.settledAt,
            )}
          </time>
        </p>
      ) : null}
    </li>
  );
}

function waitsForApproval(state: MailWorkCaseState): boolean {
  return state.kind === "waiting";
}

function caseLabel(state: MailWorkCaseState): string {
  return conversationText().caseState[state.kind];
}

function workError(error: unknown): string {
  return error instanceof Error ? error.message : conversationText().workFailed;
}

function reviewProblem(error: unknown): string {
  return error instanceof Error
    ? error.message
    : conversationText().reviewFailed;
}
