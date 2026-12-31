import {
  MENU_BOARD_ID_PROPS,
  MENU_BOARD_OPTIONAL_PROPS,
  MENU_BOARD_TEXT_PROPS,
  MenuBoardDoc,
  menuBoardElementPageId,
  menuBoardElementProps,
  type MenuBoardCrdtResult,
  type MenuBoardElement,
  type MenuBoardElementPlacement,
  type MenuBoardLayout,
  type MenuBoardMovingSelection,
  type MenuBoardPage,
  type MenuBoardPlacement,
  type MenuBoardPresenceSelection,
  type MenuBoardPropChanges,
  type MenuBoardTranslationWrite,
  type MenuBoardSnapshot,
  type MenuBoardStateVector,
  type MenuBoardStyleChanges,
  type MenuBoardTapTarget,
  type MenuBoardUpdate,
} from "@kiji-kinetics/menu-board-crdt";
import {
  encodeMenuBoardClientMessage,
  parseMenuBoardServerMessage,
  type MenuBoardFailureCode,
  type MenuBoardRoomMetadata,
} from "@kiji-kinetics/menu-board-crdt/protocol";
import type { CollaborationAgentActivity } from "@kiji-kinetics/collaboration";
import { assertNever } from "@kiji-kinetics/std";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import {
  DocumentClient,
  webSocketUrl,
  type DocumentParticipant,
  type DocumentState,
} from "@kiji-kinetics/collaboration/portal/document-client";

export type MenuBoardView = Readonly<{
  board: MenuBoardSnapshot;
  participants: readonly MenuBoardPresenceView[];
  agents: readonly CollaborationAgentActivity[];
  access: "read" | "edit";
  documentRevision: number | null;
  changedSinceRevision: boolean;
  notice: MenuBoardNotice | null;
}> &
  (
    | Readonly<{ kind: "connecting" | "syncing" | "synced" | "reconnecting" }>
    | Readonly<{ kind: "failed"; failure: MenuBoardFailure }>
  );

export type MenuBoardNotice = "page_in_use";

type MenuBoardFailure = Readonly<{
  reason: MenuBoardFailureReason;
  code: MenuBoardFailureCode;
}>;

export type MenuBoardFailureReason =
  "access_ended" | "not_applied" | "room_full" | "unavailable" | "not_synced";

export type MenuBoardPresenceView =
  DocumentParticipant<MenuBoardPresenceSelection>;

type MenuBoardShownCheck =
  | Readonly<{ kind: "current"; documentRevision: number }>
  | Readonly<{ kind: "changed" }>
  | Readonly<{ kind: "unavailable" }>;

type ShownCheck = Readonly<{
  board: string;
  revision: number;
  resolve: (check: MenuBoardShownCheck) => void;
}>;

type BoardOperation =
  | Readonly<{ kind: "rename"; title: string }>
  | Readonly<{
      kind: "props";
      elementId: string;
      changes: MenuBoardPropChanges;
    }>
  | Readonly<{ kind: "add"; element: MenuBoardElement }>
  | Readonly<{ kind: "remove"; elementId: string }>
  | Readonly<{
      kind: "place";
      placements: readonly MenuBoardElementPlacement[];
    }>
  | Readonly<{ kind: "style"; changes: MenuBoardStyleChanges }>
  | Readonly<{
      kind: "layout";
      layout: MenuBoardLayout;
      placements: readonly MenuBoardElementPlacement[];
    }>
  | Readonly<{ kind: "page_add"; page: MenuBoardPage; index: number | null }>
  | Readonly<{ kind: "page_rename"; pageId: string; title: string }>
  | Readonly<{ kind: "page_move"; pageId: string; index: number }>
  | Readonly<{ kind: "page_remove"; pageId: string; onlyEmpty: boolean }>
  | Readonly<{ kind: "element_page"; elementId: string; pageId: string | null }>
  | Readonly<{
      kind: "tap";
      elementId: string;
      tap: MenuBoardTapTarget | null;
    }>;

type HistoryEntry = Readonly<{
  inverse: readonly BoardOperation[];
  mergeKey: string | null;
  at: number;
}>;

const HISTORY_LIMIT = 100;
const MOVING_INTERVAL_MS = 66;
const HISTORY_MERGE_MS = 1_000;

