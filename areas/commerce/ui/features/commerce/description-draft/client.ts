import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { DESCRIPTION_DRAFT_MESSAGES } from "./description-draft-messages";
import {
  ProductDescriptionDoc,
  type ProductDescriptionInputRange,
  type ProductDescriptionPresenceSelection,
  type ProductDescriptionSelection,
  type ProductDescriptionStateVector,
  type ProductDescriptionUpdate,
} from "@kiji-kinetics/product-description-crdt";
import {
  encodeDraftClientMessage,
  type DraftFailureCode,
  type ProductDescriptionRoomMetadata,
} from "@kiji-kinetics/product-description-crdt/protocol";
import type {
  CollaborationAgentActivity,
  TextSelectionDirection,
} from "@kiji-kinetics/collaboration";
import {
  TextCollaborationClient,
  type TextCollaborationClientMessage,
  type TextCollaborationView,
  type TextDocumentAdapter,
  type TextProtocolAdapter,
} from "@kiji-kinetics/collaboration/portal/text-client";
import { webSocketUrl } from "@kiji-kinetics/collaboration/portal/document-client";
import type { DraftPresenceView } from "@kiji-kinetics/collaboration/portal/draft-presence";
import { assertNever } from "@kiji-kinetics/std";
import { parseDescriptionServerMessage } from "@kiji-kinetics/commerce-control-api/portal/description-collaboration";

type DescriptionField = "description";

type DescriptionTextView = TextCollaborationView<
  DescriptionField,
  ProductDescriptionRoomMetadata
>;

type DescriptionTextClient = TextCollaborationClient<
  DescriptionField,
  ProductDescriptionDoc,
  ProductDescriptionUpdate,
  ProductDescriptionStateVector,
  ProductDescriptionSelection,
  ProductDescriptionPresenceSelection,
  ProductDescriptionRoomMetadata,
  DraftFailureCode
>;

type Metadata = ProductDescriptionRoomMetadata &
  Readonly<{ access: "read" | "edit" }>;

type DraftInitialization =
  | Readonly<{ kind: "uninitialized" }>
  | Readonly<{ kind: "initialized"; metadata: Metadata }>;

export type DescriptionDraftView = Readonly<{
  description: string;
  participants: readonly DraftPresenceView[];
  agents: readonly CollaborationAgentActivity[];
  initialization: DraftInitialization;
  readOnly: boolean;
}> &
  (
    | Readonly<{ kind: "connecting" | "synced" | "syncing" | "reconnecting" }>
    | Readonly<{ kind: "failed"; message: string }>
  );

const DESCRIPTION_DOCUMENT: TextDocumentAdapter<
  DescriptionField,
  ProductDescriptionDoc,
  ProductDescriptionUpdate,
  ProductDescriptionStateVector,
  ProductDescriptionSelection,
  ProductDescriptionPresenceSelection,
  DraftFailureCode
> = {
  fields: ["description"],
  create: createDescriptionDocument,
  clone: cloneDescriptionDocument,
  read: readDescription,
  readInputs: readDescriptionInputs,
  edit: editDescription,
  apply: applyDescriptionUpdate,
  stateVector: readDescriptionStateVector,
  syncUpdate: createDescriptionSyncUpdate,
  captureLocalSelection: captureDescriptionLocalSelection,
  resolveLocalSelection: resolveDescriptionLocalSelection,
  capturePresenceSelection: captureDescriptionPresenceSelection,
  resolvePresenceSelection: resolveDescriptionPresenceSelection,
  destroy: destroyDescriptionDocument,
};

const DESCRIPTION_PROTOCOL: TextProtocolAdapter<
  ProductDescriptionUpdate,
  ProductDescriptionStateVector,
  ProductDescriptionPresenceSelection,
  ProductDescriptionRoomMetadata,
  DraftFailureCode
> = {
  parseServer: parseDescriptionServerMessage,
  encodeClient: encodeDescriptionClientMessage,
  failureMessage: draftFailureMessage,
  invalidMessageCode: "invalid_message",
};

export class DescriptionDraftClient {
  readonly #client: DescriptionTextClient;

