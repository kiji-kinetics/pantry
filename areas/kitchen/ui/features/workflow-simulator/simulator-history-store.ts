import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The words of the Simulator's edit history (Plan 101). */
export const HISTORY_WORDS = defineMessages({
  en: {
    initialLayout: "Initial shift layout",
    savedLayout: "Saved shift layout",
    steps: (count: number) => `${count} ${count === 1 ? "step" : "steps"}`,
    cleared: "History cleared",
    resetLayout: "Reset to initial layout",
    history: "History",
    editHistory: "Edit history",
    undoEntry: (label: string) => `Undo: ${label}`,
    redoEntry: (label: string) => `Redo: ${label}`,
    undoTooltip: (label: string | null) =>
      label === null ? "Undo (⌘Z)" : `Undo: ${label} (⌘Z)`,
    redoTooltip: (label: string | null) =>
      label === null ? "Redo (⇧⌘Z)" : `Redo: ${label} (⇧⌘Z)`,
    customLayout: "Custom layout",
    undoRedo: (undo: number, redo: number) => `${undo} undo · ${redo} redo`,
    undoSteps: (count: number) =>
      `Undo ${count} ${count === 1 ? "step" : "steps"}`,
    redoSteps: (count: number) =>
      `Redo ${count} ${count === 1 ? "step" : "steps"}`,
    undone: (label: string) => `Undone: ${label}`,
    redone: (label: string) => `Redone: ${label}`,
    jumpHere: "Jump here",
    current: "Current",
    start: "Start",
    resetTitle: "Restore default appliance positions and clear edit history",
    clearTitle: "Clear Undo and Redo history (keeps current layout)",
    clear: "Clear history",
  },
  ja: {
    initialLayout: "シフトの初期配置",
    savedLayout: "保存したシフトの配置",
    steps: (count) => `${count}ステップ`,
    cleared: "履歴を消去しました",
    resetLayout: "初期配置に戻す",
    history: "履歴",
    editHistory: "編集履歴",
    undoEntry: (label) => `元に戻す: ${label}`,
    redoEntry: (label) => `やり直す: ${label}`,
    undoTooltip: (label) =>
      label === null ? "元に戻す (⌘Z)" : `元に戻す: ${label} (⌘Z)`,
    redoTooltip: (label) =>
      label === null ? "やり直す (⇧⌘Z)" : `やり直す: ${label} (⇧⌘Z)`,
    customLayout: "カスタム配置",
    undoRedo: (undo, redo) => `元に戻す${undo} · やり直す${redo}`,
    undoSteps: (count) => `${count}ステップ元に戻す`,
    redoSteps: (count) => `${count}ステップやり直す`,
    undone: (label) => `元に戻しました: ${label}`,
    redone: (label) => `やり直しました: ${label}`,
    jumpHere: "ここへ移動",
    current: "現在",
    start: "開始",
    resetTitle: "機器を初期の位置に戻し、編集履歴を消去します",
    clearTitle: "元に戻す・やり直すの履歴を消去します (今の配置は残ります)",
    clear: "履歴を消去",
  },
});

/**
 * An entry of a module store (the floor plan, the vitrine demand). The store
 * lives as long as the page module, so its entry may hold functions.
 */
export type SimulatorHistoryEntry = Readonly<{
  label: string;
  coalesceKey?: string;
  coalesceWindowMs?: number;
  undo: () => void;
  redo: () => void;
}>;

/** An entry of a page: data that the attached page applies. */
export type PageHistoryEntry<Page> = Readonly<{
  label: string;
  coalesceKey?: string;
  coalesceWindowMs?: number;
  undo: Page;
  redo: Page;
}>;

export type SimulatorHistoryActionFeedback = Readonly<{
  kind: "undo" | "redo" | "clear" | "reset";
  label: string;
  timestamp: number;
}>;

type SimulatorHistoryTimelineEntry = Readonly<{
  index: number;
  role: "baseline" | "undo" | "redo";
  label: string;
  timestamp: number | null;
  isCurrent: boolean;
}>;

