import React from "react";
import type { CollaborationAgentActivity } from "@kiji-kinetics/collaboration";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { BODY_LIMIT } from "@kiji-kinetics/mail-reply-crdt";
import { AgentCursors } from "@kiji-kinetics/collaboration/portal/agent-cursors";
import {
  DraftParticipants,
  DraftPresenceOverlay,
} from "@kiji-kinetics/collaboration/portal/draft-presence";
import { ReplyDraftClient, type ReplyDraftView } from "./reply-draft-client";
import { inboxText } from "./inbox-messages";

const EDITOR_TEXT = defineMessages({
  en: {
    connection: {
      connecting: "Opening the shared draft…",
      syncing: "Syncing…",
      readOnly: "Shared draft, read only",
      synced: "Shared draft",
      reconnecting: "Reconnecting…",
      failed: "Not connected",
    },
    unsaved:
      "This draft has changes that are not saved to Gmail. The recipient and the subject stay fixed.",
    syncNote:
      "Changes sync to everyone who has this reply open. Save writes them to the Gmail draft. The recipient and the subject stay fixed.",
    editing: (name: string) => `${name} is editing`,
    editReply: "Edit reply",
  },
  ja: {
    connection: {
      connecting: "共有の下書きを開いています…",
      syncing: "同期中…",
      readOnly: "共有の下書き（読み取り専用）",
      synced: "共有の下書き",
      reconnecting: "再接続中…",
      failed: "未接続",
    },
    unsaved:
      "この下書きには、Gmail に保存していない変更があります。宛先と件名は変わりません。",
    syncNote:
      "変更は、この返信を開いている全員に同期されます。保存すると Gmail の下書きに書き込みます。宛先と件名は変わりません。",
    editing: (name) => `${name} が編集中`,
    editReply: "返信を編集",
  },
});

type EditorText = (typeof EDITOR_TEXT)["en"];

type Props = Readonly<{
  organisationId: string;
  proposalId: string;
  disabled: boolean;
  /** The draft closed: the reply was sent, rejected, replaced or reloaded. */
  onClosed: () => void;
  /** The shared text changed, by this person or another. */
  onBody?: (body: string) => void;
}>;
type State = Readonly<{ view: ReplyDraftView }>;

const INITIAL_VIEW: ReplyDraftView = {
  kind: "connecting",
  body: "",
  participants: [],
  agents: [],
  metadata: null,
  readOnly: true,
};

/**
 * Plan 40D: the shared draft of one Inbox reply. Changes sync while it is
 * open, and an agent that edits the draft shows its named cursor. Saving
 * makes the text the next Gmail version; the bar holds that action.
 */
export class ReplyDraftEditor extends React.Component<Props, State> {
  state: State = { view: INITIAL_VIEW };
  private textarea = React.createRef<HTMLTextAreaElement>();
  private client: ReplyDraftClient | null = null;
  private closedReported = false;
  /** Words to select when the shared text holds them. */
  private pendingSelection: string | null = null;

  componentDidMount(): void {
    const textarea = this.textarea.current;
    if (textarea === null) return;
    this.client = new ReplyDraftClient(
      this.props.organisationId,
      this.props.proposalId,
      textarea,
      this.viewChanged,
    );
    textarea.focus();
  }

  componentWillUnmount(): void {
    this.client?.dispose();
    this.client = null;
  }

  /** True while an edit of this person has not reached the shared draft. */
  hasUnsyncedEdits(): boolean {
    return this.client?.hasUnsyncedEdits() ?? false;
  }

  focus(): void {
    this.textarea.current?.focus();
  }

  /**
   * Selects the words in the text, so that the person can change them. Words
   * that the text does not hold yet are selected when it does.
   */
  selectText(words: string): void {
    this.pendingSelection = words;
    this.applySelection();
  }

  private applySelection(): void {
    const textarea = this.textarea.current;
    const words = this.pendingSelection;
    if (textarea === null || words === null) return;
    const start = textarea.value.indexOf(words);
    if (start < 0) return;
    this.pendingSelection = null;
    textarea.focus();
    textarea.setSelectionRange(start, start + words.length);
  }

  private viewChanged = (view: ReplyDraftView): void => {
    const changed = view.body !== this.state.view.body;
    this.setState({ view });
    if (changed) {
      this.props.onBody?.(view.body);
      this.applySelection();
    }
    if (view.kind === "failed" && view.closed && !this.closedReported) {
      this.closedReported = true;
      this.props.onClosed();
    }
  };

  render(): React.ReactNode {
    const { view } = this.state;
    const id = `mail-reply-draft-${this.props.proposalId}`;
    const text = EDITOR_TEXT[portalLanguage()];
    return (
      <div className="mail-reply-draft">
        <div className="mail-reply-draft-status">
          <span data-state={view.kind}>{connectionLabel(text, view)}</span>
          <DraftParticipants participants={view.participants} />
          <span role="status">
            {view.agents.map(agentLabel.bind(null, text)).join(" · ")}
          </span>
        </div>
        <div className="mail-reply-draft-wrap">
          <textarea
            ref={this.textarea}
            id={id}
            name="body"
            aria-label={inboxText().replyMessage}
            aria-describedby={`${id}-hint ${id}-error`}
            defaultValue=""
            rows={8}
            maxLength={BODY_LIMIT}
            readOnly={view.readOnly || this.props.disabled}
            aria-invalid={view.kind === "failed"}
          />
          <DraftPresenceOverlay
            textarea={this.textarea}
            participants={view.participants}
          />
          <AgentCursors
            activities={view.agents}
            target="body"
            action={text.editReply}
            labelLeft={true}
          />
        </div>
        <p className="mail-inbox-note" id={`${id}-hint`}>
          {savedNote(text, view)}
        </p>
        <p className="mail-reply-draft-error" id={`${id}-error`} role="alert">
          {view.kind === "failed" ? view.message : ""}
        </p>
      </div>
    );
  }
}

function connectionLabel(text: EditorText, view: ReplyDraftView): string {
  const words = text.connection;
  switch (view.kind) {
    case "connecting":
      return words.connecting;
    case "syncing":
      return words.syncing;
    case "synced":
      return view.readOnly ? words.readOnly : words.synced;
    case "reconnecting":
      return words.reconnecting;
    case "failed":
      return words.failed;
    default:
      return assertNever(view);
  }
}

function savedNote(text: EditorText, view: ReplyDraftView): string {
  return view.metadata?.unsaved === true ? text.unsaved : text.syncNote;
}

function agentLabel(
  text: EditorText,
  activity: CollaborationAgentActivity,
): string {
  return text.editing(activity.agent.displayName);
}
