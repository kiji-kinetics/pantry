import {
  MenuDraftDoc,
  type MenuDraftSnapshot,
  type MenuDraftStateVector,
  type MenuDraftUpdate,
  type MenuItem,
  type MenuItemPlacement,
  type MenuOptionChange,
  type MenuOptionGroupChange,
  type MenuOptionGroupInput,
  type MenuOptionInput,
  type MenuOptionStockChange,
  type MenuPresenceSelection,
  type MenuSection,
  type MenuTextTarget,
  type MenuTranslationWrite,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  encodeMenuDraftClientMessage,
  parseMenuDraftServerMessage,
  type MenuDraftFailureCode,
  type MenuRoomMetadata,
} from "@kiji-kinetics/menu-draft-crdt/protocol";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type MenuLanguage } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  DocumentClient,
  webSocketUrl,
  type DocumentParticipant,
  type DocumentState,
} from "@kiji-kinetics/collaboration/portal/document-client";
import { CAFE_MESSAGES } from "../cafe-messages";

/** Why the shared menu draft stopped (Plan 101); the board says the rest. */
const MESSAGES = defineMessages({
  en: {
    notApplied:
      "That menu change could not be applied. Refresh the current menu and try again.",
    unavailable: "The menu room is temporarily unavailable.",
  },
  ja: {
    notApplied:
      "そのメニューの変更を適用できませんでした。現在のメニューを再読み込みして、もう一度お試しください。",
    unavailable: "メニューのルームは一時的に利用できません。",
  },
});

export type MenuDraftView = Readonly<{
  draft: MenuDraftSnapshot;
  participants: readonly MenuDraftPresenceView[];
  access: "read" | "edit";
  documentRevision: number | null;
}> &
  (
    | Readonly<{ kind: "connecting" | "syncing" | "synced" | "reconnecting" }>
    | Readonly<{ kind: "failed"; message: string }>
  );

type MenuDraftPresenceView = DocumentParticipant<MenuPresenceSelection>;

export class MenuDraftClient {
  readonly #client: DocumentClient<
    MenuDraftDoc,
    MenuDraftUpdate,
    MenuDraftStateVector,
    MenuPresenceSelection,
    MenuDraftFailureCode,
    MenuRoomMetadata
  >;
  readonly #notify: (view: MenuDraftView) => void;
  #selection: MenuPresenceSelection | null = null;
  #documentRevision: number | null = null;

