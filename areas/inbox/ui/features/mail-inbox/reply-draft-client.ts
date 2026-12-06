import {
  MailReplyDoc,
  type MailReplyInputRange,
  type MailReplyPresenceSelection,
  type MailReplySelection,
  type MailReplyStateVector,
  type MailReplyUpdate,
} from "@kiji-kinetics/mail-reply-crdt";
import { encodeDraftClientMessage, type DraftFailureCode, type MailReplyRoomMetadata } from "@kiji-kinetics/mail-reply-crdt/protocol";
import type {
  CollaborationAgentActivity,
  TextSelectionDirection,
} from "@kiji-kinetics/collaboration";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { TextCollaborationClient, type TextCollaborationClientMessage, type TextCollaborationView, type TextDocumentAdapter, type TextProtocolAdapter } from "@kiji-kinetics/collaboration/portal/text-client";
import type { DraftPresenceView } from "@kiji-kinetics/collaboration/portal/draft-presence";
import {
  parseReplyServerMessage,
} from "@kiji-kinetics/inbox-control-api/portal/reply-draft";

/**
 * Plan 40D: the shared draft of one Inbox reply. People and agents edit the
 * same text; a save makes it the next Gmail version.
 */
type BodyField = "body";

type ReplyTextView = TextCollaborationView<BodyField, MailReplyRoomMetadata>;

type ReplyTextClient = TextCollaborationClient<
  BodyField,
  MailReplyDoc,
  MailReplyUpdate,
  MailReplyStateVector,
  MailReplySelection,
  MailReplyPresenceSelection,
  MailReplyRoomMetadata,
  DraftFailureCode
>;

export type ReplyDraftView = Readonly<{
  body: string;
  participants: readonly DraftPresenceView[];
  agents: readonly CollaborationAgentActivity[];
  /** The room's state when this client last synced, or null before that. */
  metadata: MailReplyRoomMetadata | null;
  readOnly: boolean;
}> &
  (
    | Readonly<{ kind: "connecting" | "synced" | "syncing" | "reconnecting" }>
    | Readonly<{ kind: "failed"; message: string; closed: boolean }>
  );

const REPLY_DOCUMENT: TextDocumentAdapter<
  BodyField,
  MailReplyDoc,
  MailReplyUpdate,
  MailReplyStateVector,
  MailReplySelection,
  MailReplyPresenceSelection,
  DraftFailureCode
> = {
  fields: ["body"],
  create: createReplyDocument,
  clone: cloneReplyDocument,
  read: readReply,
  readInputs: readReplyInputs,
  edit: editReply,
  apply: applyReplyUpdate,
  stateVector: readReplyStateVector,
  syncUpdate: createReplySyncUpdate,
  captureLocalSelection: captureReplyLocalSelection,
  resolveLocalSelection: resolveReplyLocalSelection,
  capturePresenceSelection: captureReplyPresenceSelection,
  resolvePresenceSelection: resolveReplyPresenceSelection,
  destroy: destroyReplyDocument,
};

const REPLY_PROTOCOL: TextProtocolAdapter<
  MailReplyUpdate,
  MailReplyStateVector,
  MailReplyPresenceSelection,
  MailReplyRoomMetadata,
  DraftFailureCode
> = {
  parseServer: parseReplyServerMessage,
  encodeClient: encodeReplyClientMessage,
  failureMessage: replyFailureMessage,
  invalidMessageCode: "invalid_message",
};

export class ReplyDraftClient {
  readonly #client: ReplyTextClient;