export type SimulatorHistorySnapshot = Readonly<{
  version: number;
  canUndo: boolean;
  canRedo: boolean;
  hasCustomLayout: boolean;
  undoCount: number;
  redoCount: number;
  cursor: number;
  entries: readonly SimulatorHistoryTimelineEntry[];
  undoLabel: string | null;
  redoLabel: string | null;
  lastAction: SimulatorHistoryActionFeedback | null;
}>;

type SimulatorHistoryStoreHooks = Readonly<{
  hasCustomLayout: () => boolean;
  clearCustomLayout: () => void;
}>;

type HistoryStep<Page> =
  | Readonly<{ kind: "store"; undo: () => void; redo: () => void }>
  | Readonly<{ kind: "page"; undo: Page; redo: Page }>;

type StoredHistoryItem<Page> = {
  label: string;
  coalesceKey?: string;
  timestamp: number;
  step: HistoryStep<Page>;
};

/** Owns bounded undo/redo history, coalescing, timeline snapshots and layout reset coordination. */
export class SimulatorHistoryStore<Page = never> {
  private readonly hooks: SimulatorHistoryStoreHooks;
  private undoStack: StoredHistoryItem<Page>[] = [];
  private redoStack: StoredHistoryItem<Page>[] = [];
  private page: ((action: Page) => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private isRestoring = false;
  private lastAction: SimulatorHistoryActionFeedback | null = null;
  private snapshot: SimulatorHistorySnapshot = {
    version: 0,
    canUndo: false,
    canRedo: false,
    hasCustomLayout: false,
    undoCount: 0,
    redoCount: 0,
    cursor: 0,
    entries: [
      {
        index: 0,
        role: "baseline",
        label: HISTORY_WORDS[portalLanguage()].initialLayout,
        timestamp: null,
        isCurrent: true,
      },
    ],
    undoLabel: null,
    redoLabel: null,
    lastAction: null,
  };

  constructor(hooks: SimulatorHistoryStoreHooks) {
    this.hooks = hooks;
  }

  readonly canUndo = (): boolean => this.undoStack.length > 0;

  readonly canRedo = (): boolean => this.redoStack.length > 0;

  readonly getUndoLabel = (): string | null =>
    this.undoStack[this.undoStack.length - 1]?.label ?? null;

  readonly getRedoLabel = (): string | null =>
    this.redoStack[this.redoStack.length - 1]?.label ?? null;

  readonly getVersion = (): number => this.version;

  readonly getSnapshot = (): SimulatorHistorySnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return this.unsubscribe.bind(this, listener);
  };

  private unsubscribe(listener: () => void): void {
    this.listeners.delete(listener);
  }

  readonly refresh = (): void => {
    this.version += 1;
    const undoCount = this.undoStack.length;
    const redoCount = this.redoStack.length;
    const topUndo = this.undoStack[undoCount - 1];
    const topRedo = this.redoStack[redoCount - 1];
    const hasCustomLayout = this.hooks.hasCustomLayout();
    const words = HISTORY_WORDS[portalLanguage()];
    const baselineLabel =
      undoCount === 0 && hasCustomLayout
        ? words.savedLayout
        : words.initialLayout;
    const entries: SimulatorHistoryTimelineEntry[] = [
      {
        index: 0,
        role: "baseline",
        label: baselineLabel,
        timestamp: null,
        isCurrent: undoCount === 0,
      },
    ];
    for (let i = 0; i < undoCount; i += 1) {
      const item = this.undoStack[i]!;
      const index = i + 1;
      entries.push({
        index,
        role: "undo",
        label: item.label,
        timestamp: item.timestamp,
        isCurrent: index === undoCount,
      });
    }
    for (let step = 1; step <= redoCount; step += 1) {
      const item = this.redoStack[redoCount - step]!;
      entries.push({
        index: undoCount + step,
        role: "redo",
        label: item.label,
        timestamp: item.timestamp,
        isCurrent: false,
      });
    }
    this.snapshot = {
      version: this.version,
      canUndo: topUndo !== undefined,
      canRedo: topRedo !== undefined,
      hasCustomLayout,
      undoCount,
      redoCount,
      cursor: undoCount,
      entries,
      undoLabel: topUndo?.label ?? null,
      redoLabel: topRedo?.label ?? null,
      lastAction: this.lastAction,
    };
    for (const listener of this.listeners) listener();
  };

