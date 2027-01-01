import {
  normalizePlainText,
  sharedDocFailure as failure,
  sharedDocSuccess as success,
  type SharedDocResult,
} from "@kiji-kinetics/collaboration";
import * as Y from "yjs";

import {
  MENU_BOARD_ELEMENT_LIMIT,
  isMenuBoardId,
  isMenuBoardOrder,
  isMenuBoardText,
  type MenuBoardPage,
  type MenuBoardTapTarget,
} from "./board.ts";
import {
  MENU_BOARD_BOARD_ELEMENT_LIMIT,
  MENU_BOARD_ROOT_PAGE_ID,
  MENU_BOARD_ONE_PAGE,
  MENU_BOARD_PAGE_LIMIT,
} from "./pages.ts";

type PageResult<T> = SharedDocResult<
  T,
  | "invalid_document_shape"
  | "collection_limit"
  | "text_too_long"
  | "record_conflict"
>;

export type MenuBoardElementPage = Readonly<{
  elementId: string;
  pageId: string | null;
}>;

type PageRecord = Readonly<{ id: string; title: string; order: number }>;

function pageRecords(doc: Y.Doc): PageRecord[] | null {
  const records: PageRecord[] = [];
  for (const [id, raw] of doc.getMap("pages")) {
    if (!(raw instanceof Y.Map) || raw.size !== 2 || !isMenuBoardId(id))
      return null;
    const title: unknown = raw.get("title");
    const order: unknown = raw.get("order");
    if (!isMenuBoardText(title) || !isMenuBoardOrder(order)) return null;
    records.push({ id, title, order });
  }
  return records.sort(
    (first, second) =>
      first.order - second.order || first.id.localeCompare(second.id),
  );
}

export function readBoardPages(doc: Y.Doc): readonly MenuBoardPage[] {
  const records = pageRecords(doc) ?? [];
  return records.length === 0
    ? MENU_BOARD_ONE_PAGE
    : records.map(({ id, title }) => ({ id, title }));
}

export function validateBoardPages(doc: Y.Doc): PageResult<null> {
  const records = pageRecords(doc);
  if (records === null) return failure("invalid_document_shape");
  if (records.length > MENU_BOARD_PAGE_LIMIT)
    return failure("collection_limit");
  const elements = doc.getMap("elements");
  if (elements.size > MENU_BOARD_BOARD_ELEMENT_LIMIT)
    return failure("collection_limit");
  const counts = new Map<string, number>();
  for (const element of elements.values()) {
    const pageId = storedPage(element);
    const count = (counts.get(pageId) ?? 0) + 1;
    if (count > MENU_BOARD_ELEMENT_LIMIT) return failure("collection_limit");
    counts.set(pageId, count);
  }
  return success(null);
}

function storedPage(element: unknown): string {
  const page: unknown = element instanceof Y.Map ? element.get("page") : null;
  return typeof page === "string" ? page : MENU_BOARD_ROOT_PAGE_ID;
}

export function newElementPage(
  doc: Y.Doc,
  pageId: string | undefined,
): string | undefined {
  if (doc.getMap("pages").size > 0) return pageId ?? MENU_BOARD_ROOT_PAGE_ID;
  return pageId === MENU_BOARD_ROOT_PAGE_ID ? undefined : pageId;
}

export function parseStoredTap(value: unknown): MenuBoardTapTarget | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const parts = value.split("@");
  return parts.length === 2 && parts[0] === "page" && isMenuBoardId(parts[1])
    ? { kind: "page", pageId: parts[1] }
    : null;
}

function storedTap(tap: MenuBoardTapTarget): string {
  return `${tap.kind}@${tap.pageId}`;
}

export function writeElementPaging(
  element: Y.Map<unknown>,
  paging: Readonly<{ pageId?: string; tap?: MenuBoardTapTarget }>,
): boolean {
  const tap = paging.tap === undefined ? undefined : storedTap(paging.tap);
  if (
    (paging.pageId !== undefined && !isMenuBoardId(paging.pageId)) ||
    (tap !== undefined && parseStoredTap(tap) === null)
  )
    return false;
  for (const [key, value] of [
    ["page", paging.pageId],
    ["tap", tap],
  ] as const) {
    if (value === undefined) {
      if (element.has(key)) element.delete(key);
    } else if (element.get(key) !== value) element.set(key, value);
  }
  return true;
}

function writePage(doc: Y.Doc, page: PageRecord): void {
  const pages = doc.getMap("pages");
  const current = pages.get(page.id);
  if (current instanceof Y.Map) {
    if (current.get("title") !== page.title) current.set("title", page.title);
    if (current.get("order") !== page.order) current.set("order", page.order);
    return;
  }
  const record = new Y.Map<unknown>();
  record.set("title", page.title);
  record.set("order", page.order);
  pages.set(page.id, record);
}

