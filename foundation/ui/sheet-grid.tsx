import React from "react";
import { CrmTable, type CrmTableProps } from "./crm-table";
import "./sheet-grid.css";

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

export function typedCellText(raw: string): string {
  return raw.normalize("NFKC").trim();
}

export function selectInputSafely(input: HTMLInputElement): void {
  try {
    input.select();
  } catch {}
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

export function handleSheetCellMouseDown(
  event: React.MouseEvent<HTMLElement>,
): void {
  const clicked = event.target;
  if (!(clicked instanceof Element) || !event.currentTarget.contains(clicked)) {
    return;
  }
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