  readonly record = (entry: SimulatorHistoryEntry): void => {
    this.push(entry, { kind: "store", undo: entry.undo, redo: entry.redo });
  };

  /** Records a page entry, while a page is attached. */
  readonly recordPage = (entry: PageHistoryEntry<Page>): void => {
    if (this.page === null) return;
    this.push(entry, { kind: "page", undo: entry.undo, redo: entry.redo });
  };

  /**
   * Attaches the page that applies page entries. The returned function
   * detaches it, and the page's entries leave the history.
   */
  readonly attachPage = (apply: (action: Page) => void): (() => void) => {
    this.page = apply;
    return this.detachPage.bind(this, apply);
  };

  private detachPage(apply: (action: Page) => void): void {
    if (this.page !== apply) return;
    this.page = null;
    const undo = this.undoStack.filter(isStoreItem);
    const redo = this.redoStack.filter(isStoreItem);
    if (
      undo.length === this.undoStack.length &&
      redo.length === this.redoStack.length
    )
      return;
    this.undoStack = undo;
    this.redoStack = redo;
    this.refresh();
  }

  private run(item: StoredHistoryItem<Page>, direction: "undo" | "redo") {
    const step = item.step;
    if (step.kind === "store") step[direction]();
    else this.page?.(step[direction]);
  }

