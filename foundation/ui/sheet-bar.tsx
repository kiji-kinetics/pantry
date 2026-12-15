import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Redo2, Undo2 } from "lucide-react";
import { Button } from "./button";
import { useMessages } from "./language";
import "./sheet-grid.css";

/*
 * The parts around a `SheetGrid`: the bar above the grid that shows the
 * selected cell, and the undo and redo of the changes that are not saved.
 * The Costs & margins workbook and the Books workbook use them.
 */

const MESSAGES = defineMessages({
  en: {
    /** The badge of the field: the sign of a formula, as in a spreadsheet. */
    formula: "fx",
    group: "Undo and redo",
    undo: "Undo",
    redo: "Redo",
    undoKey: (key: string) => `Undo (${key}Z)`,
    redoKey: (key: string) => `Redo (${key}Shift+Z)`,
    reset: "Back to default",
    resetTitle: "Remove your changes that are not saved",
  },
  ja: {
    formula: "fx",
    group: "元に戻す・やり直す",
    undo: "元に戻す",
    redo: "やり直す",
    undoKey: (key: string) => `元に戻す (${key}Z)`,
    redoKey: (key: string) => `やり直す (${key}Shift+Z)`,
    reset: "元の状態に戻す",
    resetTitle: "保存していない変更を取り消します",
  },
});

/**
 * The bar above a sheet grid that shows the selected cell: its address, its
 * row and column, a field with the same value as the cell, a note that says
 * what the value means, and the actions of the row. The margins grid of
 * Costs draws a price solver in the same `.sheet-bar` frame.
 */
export function SheetBar(
  props: Readonly<{
    /** The name of the bar for a screen reader. */
    label: string;
    /** The address of the cell, such as "B3". */
    address?: string;
    row: string;
    column: string;
    /** The name of the field: the same as the name of the cell in the grid. */
    fieldLabel: string;
    value: string;
    canEdit: boolean;
    /** What the value means, beside the field; none when the grid says it. */
    note?: string;
    /** The buttons of the selected row, after the note. */
    actions?: React.ReactNode;
    onFocus?: (input: HTMLInputElement) => void;
    onBlur?: () => void;
    onChange?: (raw: string) => void;
  }>,
): React.ReactNode {
  const words = useMessages(MESSAGES);
  return (
    <div className="sheet-bar" role="region" aria-label={props.label}>
      <div className="sheet-bar-top">
        <div className="sheet-bar-coord">
          {props.address === undefined ? null : (
            <span className="sheet-bar-coord-cell">{props.address}</span>
          )}
          <span className="sheet-bar-coord-row">{props.row}</span>
          {props.column === "" ? null : (
            <>
              <span className="sheet-bar-coord-sep">·</span>
              <span className="sheet-bar-coord-col">{props.column}</span>
            </>
          )}
        </div>
        <label className="sheet-bar-field">
          <span className="sheet-bar-badge" aria-hidden="true">
            {words.formula}
          </span>
          <input
            type="text"
            inputMode="decimal"
            className="sheet-bar-input"
            disabled={!props.canEdit}
            aria-label={props.fieldLabel}
            value={props.value}
            onFocus={(event) => props.onFocus?.(event.currentTarget)}
            onBlur={props.onBlur}
            onChange={(event) => props.onChange?.(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "Escape")
                event.currentTarget.blur();
            }}
          />
        </label>
        {props.note === undefined && props.actions === undefined ? null : (
          <div className="sheet-bar-actions">
            {props.note === undefined ? null : (
              <span className="sheet-bar-note">{props.note}</span>
            )}
            {props.actions}
          </div>
        )}
      </div>
    </div>
  );
}

function modifierWord(): string {
  return typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/u.test(navigator.platform)
    ? "⌘"
    : "Ctrl+";
}

/**
 * The step of history that a key asks for: ⌘Z or Ctrl+Z undoes, and
 * Shift with it, or Ctrl+Y, redoes. Null for every other key.
 */
export function sheetHistoryStep(
  event: Pick<
    KeyboardEvent,
    "key" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey" | "isComposing"
  >,
): "undo" | "redo" | null {
  if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey))
    return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return key === "y" && !event.shiftKey ? "redo" : null;
}