  constructor(
    organisationId: string,
    productId: string,
    textarea: HTMLTextAreaElement,
    notify: (view: DescriptionDraftView) => void,
  ) {
    const surface = textarea.closest<HTMLElement>(
      ".description-draft-workspace",
    );
    if (surface === null) {
      throw new Error("Draft workspace is missing");
    }
    this.#client = new TextCollaborationClient({
      url: webSocketUrl(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/products/${encodeURIComponent(productId)}/description-draft/socket`,
      ),
      surface,
      textareas: { description: textarea },
      document: DESCRIPTION_DOCUMENT,
      protocol: DESCRIPTION_PROTOCOL,
      notify: notifyDescriptionView.bind(null, notify),
    });
  }

  dispose(): void {
    this.#client.dispose();
  }

  hasUnsyncedEdits(): boolean {
    return this.#client.hasUnsyncedEdits();
  }
}

function createDescriptionDocument() {
  return ProductDescriptionDoc.create("");
}

function cloneDescriptionDocument(document: ProductDescriptionDoc) {
  const state = document.state();
  return state.ok ? ProductDescriptionDoc.restore(state.value) : state;
}

function readDescription(document: ProductDescriptionDoc): string {
  return document.read();
}

function readDescriptionInputs(
  textareas: Readonly<Record<DescriptionField, HTMLTextAreaElement>>,
): Readonly<Record<DescriptionField, string>> {
  return { description: textareas.description.value };
}

function editDescription(
  document: ProductDescriptionDoc,
  _field: DescriptionField,
  next: string,
  range?: ProductDescriptionInputRange,
) {
  return document.edit(next, range);
}

function applyDescriptionUpdate(
  document: ProductDescriptionDoc,
  update: ProductDescriptionUpdate,
) {
  return document.apply(update);
}

function readDescriptionStateVector(document: ProductDescriptionDoc) {
  return document.stateVector();
}

function createDescriptionSyncUpdate(
  document: ProductDescriptionDoc,
  vector: ProductDescriptionStateVector,
) {
  return document.syncUpdate(vector);
}

function captureDescriptionLocalSelection(
  document: ProductDescriptionDoc,
  _field: DescriptionField,
  start: number,
  end: number,
  direction: TextSelectionDirection,
): ProductDescriptionSelection {
  return document.captureSelection(start, end, direction);
}

function resolveDescriptionLocalSelection(
  document: ProductDescriptionDoc,
  selection: ProductDescriptionSelection,
) {
  return document.resolveSelection(selection);
}

function captureDescriptionPresenceSelection(
  document: ProductDescriptionDoc,
  _field: DescriptionField,
  start: number,
  end: number,
  direction: TextSelectionDirection,
): ProductDescriptionPresenceSelection {
  return document.capturePresenceSelection(start, end, direction);
}

function resolveDescriptionPresenceSelection(
  document: ProductDescriptionDoc,
  selection: ProductDescriptionPresenceSelection,
) {
  const range = document.resolvePresenceSelection(selection);
  return range === null ? null : { field: "description" as const, range };
}

function destroyDescriptionDocument(document: ProductDescriptionDoc): void {
  document.destroy();
}

function encodeDescriptionClientMessage(
  message: TextCollaborationClientMessage<
    ProductDescriptionUpdate,
    ProductDescriptionStateVector,
    ProductDescriptionPresenceSelection
  >,
): string {
  return encodeDraftClientMessage(message);
}

function notifyDescriptionView(
  notify: (view: DescriptionDraftView) => void,
  view: DescriptionTextView,
): void {
  const initialization: DraftInitialization =
    view.metadata === null
      ? { kind: "uninitialized" }
      : {
          kind: "initialized",
          metadata: {
            ...view.metadata,
            access: view.readOnly ? "read" : "edit",
          },
        };
  const participants = view.participants.map(descriptionParticipant);
  const base = {
    description: view.values.description,
    participants,
    agents: view.agents,
    initialization,
    readOnly: view.readOnly,
  };
  notify(
    view.kind === "failed"
      ? { ...base, kind: "failed", message: view.message }
      : { ...base, kind: view.kind },
  );
}

function descriptionParticipant(
  participant: DescriptionTextView["participants"][number],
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

function draftFailureMessage(code: DraftFailureCode): string {
  const text = DESCRIPTION_DRAFT_MESSAGES[portalLanguage()].failures;
  switch (code) {
    case "access_revoked":
      return text.accessEnded;
    case "description_too_long":
      return text.tooLong;
    case "state_too_large":
    case "update_too_large":
    case "state_vector_too_large":
      return text.limit;
    case "source_unavailable":
      return text.sourceUnverified;
    case "room_full":
      return text.roomFull;
    case "storage_unavailable":
      return text.storage;
    case "invalid_state":
    case "invalid_update":
    case "invalid_state_vector":
    case "invalid_document_shape":
    case "invalid_message":
      return text.invalid;
    default:
      return assertNever(code, "Unexpected description collaboration branch");
  }
}
