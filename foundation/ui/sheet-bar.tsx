import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Redo2, Undo2 } from "lucide-react";
import { Button } from "./button";
import { useMessages } from "./language";
import "./sheet-grid.css";

const MESSAGES = defineMessages({
  en: {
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

export function SheetBar(
  props: Readonly<{
    label: string;
    address?: string;
    row: string;
    column: string;
    fieldLabel: string;
    value: string;
    canEdit: boolean;
    note?: string;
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

type SheetHistory<T> = Readonly<{
  value: T;
  canUndo: boolean;
  canRedo: boolean;
  change: (next: T, group?: string) => void;
  undo: () => void;
  redo: () => void;
  start: (value: T) => void;
}>;

type HistoryState<T> = Readonly<{
  past: readonly T[];
  value: T;
  future: readonly T[];
  group: string | null;
}>;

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