/**
 * The undo and redo buttons of a sheet, beside its other actions. With
 * `onReset`, "Back to default" follows them while `canReset`: it removes the
 * changes that are not saved, as one more step that undo takes back. With no
 * such change it does not show.
 */
export function SheetHistoryButtons(
  props: Readonly<{
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
    canReset?: boolean;
    onReset?: () => void;
  }>,
): React.ReactNode {
  const words = useMessages(MESSAGES);
  const key = modifierWord();
  // A press keeps the focus in the cell, so the step applies to its sheet.
  const keepFocus = (event: React.MouseEvent) => event.preventDefault();
  return (
    <span className="sheet-history" role="group" aria-label={words.group}>
      <button
        type="button"
        className="sheet-history-button"
        aria-label={words.undo}
        title={words.undoKey(key)}
        disabled={!props.canUndo}
        onMouseDown={keepFocus}
        onClick={props.onUndo}
      >
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="sheet-history-button"
        aria-label={words.redo}
        title={words.redoKey(key)}
        disabled={!props.canRedo}
        onMouseDown={keepFocus}
        onClick={props.onRedo}
      >
        <Redo2 size={15} aria-hidden="true" />
      </button>
      {props.onReset === undefined || props.canReset !== true ? null : (
        <Button variant="link" title={words.resetTitle} onClick={props.onReset}>
          {words.reset}
        </Button>
      )}
    </span>
  );
}

/**
 * The keys of a sheet's history, for the frame of the sheet: ⌘Z undoes, and
 * Shift+⌘Z or Ctrl+Y redoes, while `enabled` and while the history has a step.
 */
export function sheetHistoryKeys(
  history: Pick<SheetHistory<unknown>, "canUndo" | "canRedo" | "undo" | "redo">,
  enabled: boolean,
): React.KeyboardEventHandler {
  return (event) => {
    const step = enabled ? sheetHistoryStep(event.nativeEvent) : null;
    if (step === null) return;
    if (step === "undo" ? !history.canUndo : !history.canRedo) return;
    event.preventDefault();
    history[step]();
  };
}

/** A value with the history of its changes that are not saved. */
type SheetHistory<T> = Readonly<{
  value: T;
  canUndo: boolean;
  canRedo: boolean;
  /**
   * Changes the value. Changes with the same `group` one after the other,
   * such as the keys typed in one field, are one step of the history.
   */
  change: (next: T, group?: string) => void;
  undo: () => void;
  redo: () => void;
  /** Starts a new history at a value, for a new draft or after a save. */
  start: (value: T) => void;
}>;

type HistoryState<T> = Readonly<{
  past: readonly T[];
  value: T;
  future: readonly T[];
  group: string | null;
}>;

/** The value of a draft with undo and redo, as a sheet keeps it. */
export function useSheetHistory<T>(initial: T): SheetHistory<T> {
  const [state, setState] = React.useState<HistoryState<T>>({
    past: [],
    value: initial,
    future: [],
    group: null,
  });
  const change = React.useCallback(
    (next: T, group?: string) =>
      setState((current) =>
        Object.is(next, current.value)
          ? current
          : {
              past:
                group !== undefined && group === current.group
                  ? current.past
                  : [...current.past, current.value],
              value: next,
              future: [],
              group: group ?? null,
            },
      ),
    [],
  );
  const undo = React.useCallback(
    () =>
      setState((current) => {
        const previous = current.past.at(-1);
        return previous === undefined
          ? current
          : {
              past: current.past.slice(0, -1),
              value: previous,
              future: [current.value, ...current.future],
              group: null,
            };
      }),
    [],
  );
  const redo = React.useCallback(
    () =>
      setState((current) => {
        const [next, ...rest] = current.future;
        return next === undefined
          ? current
          : {
              past: [...current.past, current.value],
              value: next,
              future: rest,
              group: null,
            };
      }),
    [],
  );
  const start = React.useCallback(
    (value: T) => setState({ past: [], value, future: [], group: null }),
    [],
  );
  return {
    value: state.value,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    change,
    undo,
    redo,
    start,
  };
}