  constructor(
    organisationId: string,
    surface: HTMLElement,
    notify: (view: MenuDraftView) => void,
  ) {
    this.#notify = notify;
    this.#client = new DocumentClient({
      url: webSocketUrl(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/collaboration/menu-draft/socket`,
      ),
      surface,
      create: () => MenuDraftDoc.createReplica(),
      parse: parseMenuDraftServerMessage,
      encode: encodeMenuDraftClientMessage,
      invalidMessage: "invalid_message",
      ignoredEditFailures: [
        "collection_limit",
        "record_conflict",
        "text_too_long",
      ],
      presence: () => this.#selection,
      syncResponse: (message) => {
        this.#documentRevision = message.documentRevision;
        return true;
      },
      emit: this.#emit.bind(this),
    });
    this.#client.connect();
  }

  dispose(): void {
    this.#client.dispose();
  }

  hasUnsyncedEdits(): boolean {
    return this.#client.hasUnsyncedEdits();
  }

  select(selection: MenuPresenceSelection | null): void {
    this.#selection = selection;
    this.#client.sendPresence(selection);
  }

  rename(title: string): void {
    this.#client.edit(this.#client.replica.rename(title));
  }

  addSection(section: MenuSection): void {
    this.#client.edit(this.#client.replica.addSection(section));
  }

  addItem(item: MenuItem): void {
    this.#client.edit(this.#client.replica.addItem(item));
  }

  renameItem(itemId: string, displayName: string): void {
    this.#client.edit(this.#client.replica.renameItem(itemId, displayName));
  }

  describeItem(itemId: string, description: string): void {
    this.#client.edit(this.#client.replica.describeItem(itemId, description));
  }

  moveItem(itemId: string, placement: MenuItemPlacement): void {
    this.#client.edit(this.#client.replica.moveItem(itemId, placement));
  }

  deleteItem(itemId: string): void {
    this.#client.edit(this.#client.replica.deleteItem(itemId));
  }

  /** Plan 108: the option groups of the menu and the groups of each item. */
  addOptionGroup(group: MenuOptionGroupInput): void {
    this.#client.edit(this.#client.replica.addOptionGroup(group));
  }

  editOptionGroup(groupId: string, change: MenuOptionGroupChange): void {
    this.#client.edit(this.#client.replica.editOptionGroup(groupId, change));
  }

  deleteOptionGroup(groupId: string): void {
    this.#client.edit(this.#client.replica.deleteOptionGroup(groupId));
  }

  addOption(groupId: string, option: MenuOptionInput): void {
    this.#client.edit(this.#client.replica.addOption(groupId, option));
  }

  editOption(groupId: string, optionId: string, change: MenuOptionChange): void {
    this.#client.edit(this.#client.replica.editOption(groupId, optionId, change));
  }

  deleteOption(groupId: string, optionId: string): void {
    this.#client.edit(this.#client.replica.deleteOption(groupId, optionId));
  }

  setItemOptionGroups(itemId: string, groupIds: readonly string[]): void {
    this.#client.edit(this.#client.replica.setItemOptionGroups(itemId, groupIds));
  }

  /** Plan 108 phase 3: the whole stock effect of an option; [] means none. */
  setOptionStock(groupId: string, optionId: string, stock: readonly MenuOptionStockChange[]): void {
    this.#client.edit(this.#client.replica.setOptionStock(groupId, optionId, stock));
  }

  /** Plan 103: the source language and the translation languages. */
  setLanguages(sourceLanguage: MenuLanguage, languages: readonly MenuLanguage[]): void {
    this.#client.edit(this.#client.replica.setLanguages(sourceLanguage, languages));
  }

  /** A person's translation; an empty text deletes it. */
  translate(write: MenuTranslationWrite): void {
    this.#client.edit(this.#client.replica.translate([write], "person"));
  }

  /** A person checked a translation, such as one that Sous Chef wrote. */
  confirmTranslation(target: MenuTextTarget, language: MenuLanguage): void {
    this.#client.edit(this.#client.replica.confirmTranslation(target, language));
  }

  #emit(
    state: DocumentState<
      MenuDraftDoc,
      MenuPresenceSelection,
      MenuDraftFailureCode
    >,
  ): void {
    const base = {
      draft: state.replica.read(),
      participants: state.participants,
      access: state.access,
      documentRevision: this.#documentRevision,
    };
    if (state.status === "failed") {
      // The code names the refused rule for a support report.
      this.#notify({
        ...base,
        kind: "failed",
        message: `${failureMessage(state.code)} ${CAFE_MESSAGES[portalLanguage()].failureCode(state.code)}`,
      });
      return;
    }
    this.#notify({ ...base, kind: state.status });
  }
}

function failureMessage(code: MenuDraftFailureCode): string {
  const language = portalLanguage();
  const messages = MESSAGES[language];
  const shared = CAFE_MESSAGES[language].sharedMenu;
  switch (code) {
    case "access_revoked":
      return shared.accessEnded;
    case "collection_limit":
    case "text_too_long":
    case "record_conflict":
      return messages.notApplied;
    case "room_full":
      return shared.roomFull;
    case "storage_unavailable":
      return messages.unavailable;
    case "invalid_state":
    case "invalid_update":
    case "invalid_state_vector":
    case "invalid_document_shape":
    case "update_too_large":
    case "state_too_large":
    case "state_vector_too_large":
    case "invalid_message":
      return shared.notSynced;
    default:
      return assertNever(code, "Unexpected menu client branch");
  }
}