  constructor(
    organisationId: string,
    proposalId: string,
    textarea: HTMLTextAreaElement,
    notify: (view: ReplyDraftView) => void,
  ) {
    const surface = textarea.closest<HTMLElement>(".mail-reply-draft");
    if (surface === null) throw new Error("Reply draft surface is missing");
    const url = new URL(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/email-replies/${encodeURIComponent(proposalId)}/draft/socket`,
      window.location.origin,
    );
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    this.#client = new TextCollaborationClient({
      url: url.href,
      surface,
      textareas: { body: textarea },
      document: REPLY_DOCUMENT,
      protocol: REPLY_PROTOCOL,
      notify: notifyReplyView.bind(null, notify),
    });
  }

  dispose(): void {
    this.#client.dispose();
  }

  hasUnsyncedEdits(): boolean {
    return this.#client.hasUnsyncedEdits();
  }
}

function createReplyDocument() {
  return MailReplyDoc.create("");
}

function cloneReplyDocument(document: MailReplyDoc) {
  const state = document.state();
  return state.ok ? MailReplyDoc.restore(state.value) : state;
}

function readReply(document: MailReplyDoc): string {
  return document.read();
}

function readReplyInputs(
  textareas: Readonly<Record<BodyField, HTMLTextAreaElement>>,
): Readonly<Record<BodyField, string>> {
  return { body: textareas.body.value };
}

function editReply(
  document: MailReplyDoc,
  _field: BodyField,
  next: string,
  range?: MailReplyInputRange,
) {
  return document.edit(next, range);
}

function applyReplyUpdate(document: MailReplyDoc, update: MailReplyUpdate) {
  return document.apply(update);
}

function readReplyStateVector(document: MailReplyDoc) {
  return document.stateVector();
}

function createReplySyncUpdate(
  document: MailReplyDoc,
  vector: MailReplyStateVector,
) {
  return document.syncUpdate(vector);
}

function captureReplyLocalSelection(
  document: MailReplyDoc,
  _field: BodyField,
  start: number,
  end: number,
  direction: TextSelectionDirection,
): MailReplySelection {
  return document.captureSelection(start, end, direction);
}

function resolveReplyLocalSelection(
  document: MailReplyDoc,
  selection: MailReplySelection,
) {
  return document.resolveSelection(selection);
}

function captureReplyPresenceSelection(
  document: MailReplyDoc,
  _field: BodyField,
  start: number,
  end: number,
  direction: TextSelectionDirection,
): MailReplyPresenceSelection {
  return document.capturePresenceSelection(start, end, direction);
}

function resolveReplyPresenceSelection(
  document: MailReplyDoc,
  selection: MailReplyPresenceSelection,
) {
  const range = document.resolvePresenceSelection(selection);
  return range === null ? null : { field: "body" as const, range };
}

function destroyReplyDocument(document: MailReplyDoc): void {
  document.destroy();
}

function encodeReplyClientMessage(
  message: TextCollaborationClientMessage<
    MailReplyUpdate,
    MailReplyStateVector,
    MailReplyPresenceSelection
  >,
): string {
  return encodeDraftClientMessage(message);
}

function notifyReplyView(
  notify: (view: ReplyDraftView) => void,
  view: ReplyTextView,
): void {
  const base = {
    body: view.values.body,
    participants: view.participants.map(replyParticipant),
    agents: view.agents,
    metadata: view.metadata,
    readOnly: view.readOnly,
  };
  notify(
    view.kind === "failed"
      ? {
          ...base,
          kind: "failed",
          message: view.message,
          closed: isClosedMessage(view.message),
        }
      : { ...base, kind: view.kind },
  );
}

function replyParticipant(
  participant: ReplyTextView["participants"][number],
): DraftPresenceView {
  return {
    sessionId: participant.sessionId,
    userId: participant.userId,
    displayName: participant.displayName,
    state: participant.state,
    selection: participant.selection?.range ?? null,
    activeAt: participant.activeAt,
    pointer: participant.pointer,
    isSelf: participant.isSelf,
  };
}

const FAILURE_TEXT = defineMessages({
  en: {
    closed:
      "This reply closed. It was sent, rejected or replaced, or the shared changes were reloaded from Gmail.",
    revoked:
      "Your access to this reply has ended. Copy any unsaved text before leaving.",
    tooLong: "The reply exceeds 20,000 characters. Shorten it before you save.",
    limit:
      "This reply draft has reached its collaboration limit. Your text remains available to copy.",
    source: "Gmail could not be read for this reply. Try again in a moment.",
    full: "This reply already has 20 connected sessions. Try again after a session closes.",
    storage:
      "The reply draft could not sync. Copy any unsaved text before you reload.",
    invalid:
      "This reply draft could not be synchronized safely. Copy any unsaved text before you open it again.",
  },
  ja: {
    closed:
      "この返信は閉じられました。送信、却下、置き換えのいずれかが行われたか、共有の変更が Gmail から読み込み直されました。",
    revoked:
      "この返信へのアクセスは終了しました。移動する前に、保存していないテキストをコピーしてください。",
    tooLong: "返信が20,000文字を超えています。保存する前に短くしてください。",
    limit:
      "この返信の下書きは、共同編集の上限に達しました。テキストはコピーできます。",
    source:
      "この返信のために Gmail を読み込めませんでした。少し待ってから、もう一度お試しください。",
    full: "この返信には、すでに20のセッションが接続しています。セッションが閉じてから、もう一度お試しください。",
    storage:
      "返信の下書きを同期できませんでした。再読み込みする前に、保存していないテキストをコピーしてください。",
    invalid:
      "この返信の下書きを安全に同期できませんでした。もう一度開く前に、保存していないテキストをコピーしてください。",
  },
});

/** The closed draft's message, in the language that it was written in. */
function isClosedMessage(message: string): boolean {
  return Object.values(FAILURE_TEXT).some((text) => text.closed === message);
}

function replyFailureMessage(code: DraftFailureCode): string {
  const text = FAILURE_TEXT[portalLanguage()];
  switch (code) {
    case "draft_closed":
      return text.closed;
    case "access_revoked":
      return text.revoked;
    case "body_too_long":
      return text.tooLong;
    case "state_too_large":
    case "update_too_large":
    case "state_vector_too_large":
      return text.limit;
    case "source_unavailable":
      return text.source;
    case "room_full":
      return text.full;
    case "storage_unavailable":
      return text.storage;
    case "invalid_state":
    case "invalid_update":
    case "invalid_state_vector":
    case "invalid_document_shape":
    case "invalid_message":
      return text.invalid;
    default:
      return assertNever(code, "Unexpected reply draft branch");
  }
}