  private push(
    entry: Omit<SimulatorHistoryEntry, "undo" | "redo">,
    step: HistoryStep<Page>,
  ): void {
    if (this.isRestoring) return;
    this.lastAction = null;
    const now = Date.now();
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      entry.coalesceKey !== undefined &&
      top !== undefined &&
      top.coalesceKey === entry.coalesceKey &&
      top.step.kind === step.kind &&
      (entry.coalesceWindowMs === undefined ||
        now - top.timestamp <= entry.coalesceWindowMs)
    ) {
      top.label = entry.label;
      top.step = withRedo(top.step, step);
      top.timestamp = now;
      this.redoStack.length = 0;
      this.refresh();
      return;
    }
    this.undoStack.push({
      label: entry.label,
      ...(entry.coalesceKey !== undefined
        ? { coalesceKey: entry.coalesceKey }
        : {}),
      timestamp: now,
      step,
    });
    if (this.undoStack.length > 100) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.refresh();
  }

  readonly undo = (): boolean => {
    const entry = this.undoStack.pop();
    if (entry === undefined) return false;
    this.isRestoring = true;
    try {
      this.run(entry, "undo");
    } finally {
      this.isRestoring = false;
    }
    this.redoStack.push(entry);
    this.lastAction = {
      kind: "undo",
      label: entry.label,
      timestamp: Date.now(),
    };
    this.refresh();
    return true;
  };

  readonly redo = (): boolean => {
    const entry = this.redoStack.pop();
    if (entry === undefined) return false;
    this.isRestoring = true;
    try {
      this.run(entry, "redo");
    } finally {
      this.isRestoring = false;
    }
    this.undoStack.push(entry);
    this.lastAction = {
      kind: "redo",
      label: entry.label,
      timestamp: Date.now(),
    };
    this.refresh();
    return true;
  };

  readonly jumpTo = (targetIndex: number): number => {
    const cursor = this.undoStack.length;
    const maxIndex = cursor + this.redoStack.length;
    if (
      !Number.isInteger(targetIndex) ||
      targetIndex < 0 ||
      targetIndex > maxIndex ||
      targetIndex === cursor
    ) {
      return 0;
    }
    if (targetIndex < cursor) {
      const steps = cursor - targetIndex;
      let singleLabel = "";
      this.isRestoring = true;
      try {
        for (let i = 0; i < steps; i += 1) {
          const entry = this.undoStack.pop();
          if (entry === undefined) break;
          if (i === 0) singleLabel = entry.label;
          this.run(entry, "undo");
          this.redoStack.push(entry);
        }
      } finally {
        this.isRestoring = false;
      }
      this.lastAction = {
        kind: "undo",
        label:
          steps === 1
            ? singleLabel
            : HISTORY_WORDS[portalLanguage()].steps(steps),
        timestamp: Date.now(),
      };
      this.refresh();
      return -steps;
    }
    const steps = targetIndex - cursor;
    let lastAppliedLabel = "";
    this.isRestoring = true;
    try {
      for (let i = 0; i < steps; i += 1) {
        const entry = this.redoStack.pop();
        if (entry === undefined) break;
        lastAppliedLabel = entry.label;
        this.run(entry, "redo");
        this.undoStack.push(entry);
      }
    } finally {
      this.isRestoring = false;
    }
    this.lastAction = {
      kind: "redo",
      label:
        steps === 1
          ? lastAppliedLabel
          : HISTORY_WORDS[portalLanguage()].steps(steps),
      timestamp: Date.now(),
    };
    this.refresh();
    return steps;
  };

  readonly clear = (): void => {
    if (this.undoStack.length === 0 && this.redoStack.length === 0) return;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.lastAction = {
      kind: "clear",
      label: HISTORY_WORDS[portalLanguage()].cleared,
      timestamp: Date.now(),
    };
    this.refresh();
  };

  /**
   * Drops each entry and shows no feedback. The data that the entries
   * change is gone: the page shows another Organisation.
   */
  readonly forget = (): void => {
    if (
      this.undoStack.length === 0 &&
      this.redoStack.length === 0 &&
      this.lastAction === null
    )
      return;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.lastAction = null;
    this.refresh();
  };

  readonly resetToInitialLayout = (): void => {
    const hadHistory = this.undoStack.length > 0 || this.redoStack.length > 0;
    const hadCustomBefore = this.hooks.hasCustomLayout();
    if (!hadHistory && !hadCustomBefore) return;
    if (this.undoStack.length > 0) {
      this.isRestoring = true;
      try {
        while (this.undoStack.length > 0) {
          const entry = this.undoStack.pop();
          if (entry !== undefined) this.run(entry, "undo");
        }
      } finally {
        this.isRestoring = false;
      }
    }
    this.redoStack.length = 0;
    if (this.hooks.hasCustomLayout()) {
      this.hooks.clearCustomLayout();
    }
    this.lastAction = {
      kind: "reset",
      label: HISTORY_WORDS[portalLanguage()].resetLayout,
      timestamp: Date.now(),
    };
    this.refresh();
  };
}

function isStoreItem<Page>(item: StoredHistoryItem<Page>): boolean {
  return item.step.kind === "store";
}

/** The older entry's undo with the newer entry's redo. */
function withRedo<Page>(
  older: HistoryStep<Page>,
  newer: HistoryStep<Page>,
): HistoryStep<Page> {
  if (older.kind === "store" && newer.kind === "store")
    return { kind: "store", undo: older.undo, redo: newer.redo };
  if (older.kind === "page" && newer.kind === "page")
    return { kind: "page", undo: older.undo, redo: newer.redo };
  return newer;
}

export function useSimulatorHistoryStore<Page>(
  store: SimulatorHistoryStore<Page>,
): SimulatorHistorySnapshot &
  Readonly<{
    undo: () => boolean;
    redo: () => boolean;
    jumpTo: (targetIndex: number) => number;
    clear: () => void;
    resetLayout: () => void;
  }> {
  const snapshot = React.useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  return React.useMemo(
    () => ({
      ...snapshot,
      undo: store.undo,
      redo: store.redo,
      jumpTo: store.jumpTo,
      clear: store.clear,
      resetLayout: store.resetToInitialLayout,
    }),
    [snapshot, store],
  );
}
