import React from "react";
import { CrmTable, type CrmTableProps } from "./crm-table";
import "./sheet-grid.css";

/*
 * A spreadsheet on the shared table: dense cells that fill their column, an
 * edit field inside each cell, and the keys of a spreadsheet between cells. A
 * cell is a `.sheet-cell`; its control carries `data-sheet-row` and
 * `data-sheet-col`, and the moves stay inside the table of the cell. The
 * Costs & margins workbook and the recipe sheets of Kitchen use it.
 */

/** A `CrmTable` drawn as a spreadsheet. */
export function SheetGrid<Row>(props: CrmTableProps<Row>): React.ReactNode {
  return (
    <CrmTable
      {...props}
      className={
        props.className === undefined
          ? "sheet-grid"
          : `sheet-grid ${props.className}`
      }
    />
  );
}

/**
 * A cell that the arrow keys reach and that nobody types in: a computed
 * value, a bar or a share. `sheetKey` names the cell the same way on each
 * screen, such as the id of its record and its column, for the presence of
 * other people: the row index changes with a search, the key does not.
 */
export function readonlySheetCell(
  rowIndex: number,
  column: string,
  label: string,
  content: React.ReactNode,
  align: "start" | "end" = "start",
  sheetKey?: string,
): React.ReactNode {
  return (
    <div
      className={`sheet-cell is-readonly${align === "start" ? " is-align-start" : ""}`}
      tabIndex={0}
      data-sheet-row={rowIndex}
      data-sheet-col={column}
      data-sheet-key={sheetKey}
      aria-label={label}
      onKeyDown={(event) => handleSheetKeyDown(event, rowIndex, column)}
    >
      {content}
    </div>
  );
}

type SheetCellElement = HTMLInputElement | HTMLButtonElement | HTMLElement;

/**
 * Handles Excel-style 2D keyboard navigation across spreadsheet cells:
 * - ArrowUp / Shift+Enter: move up one row in the same column
 * - ArrowDown / Enter: move down one row in the same column
 * - ArrowLeft: move left one column in the same row (unless the caret can move left inside the cell's text)
 * - ArrowRight: move right one column in the same row (unless the caret can move right inside the cell's text)
 * - A key of an input method's conversion (Japanese) does nothing here
 * - Tab / Shift+Tab: move right/left and wrap to the next/previous row at row boundaries
 */
export function handleSheetKeyDown(
  event: React.KeyboardEvent<SheetCellElement>,
  rowIndex: number,
  colKey: string,
  onCommit?: () => void,
): void {
  const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
  if (altKey || ctrlKey || metaKey) {
    return;
  }
  // A key of an input method (Japanese kana to kanji) belongs to the
  // conversion: Enter confirms the word and the arrows choose a candidate.
  if (event.nativeEvent.isComposing || event.keyCode === 229) {
    return;
  }

  const current = event.currentTarget;
  if (
    (key === "ArrowLeft" || key === "ArrowRight") &&
    current instanceof HTMLInputElement &&
    shouldKeepCaretInInput(current, key)
  ) {
    return;
  }

  const scope: ParentNode = current.closest("table") ?? document;

  if (key === "ArrowUp" || (key === "Enter" && shiftKey)) {
    event.preventDefault();
    onCommit?.();
    focusVerticalNeighbor(scope, rowIndex, colKey, -1);
    return;
  }

  if (key === "ArrowDown" || (key === "Enter" && !shiftKey)) {
    event.preventDefault();
    onCommit?.();
    focusVerticalNeighbor(scope, rowIndex, colKey, 1);
    return;
  }

  if (key === "ArrowLeft") {
    event.preventDefault();
    onCommit?.();
    focusHorizontalNeighbor(scope, rowIndex, colKey, -1, false);
    return;
  }

  if (key === "ArrowRight") {
    event.preventDefault();
    onCommit?.();
    focusHorizontalNeighbor(scope, rowIndex, colKey, 1, false);
    return;
  }

  if (key === "Tab") {
    const moved = focusHorizontalNeighbor(
      scope,
      rowIndex,
      colKey,
      shiftKey ? -1 : 1,
      true,
      onCommit,
    );
    if (moved) {
      event.preventDefault();
    }
  }
}

/**
 * Whether Left or Right moves the caret in the text of a cell: inside the
 * text, yes; at its start or its end, or with all of it selected, the key
 * moves to the next cell.
 */
function shouldKeepCaretInInput(
  input: HTMLInputElement,
  key: "ArrowLeft" | "ArrowRight",
): boolean {
  const val = input.value;
  try {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (start === null || end === null) {
      return false;
    }
    // When the entire cell text is selected, arrow keys navigate to the adjacent cell
    if (start === 0 && end === val.length && val.length > 0) {
      return false;
    }
    if (start !== end) {
      return true;
    }
    return key === "ArrowLeft" ? start > 0 : end < val.length;
  } catch {
    return false;
  }
}