export class MenuBoardClient {
  readonly #client: DocumentClient<
    MenuBoardDoc,
    MenuBoardUpdate,
    MenuBoardStateVector,
    MenuBoardPresenceSelection,
    MenuBoardFailureCode,
    MenuBoardRoomMetadata
  >;
  readonly #notify: (view: MenuBoardView) => void;
  #selection: MenuBoardPresenceSelection | null = null;
  #documentRevision: number | null = null;
  #changedSinceRevision = false;
  #check: ShownCheck | null = null;
  #movingTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #movingSend = this.#sendMoving.bind(this);
  #undo: HistoryEntry[] = [];
  #redo: HistoryEntry[] = [];
  #notice: MenuBoardNotice | null = null;

  constructor(
    organisationId: string,
    boardId: string,
    surface: HTMLElement,
    notify: (view: MenuBoardView) => void,
  ) {
    this.#notify = notify;
    this.#client = new DocumentClient({
      url: webSocketUrl(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/menu-boards/${encodeURIComponent(boardId)}/socket`,
      ),
      surface,
      create: () => MenuBoardDoc.createReplica(),
      parse: parseMenuBoardServerMessage,
      encode: encodeMenuBoardClientMessage,
      invalidMessage: "invalid_message",
      ignoredEditFailures: [
        "collection_limit",
        "record_conflict",
        "text_too_long",
      ],
      keepAgents: true,
      presence: () => this.#selection,
      syncResponse: (message) => {
        this.#documentRevision = message.documentRevision;
        this.#changedSinceRevision = this.#client.hasUnsyncedEdits();
        return true;
      },
      synced: this.#endCheckOnSync.bind(this),
      updated: () => {
        this.#changedSinceRevision = true;
      },
      lost: this.#endCheck.bind(this, { kind: "unavailable" }),
      emit: this.#emit.bind(this),
    });
    this.#client.connect();
  }

  dispose(): void {
    this.#stopMoving();
    this.#client.dispose();
    this.#endCheck({ kind: "unavailable" });
  }

  checkShown(): Promise<MenuBoardShownCheck> {
    if (this.#check !== null) {
      return Promise.resolve({ kind: "unavailable" });
    }
    return new Promise((resolve) => {
      this.#check = {
        board: JSON.stringify(this.#client.replica.read()),
        revision: this.#client.revision,
        resolve,
      };
      if (!this.#client.resync()) {
        this.#endCheck({ kind: "unavailable" });
      }
    });
  }

  #endCheckOnSync(message: Readonly<{ documentRevision: number }>): void {
    const check = this.#check;
    if (check === null) {
      return;
    }
    this.#endCheck(
      check.board === JSON.stringify(this.#client.replica.read()) &&
        check.revision === this.#client.revision
        ? { kind: "current", documentRevision: message.documentRevision }
        : { kind: "changed" },
    );
  }

  #endCheck(result: MenuBoardShownCheck): void {
    const check = this.#check;
    this.#check = null;
    check?.resolve(result);
  }

  hasUnsyncedEdits(): boolean {
    return this.#client.hasUnsyncedEdits();
  }

  select(selection: MenuBoardPresenceSelection | null): void {
    this.#stopMoving();
    this.#selection = selection;
    this.#client.sendPresence(selection);
  }

  showMoving(selection: MenuBoardMovingSelection): void {
    this.#selection = selection;
    if (this.#movingTimer === null) {
      this.#movingTimer = setTimeout(this.#movingSend, MOVING_INTERVAL_MS);
    }
  }

  #sendMoving(): void {
    this.#movingTimer = null;
    this.#client.sendPresence(this.#selection);
  }

  #stopMoving(): void {
    if (this.#movingTimer !== null) {
      clearTimeout(this.#movingTimer);
    }
    this.#movingTimer = null;
  }

  setPointerSurface(element: HTMLElement | null): void {
    this.#client.setPointerSurface(element);
  }

  canUndo(): boolean {
    return this.#undo.length > 0;
  }

  canRedo(): boolean {
    return this.#redo.length > 0;
  }

  rename(title: string): void {
    this.#record([{ kind: "rename", title }], "rename");
  }

  setLayout(layout: MenuBoardLayout): void {
    this.#record([{ kind: "layout", layout, placements: [] }], null);
  }

  arrangeLayout(
    layout: MenuBoardLayout,
    placements: readonly MenuBoardElementPlacement[],
    removed: readonly string[] = [],
  ): void {
    this.#record(
      [
        { kind: "layout", layout, placements },
        ...removed.map((elementId): BoardOperation => ({
          kind: "remove",
          elementId,
        })),
      ],
      null,
    );
  }

  stackElements(
    stack: MenuBoardElement,
    placements: readonly MenuBoardElementPlacement[],
  ): void {
    this.#record(
      [
        { kind: "add", element: stack },
        { kind: "place", placements },
      ],
      null,
    );
  }

  unstack(
    stackId: string,
    placements: readonly MenuBoardElementPlacement[],
  ): void {
    this.#record(
      [
        { kind: "place", placements },
        { kind: "remove", elementId: stackId },
      ],
      null,
    );
  }

  addElement(element: MenuBoardElement): void {
    this.#record([{ kind: "add", element }], null);
  }

  updateElement(elementId: string, changes: MenuBoardPropChanges): void {
    this.#record(
      [{ kind: "props", elementId, changes }],
      `props:${elementId}:${Object.keys(changes).sort().join(",")}`,
    );
  }

  translate(write: MenuBoardTranslationWrite): void {
    this.#edit(this.#client.replica.translate([write], "person"));
  }

  confirmTranslation(elementId: string, prop: string, language: MenuLanguage): void {
    this.#edit(this.#client.replica.confirmTranslation(elementId, prop, language));
  }

  moveElement(elementId: string, placement: MenuBoardPlacement): void {
    this.#record(
      [{ kind: "place", placements: [{ elementId, placement }] }],
      null,
    );
  }

  setStyle(changes: MenuBoardStyleChanges): void {
    this.#record(
      [{ kind: "style", changes }],
      `style:${Object.keys(changes).sort().join(",")}`,
    );
  }

  placeElements(placements: readonly MenuBoardElementPlacement[]): void {
    if (placements.length === 0) {
      return;
    }
    this.#record([{ kind: "place", placements }], null);
  }

  restoreElements(elements: readonly MenuBoardElement[]): void {
    const board = this.#client.replica.read();
    const current = new Set(
      [...board.elements, ...board.unplaced].map((element) => element.id),
    );
    const operations: BoardOperation[] = [];
    for (const element of elements) {
      if (!current.has(element.id)) {
        operations.push({ kind: "add", element });
        continue;
      }
      const props = menuBoardElementProps(element) as Readonly<
        Record<string, unknown>
      >;
      const changes: Record<string, string> = {};
      for (const key of [
        ...MENU_BOARD_TEXT_PROPS[element.kind],
        ...MENU_BOARD_ID_PROPS[element.kind],
        ...MENU_BOARD_OPTIONAL_PROPS[element.kind],
      ]) {
        changes[key] = typeof props[key] === "string" ? String(props[key]) : "";
      }
      operations.push({ kind: "props", elementId: element.id, changes });
      operations.push({
        kind: "place",
        placements: [{ elementId: element.id, placement: element.placement }],
      });
      operations.push(
        {
          kind: "element_page",
          elementId: element.id,
          pageId: element.pageId ?? null,
        },
        { kind: "tap", elementId: element.id, tap: element.tap ?? null },
      );
    }
    if (operations.length > 0) {
      this.#record(operations, null);
    }
  }

  removeElement(elementId: string): void {
    this.#record([{ kind: "remove", elementId }], null);
  }

  removeElements(elementIds: readonly string[]): void {
    if (elementIds.length === 0) {
      return;
    }
    this.#record(
      elementIds.map((elementId) => ({ kind: "remove", elementId })),
      null,
    );
  }

  addPage(page: MenuBoardPage): void {
    this.#record([{ kind: "page_add", page, index: null }], null);
  }

  renamePage(pageId: string, title: string): void {
    this.#record([{ kind: "page_rename", pageId, title }], `page:${pageId}`);
  }

  movePage(pageId: string, index: number): void {
    this.#record([{ kind: "page_move", pageId, index }], null);
  }

  removePage(pageId: string): void {
    const board = this.#client.replica.read();
    const all = [...board.elements, ...board.unplaced];
    const gone = all.filter(
      (element) => menuBoardElementPageId(element) === pageId,
    );
    this.#record(
      [
        ...gone.map((element): BoardOperation => ({
          kind: "remove",
          elementId: element.id,
        })),
        ...all
          .filter(
            (element) =>
              element.tap?.pageId === pageId && !gone.includes(element),
          )
          .map((element): BoardOperation => ({
            kind: "tap",
            elementId: element.id,
            tap: null,
          })),
        { kind: "page_remove", pageId, onlyEmpty: false },
      ],
      null,
    );
  }

  setElementPages(elementIds: readonly string[], pageId: string): void {
    this.#record(
      elementIds.map((elementId) => ({
        kind: "element_page",
        elementId,
        pageId,
      })),
      null,
    );
  }

  setTap(elementId: string, tap: MenuBoardTapTarget | null): void {
    this.#record([{ kind: "tap", elementId, tap }], null);
  }

  undo(): void {
    this.#travel(this.#undo, this.#redo);
  }

  redo(): void {
    this.#travel(this.#redo, this.#undo);
  }

  #record(
    operations: readonly BoardOperation[],
    mergeKey: string | null,
  ): void {
    this.#notice = null;
    const inverse = this.#applyOperations(operations);
    if (inverse === null) {
      return;
    }
    this.#redo = [];
    const now = Date.now();
    const last = this.#undo.at(-1);
    if (
      mergeKey !== null &&
      last?.mergeKey === mergeKey &&
      now - last.at < HISTORY_MERGE_MS
    ) {
      this.#undo[this.#undo.length - 1] = {
        inverse: last.inverse,
        mergeKey,
        at: now,
      };
    } else {
      this.#undo.push({ inverse, mergeKey, at: now });
      if (this.#undo.length > HISTORY_LIMIT) {
        this.#undo.shift();
      }
    }
  }

  #travel(from: HistoryEntry[], to: HistoryEntry[]): void {
    this.#notice = null;
    while (from.length > 0) {
      const entry = from.pop();
      if (entry === undefined) {
        return;
      }
      if (keepsUsedPage(this.#client.replica.read(), entry.inverse)) {
        this.#notice = "page_in_use";
        break;
      }
      const inverse = this.#applyOperations(entry.inverse);
      if (inverse === null) {
        continue;
      }
      to.push({ inverse, mergeKey: null, at: Date.now() });
      return;
    }
    this.#client.emit();
  }

  #applyOperations(
    operations: readonly BoardOperation[],
  ): BoardOperation[] | null {
    const inverse: BoardOperation[] = [];
    for (const operation of operations) {
      const undo = inverseOf(this.#client.replica.read(), operation);
      if (undo === null) {
        continue;
      }
      if (this.#edit(this.#apply(operation))) {
        inverse.unshift(undo);
      }
    }
    return inverse.length === 0 ? null : inverse;
  }

  #apply(operation: BoardOperation): MenuBoardCrdtResult<MenuBoardUpdate> {
    const doc = this.#client.replica;
    switch (operation.kind) {
      case "rename":
        return doc.rename(operation.title);
      case "props":
        return doc.updateElement(operation.elementId, operation.changes);
      case "add":
        return doc.addElement(operation.element);
      case "remove":
        return doc.removeElement(operation.elementId);
      case "place":
        return doc.placeElements(operation.placements);
      case "style":
        return doc.setStyle(operation.changes);
      case "layout":
        return operation.placements.length === 0
          ? doc.setLayout(operation.layout)
          : doc.arrangeLayout(operation.layout, operation.placements);
      case "page_add":
        return doc.addPage(operation.page, operation.index);
      case "page_rename":
        return doc.renamePage(operation.pageId, operation.title);
      case "page_move":
        return doc.movePage(operation.pageId, operation.index);
      case "page_remove":
        return doc.removePage(operation.pageId, operation.onlyEmpty);
      case "element_page":
        return doc.setElementPages([
          { elementId: operation.elementId, pageId: operation.pageId },
        ]);
      case "tap":
        return doc.setElementTap(operation.elementId, operation.tap);
      default:
        return assertNever(operation, "Unexpected board operation");
    }
  }

  #edit(result: MenuBoardCrdtResult<MenuBoardUpdate>): boolean {
    if (result.ok) {
      this.#changedSinceRevision = true;
    }
    return this.#client.edit(result);
  }

  #emit(
    state: DocumentState<
      MenuBoardDoc,
      MenuBoardPresenceSelection,
      MenuBoardFailureCode
    >,
  ): void {
    const base = {
      board: state.replica.read(),
      participants: state.participants,
      agents: state.agents,
      access: state.access,
      documentRevision: this.#documentRevision,
      changedSinceRevision: this.#changedSinceRevision,
      notice: this.#notice,
    };
    if (state.status === "failed") {
      this.#notify({
        ...base,
        kind: "failed",
        failure: { reason: failureReason(state.code), code: state.code },
      });
      return;
    }
    const checking =
      state.connection === "awaiting_sync" && this.#check !== null;
    this.#notify({
      ...base,
      kind: checking ? (state.settled ? "synced" : "syncing") : state.status,
    });
  }
}

function keepsUsedPage(
  board: MenuBoardSnapshot,
  operations: readonly BoardOperation[],
): boolean {
  const removed = new Set<string>();
  const cleared = new Set<string>();
  for (const operation of operations) {
    if (operation.kind === "remove") removed.add(operation.elementId);
    if (operation.kind === "tap" && operation.tap === null)
      cleared.add(operation.elementId);
  }
  const left = [...board.elements, ...board.unplaced].filter(
    (element) => !removed.has(element.id),
  );
  return operations.some(
    (operation) =>
      operation.kind === "page_remove" &&
      operation.onlyEmpty &&
      left.some(
        (element) =>
          menuBoardElementPageId(element) === operation.pageId ||
          (element.tap?.pageId === operation.pageId &&
            !cleared.has(element.id)),
      ),
  );
}

function inverseOf(
  board: MenuBoardSnapshot,
  operation: BoardOperation,
): BoardOperation | null {
  const all = [...board.elements, ...board.unplaced];
  const find = (elementId: string): MenuBoardElement | undefined =>
    all.find((element) => element.id === elementId);
  switch (operation.kind) {
    case "rename":
      return { kind: "rename", title: board.title };
    case "props": {
      const element = find(operation.elementId);
      if (element === undefined) {
        return null;
      }
      const values = element as unknown as Readonly<Record<string, unknown>>;
      const changes: Record<string, string> = {};
      for (const key of Object.keys(operation.changes)) {
        changes[key] = String(values[key] ?? "");
      }
      return { kind: "props", elementId: element.id, changes };
    }
    case "add":
      return find(operation.element.id) === undefined
        ? { kind: "remove", elementId: operation.element.id }
        : null;
    case "remove": {
      const element = find(operation.elementId);
      return element === undefined ? null : { kind: "add", element };
    }
    case "place": {
      const placements = operation.placements.flatMap(({ elementId }) => {
        const element = find(elementId);
        return element === undefined
          ? []
          : [{ elementId, placement: element.placement }];
      });
      return placements.length === 0 ? null : { kind: "place", placements };
    }
    case "style": {
      const current = board.style as Readonly<
        Record<string, string | number | undefined>
      >;
      const changes: Record<string, string | number | null> = {};
      for (const token of Object.keys(operation.changes)) {
        changes[token] = current[token] ?? null;
      }
      return { kind: "style", changes };
    }
    case "layout":
      return {
        kind: "layout",
        layout: board.layout,
        placements: operation.placements.flatMap(({ elementId }) => {
          const element = find(elementId);
          return element === undefined
            ? []
            : [{ elementId, placement: element.placement }];
        }),
      };
    case "page_add":
      return board.pages.some((page) => page.id === operation.page.id)
        ? null
        : { kind: "page_remove", pageId: operation.page.id, onlyEmpty: true };
    case "page_rename": {
      const page = board.pages.find(({ id }) => id === operation.pageId);
      return page === undefined
        ? null
        : { kind: "page_rename", pageId: page.id, title: page.title };
    }
    case "page_move": {
      const index = board.pages.findIndex(({ id }) => id === operation.pageId);
      return index < 0
        ? null
        : { kind: "page_move", pageId: operation.pageId, index };
    }
    case "page_remove": {
      const index = board.pages.findIndex(({ id }) => id === operation.pageId);
      const page = board.pages[index];
      return page === undefined || board.pages.length < 2
        ? null
        : { kind: "page_add", page, index };
    }
    case "element_page": {
      const element = find(operation.elementId);
      return element === undefined
        ? null
        : {
            kind: "element_page",
            elementId: element.id,
            pageId: element.pageId ?? null,
          };
    }
    case "tap": {
      const element = find(operation.elementId);
      return element === undefined
        ? null
        : { kind: "tap", elementId: element.id, tap: element.tap ?? null };
    }
    default:
      return assertNever(operation, "Unexpected board operation");
  }
}

function failureReason(code: MenuBoardFailureCode): MenuBoardFailureReason {
  switch (code) {
    case "access_revoked":
      return "access_ended";
    case "collection_limit":
    case "text_too_long":
    case "record_conflict":
      return "not_applied";
    case "room_full":
      return "room_full";
    case "storage_unavailable":
      return "unavailable";
    case "invalid_state":
    case "invalid_update":
    case "invalid_state_vector":
    case "invalid_document_shape":
    case "update_too_large":
    case "state_too_large":
    case "state_vector_too_large":
    case "invalid_message":
      return "not_synced";
    default:
      return assertNever(code, "Unexpected board client branch");
  }
}
