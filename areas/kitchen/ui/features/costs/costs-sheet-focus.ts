import type React from "react";
import { isFormulaExpression } from "@kiji-kinetics/kitchen-control-api";

/*
 * The focus of a sheet cell and the keys that move it. A cell carries
 * `data-sheet-row` and `data-sheet-col`; the moves stay inside the table
 * of the cell. The Costs & margins grids and the recipe sheet of the Recipes
 * page use it, so it knows nothing of the workbook draft.
 */

type SheetCellElement = HTMLInputElement | HTMLButtonElement | HTMLElement;

/**
 * Handles Excel-style 2D keyboard navigation across spreadsheet cells:
 * - ArrowUp / Shift+Enter: move up one row in the same column
 * - ArrowDown / Enter: move down one row in the same column
 * - ArrowLeft: move left one column in the same row (unless moving the caret inside an active `=` formula)
 * - ArrowRight: move right one column in the same row (unless moving the caret inside an active `=` formula)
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

  const current = event.currentTarget;
  if (
    (key === "ArrowLeft" || key === "ArrowRight") &&
    current instanceof HTMLInputElement &&
    shouldKeepCaretInFormulaInput(current, key)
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

function shouldKeepCaretInFormulaInput(
  input: HTMLInputElement,
  key: "ArrowLeft" | "ArrowRight",
): boolean {
  const val = input.value;
  if (!isFormulaExpression(val)) {
    return false;
  }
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

const WORKBOOK_INPUT_SELECTOR =
  ".costs-cell-box, .costs-overhead-chip, .costs-fx-bar, .costs-forecast-inline-field, .costs-pop-field";
const WORKBOOK_OVERLAY_SELECTOR =
  ".costs-assumptions-popover, .costs-bom-side-drawer";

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

/**
 * Returns true when Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z belong to the Costs &
 * margins workbook rather than an unrelated text input (search, chat, modal).
 */
export function isCostsUndoRedoTarget(
  surface: HTMLElement | null,
  target: EventTarget | null,
): boolean {
  if (
    surface === null ||
    surface.closest("[hidden]") !== null ||
    surface.getClientRects().length === 0
  ) {
    return false;
  }
  const blocks = (element: Element | null): boolean => {
    if (element === null) return false;
    if (element.closest(".costs-search-box") !== null) return true;
    if (
      (element instanceof HTMLElement && element.isContentEditable) ||
      element.closest("textarea, [contenteditable='true']") !== null
    ) {
      return true;
    }
    if (element.closest("input, select") !== null) {
      return element.closest(WORKBOOK_INPUT_SELECTOR) === null;
    }
    const dialog = element.closest(
      "dialog, [role='dialog'], [aria-modal='true']",
    );
    if (
      dialog !== null &&
      !dialog.matches(WORKBOOK_OVERLAY_SELECTOR) &&
      element.closest(WORKBOOK_OVERLAY_SELECTOR) === null
    ) {
      return true;
    }
    return false;
  };
  if (target instanceof Element && blocks(target)) return false;
  if (blocks(document.activeElement)) return false;
  return true;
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
 * When the user clicks anywhere inside a full-cell `.costs-cell-box` (e.g. on
 * the currency prefix, percent suffix, margin bar, or cell whitespace), focus
 * and select the cell's inner control.
 */
export function handleCellBoxMouseDown(
  event: React.MouseEvent<HTMLElement>,
): void {
  const clicked = event.target;
  if (
    clicked instanceof HTMLInputElement ||
    clicked instanceof HTMLButtonElement
  ) {
    return;
  }
  // A select's popup renders in a portal, but its React events still reach
  // the cell: a press on an option must not take the focus back.
  if (!(clicked instanceof Node) || !event.currentTarget.contains(clicked)) {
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