function recordsWithFirst(doc: Y.Doc): PageRecord[] | null {
  const records = pageRecords(doc);
  if (records === null) return null;
  if (records.length > 0) return records;
  const first = { id: MENU_BOARD_ROOT_PAGE_ID, title: "", order: 0 };
  writePage(doc, first);
  return [first];
}

function writeOrder(doc: Y.Doc, records: readonly PageRecord[]): void {
  records.forEach((record, order) => writePage(doc, { ...record, order }));
}

export function addBoardPage(
  page: MenuBoardPage,
  index: number | null,
  doc: Y.Doc,
): PageResult<null> {
  const title = normalizePlainText(page.title);
  if (!isMenuBoardId(page.id)) return failure("invalid_document_shape");
  if (!isMenuBoardText(title)) return failure("text_too_long");
  const records = recordsWithFirst(doc);
  if (records === null) return failure("invalid_document_shape");
  if (records.some((record) => record.id === page.id))
    return failure("record_conflict");
  if (records.length >= MENU_BOARD_PAGE_LIMIT)
    return failure("collection_limit");
  const at = index === null ? records.length : Math.min(index, records.length);
  records.splice(at, 0, { id: page.id, title, order: at });
  writeOrder(doc, records);
  return success(null);
}

export function renameBoardPage(
  pageId: string,
  title: string,
  doc: Y.Doc,
): PageResult<null> {
  const normalized = normalizePlainText(title);
  if (!isMenuBoardText(normalized)) return failure("text_too_long");
  const records = recordsWithFirst(doc);
  const record = records?.find((candidate) => candidate.id === pageId);
  if (record === undefined) return failure("record_conflict");
  writePage(doc, { ...record, title: normalized });
  return success(null);
}

export function moveBoardPage(
  pageId: string,
  index: number,
  doc: Y.Doc,
): PageResult<null> {
  const records = pageRecords(doc) ?? [];
  const from = records.findIndex((record) => record.id === pageId);
  const record = records[from];
  if (record === undefined) return failure("record_conflict");
  const to = Math.max(0, Math.min(index, records.length - 1));
  if (to === from) return success(null);
  records.splice(from, 1);
  records.splice(to, 0, record);
  writeOrder(doc, records);
  return success(null);
}

export function removeBoardPage(
  pageId: string,
  onlyEmpty: boolean,
  doc: Y.Doc,
): PageResult<null> {
  const records = pageRecords(doc) ?? [];
  if (!records.some((record) => record.id === pageId))
    return failure("record_conflict");
  if (records.length < 2) return failure("invalid_document_shape");
  const elements = doc.getMap("elements");
  const used = [...elements].filter(
    ([, element]) =>
      storedPage(element) === pageId ||
      (element instanceof Y.Map &&
        parseStoredTap(element.get("tap"))?.pageId === pageId),
  );
  if (onlyEmpty && used.length > 0) return failure("record_conflict");
  for (const [id, element] of used) {
    if (storedPage(element) === pageId) elements.delete(id);
    else if (element instanceof Y.Map) element.delete("tap");
  }
  doc.getMap("pages").delete(pageId);
  return success(null);
}

export function setBoardElementPages(
  changes: readonly MenuBoardElementPage[],
  doc: Y.Doc,
): PageResult<null> {
  const pages = readBoardPages(doc);
  const elements = doc.getMap("elements");
  for (const { elementId, pageId } of changes) {
    const element = elements.get(elementId);
    if (
      !(element instanceof Y.Map) ||
      (pageId !== null && !pages.some((page) => page.id === pageId))
    )
      return failure("record_conflict");
    const key = pageId === null ? undefined : newElementPage(doc, pageId);
    if (key === undefined) {
      if (element.has("page")) element.delete("page");
    } else if (element.get("page") !== key) element.set("page", key);
  }
  return success(null);
}

export function setBoardElementTap(
  elementId: string,
  tap: MenuBoardTapTarget | null,
  doc: Y.Doc,
): PageResult<null> {
  const element = doc.getMap("elements").get(elementId);
  if (!(element instanceof Y.Map)) return failure("record_conflict");
  if (tap === null) {
    if (element.has("tap")) element.delete("tap");
    return success(null);
  }
  if (!readBoardPages(doc).some((page) => page.id === tap.pageId))
    return failure("record_conflict");
  if (element.get("tap") !== storedTap(tap)) element.set("tap", storedTap(tap));
  return success(null);
}

export function replaceBoardPages(
  target: readonly MenuBoardPage[],
  doc: Y.Doc,
): void {
  const pages = doc.getMap("pages");
  const first = target[0];
  const none =
    target.length === 1 &&
    first?.id === MENU_BOARD_ROOT_PAGE_ID &&
    first.title === "";
  const wanted = none ? [] : target;
  for (const id of [...pages.keys()])
    if (!wanted.some((page) => page.id === id)) pages.delete(id);
  wanted.forEach((page, order) => writePage(doc, { ...page, order }));
}