function collectSheetPosition(scope: ParentNode): Readonly<{
  columns: readonly string[];
  maxRow: number;
}> {
  const seenCols = new Set<string>();
  const columns: string[] = [];
  let maxRow = 0;
  const nodes = scope.querySelectorAll<HTMLElement>(
    "[data-sheet-row][data-sheet-col]",
  );
  for (const node of nodes) {
    const col = node.dataset.sheetCol;
    const rowAttr = node.dataset.sheetRow;
    if (col !== undefined && !seenCols.has(col)) {
      seenCols.add(col);
      columns.push(col);
    }
    if (rowAttr !== undefined) {
      const parsed = Number(rowAttr);
      if (Number.isFinite(parsed) && parsed > maxRow) {
        maxRow = parsed;
      }
    }
  }
  return { columns, maxRow };
}

function findFocusableCell(
  scope: ParentNode,
  rowIndex: number,
  colKey: string,
): HTMLElement | null {
  const target = scope.querySelector<HTMLElement>(
    `[data-sheet-row="${rowIndex}"][data-sheet-col="${colKey}"]`,
  );
  if (target === null) return null;
  if (
    (target instanceof HTMLInputElement ||
      target instanceof HTMLButtonElement) &&
    target.disabled
  ) {
    return null;
  }
  return target;
}

/**
 * The text that a person typed in a cell or a sheet bar, with no space at the
 * ends. The full-width forms of a Japanese input method become plain ones:
 * １，２００ is 1,200, ＝ is = and －５ is -5.
 */
export function typedCellText(raw: string): string {
  return raw.normalize("NFKC").trim();
}

/**
 * Selects all text in an input without throwing on input types (such as
 * `number` in some browsers) that do not support selection ranges.
 */
export function selectInputSafely(input: HTMLInputElement): void {
  try {
    input.select();
  } catch {
    // number inputs do not support select() in some browsers
  }
}

function activateSheetCell(target: HTMLElement): void {
  target.focus();
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  if (target instanceof HTMLInputElement) {
    selectInputSafely(target);
  }
}

function focusVerticalNeighbor(
  scope: ParentNode,
  rowIndex: number,
  colKey: string,
  deltaRow: -1 | 1,
): boolean {
  const { maxRow } = collectSheetPosition(scope);
  for (
    let r = rowIndex + deltaRow;
    deltaRow < 0 ? r >= 0 : r <= maxRow;
    r += deltaRow
  ) {
    const target = findFocusableCell(scope, r, colKey);
    if (target !== null) {
      activateSheetCell(target);
      return true;
    }
  }
  return false;
}

function focusHorizontalNeighbor(
  scope: ParentNode,
  rowIndex: number,
  colKey: string,
  deltaCol: -1 | 1,
  wrapRows: boolean,
  onBeforeMove?: () => void,
): boolean {
  const { columns, maxRow } = collectSheetPosition(scope);
  const startColIdx = columns.indexOf(colKey);
  if (startColIdx === -1) return false;

  // Search along the current row first
  for (
    let c = startColIdx + deltaCol;
    deltaCol < 0 ? c >= 0 : c < columns.length;
    c += deltaCol
  ) {
    const candidateCol = columns[c];
    if (candidateCol === undefined) continue;
    const target = findFocusableCell(scope, rowIndex, candidateCol);
    if (target !== null) {
      onBeforeMove?.();
      activateSheetCell(target);
      return true;
    }
  }

  if (!wrapRows) {
    return false;
  }

  // Wrap to next/previous row when Tab / Shift+Tab hits row edge
  for (
    let r = rowIndex + deltaCol;
    deltaCol < 0 ? r >= 0 : r <= maxRow;
    r += deltaCol
  ) {
    const startWrapCol = deltaCol > 0 ? 0 : columns.length - 1;
    for (
      let c = startWrapCol;
      deltaCol < 0 ? c >= 0 : c < columns.length;
      c += deltaCol
    ) {
      const candidateCol = columns[c];
      if (candidateCol === undefined) continue;
      const target = findFocusableCell(scope, r, candidateCol);
      if (target !== null) {
        onBeforeMove?.();
        activateSheetCell(target);
        return true;
      }
    }
  }

  return false;
}

/**
 * When the user clicks anywhere inside a full-cell `.sheet-cell` (e.g. on
 * the currency prefix, percent suffix, a bar, or cell whitespace), focus
 * and select the cell's inner control.
 */
export function handleSheetCellMouseDown(
  event: React.MouseEvent<HTMLElement>,
): void {
  const clicked = event.target;
  // A select's popup renders in a portal, but its React events still reach
  // the cell: a press on an option must not take the focus back.
  if (!(clicked instanceof Element) || !event.currentTarget.contains(clicked)) {
    return;
  }
  // A press on a control of the cell is the control's own: the text or the
  // caret of a select is a part of its button, and the press opens its list.
  if (clicked.closest("input, button") !== null) {
    return;
  }
  const inner = event.currentTarget.querySelector<
    HTMLInputElement | HTMLButtonElement
  >("input, button");
  if (inner !== null && !inner.disabled) {
    event.preventDefault();
    activateSheetCell(inner);
  }
}
