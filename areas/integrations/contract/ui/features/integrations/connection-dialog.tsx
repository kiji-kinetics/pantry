import React from "react";
import { X } from "lucide-react";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import {
  cancelDialog,
  closeDialog,
  closeDialogNow,
  isBackdropClick,
  registerSheet,
  showDialog,
  themeSpring,
  useDialogPresent,
  useHeldWhileClosed,
} from "@kiji-kinetics/ui/dialog";

const MESSAGES = defineMessages({
  en: {
    close: (title: string) => `Close ${title.toLowerCase()}`,
  },
  ja: {
    close: (title) => `${title}を閉じる`,
  },
});

type ConnectionDialogProps = Readonly<{
  open: boolean;
  title: string;
  tile?: React.ReactNode;
  description?: string | null;
  className?: string;
  close: () => void;
  children: React.ReactNode;
  language: Language;
}>;

export function ConnectionDialog(
  props: ConnectionDialogProps,
): React.ReactNode {
  const ref = React.useRef<HTMLDialogElement>(null);
  const body = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const summaryId = React.useId();
  const [present, setPresent] = useDialogPresent(props.open);
  React.useLayoutEffect(
    syncSheet.bind(null, ref, body, props.open, setPresent),
    [props.open],
  );
  const shown = useHeldWhileClosed(props, props.open);
  const description = shown.description ?? null;
  return (
    <dialog
      ref={ref}
      className={
        shown.className === undefined
          ? "connection-dialog"
          : `connection-dialog ${shown.className}`
      }
      data-own-resize=""
      aria-labelledby={titleId}
      aria-describedby={description === null ? undefined : summaryId}
      onCancel={cancelDialog.bind(null, props.close)}
      onClick={closeConnectionBackdrop.bind(null, props.close)}
    >
      <button
        type="button"
        className="icon-button connection-dialog-close"
        aria-label={MESSAGES[shown.language].close(shown.title)}
        onClick={props.close}
      >
        <X aria-hidden="true" size={18} />
      </button>
      <div className="connection-dialog-content">
        <div ref={body} className="connection-dialog-body">
          <header className="connection-dialog-head">
            {shown.tile ?? null}
            <h2 id={titleId}>{shown.title}</h2>
            {description === null ? null : <p id={summaryId}>{description}</p>}
          </header>
          {present ? shown.children : null}
        </div>
      </div>
    </dialog>
  );
}

const SETTLE_QUIET_MS = 80;
const SETTLE_LIMIT_MS = 600;
const SHEETS = new WeakMap<HTMLDialogElement, SheetMotion>();

function syncSheet(
  ref: React.RefObject<HTMLDialogElement | null>,
  body: React.RefObject<HTMLDivElement | null>,
  open: boolean,
  setPresent: React.Dispatch<React.SetStateAction<boolean>>,
): (() => void) | undefined {
  const dialog = ref.current;
  const content = body.current;
  if (dialog === null || content === null) return;
  if (open) return openSheet(dialog, content);
  if (dialog.open) closeSheet(dialog, setPresent.bind(null, false));
  else setPresent(false);
  return;
}

function openSheet(dialog: HTMLDialogElement, body: HTMLElement): () => void {
  const returning = dialog.open;
  const outer = returning ? null : outerSheet(dialog);
  if (!returning) {
    dialog.dataset.phase = outer === null ? "settling" : "shown";
    if (outer !== null) dialog.dataset.handoff = "";
  }
  showDialog(dialog);
  const motion = new SheetMotion(dialog, body);
  SHEETS.set(dialog, motion);
  const unregister = registerSheet(dialog, motion.returnFrom);
  if (outer !== null) motion.takePlaceOf(outer);
  else if (!returning) motion.settle();
  return (): void => {
    unregister();
    motion.stop();
  };
}

function closeSheet(dialog: HTMLDialogElement, onClosed: () => void): void {
  delete dialog.dataset.handoff;
  const outer = outerSheet(dialog);
  if (outer !== null && !reducedMotion()) {
    const box = dialog.getBoundingClientRect();
    closeDialogNow(dialog, onClosed);
    SHEETS.get(outer)?.returnFrom(box);
    return;
  }
  for (const inner of dialog.querySelectorAll<HTMLDialogElement>(
    "dialog.connection-dialog[open]",
  ))
    inner.dataset.closing = "";
  closeDialog(dialog, onClosed);
}

function outerSheet(dialog: HTMLDialogElement): HTMLDialogElement | null {
  const outer = dialog.parentElement?.closest<HTMLDialogElement>(
    "dialog.connection-dialog[open]",
  );
  if (outer === null || outer === undefined) return null;
  return outer.dataset.phase === "shown" && outer.dataset.closing === undefined
    ? outer
    : null;
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type SheetSize = Readonly<{ width: number | null; height: number }>;

class SheetMotion {
  private readonly dialog: HTMLDialogElement;
  private readonly body: HTMLElement;
  private readonly observer: ResizeObserver;
  private height: number | null = null;
  private width: number | null = null;
  private resize: Animation | null = null;
  private quiet = 0;
  private limit = 0;
  private handoff = 0;

  constructor(dialog: HTMLDialogElement, body: HTMLElement) {
    this.dialog = dialog;
    this.body = body;
    this.observer = new ResizeObserver(this.follow);
    this.observer.observe(dialog);
    this.observer.observe(body);
  }

  settle(): void {
    this.quiet = window.setTimeout(this.reveal, SETTLE_QUIET_MS);
    this.limit = window.setTimeout(this.reveal, SETTLE_LIMIT_MS);
  }

  takePlaceOf(outer: HTMLDialogElement): void {
    const height =
      SHEETS.get(outer)?.heightOnScreen() ??
      outer.getBoundingClientRect().height;
    this.dialog.dataset.phase = "shown";
    this.dialog.dataset.handoff = "";
    this.resizeFrom({ width: null, height });
    this.handoff = window.setTimeout(this.endHandoff, 400);
  }

  readonly returnFrom = (from: DOMRectReadOnly): void => {
    if (this.dialog.dataset.closing !== undefined) return;
    this.dialog.dataset.returning = "";
    this.resizeFrom({ width: from.width, height: from.height });
    void this.body.offsetHeight;
    delete this.dialog.dataset.returning;
  };

  heightOnScreen(): number {
    return this.resize === null && this.height !== null
      ? this.height
      : this.dialog.getBoundingClientRect().height;
  }

  readonly stop = (): void => {
    this.observer.disconnect();
    window.clearTimeout(this.quiet);
    window.clearTimeout(this.limit);
    window.clearTimeout(this.handoff);
    this.resize?.cancel();
    SHEETS.delete(this.dialog);
  };

  private readonly reveal = (): void => {
    if (
      this.dialog.querySelector(
        'dialog.connection-dialog[open][data-phase="settling"]',
      ) !== null
    ) {
      window.clearTimeout(this.quiet);
      this.quiet = window.setTimeout(this.reveal, SETTLE_QUIET_MS);
      return;
    }
    window.clearTimeout(this.quiet);
    window.clearTimeout(this.limit);
    const outer = outerSheet(this.dialog);
    if (outer !== null) {
      this.takePlaceOf(outer);
      return;
    }
    this.dialog.dataset.phase = "shown";
    const box = this.dialog.getBoundingClientRect();
    this.height = box.height;
    this.width = box.width;
  };

  private readonly endHandoff = (): void => {
    delete this.dialog.dataset.handoff;
  };

  private readonly follow = (entries: ResizeObserverEntry[]): void => {
    if (this.dialog.dataset.phase === "settling") {
      window.clearTimeout(this.quiet);
      this.quiet = window.setTimeout(this.reveal, SETTLE_QUIET_MS);
      return;
    }
    if (this.dialog.dataset.closing !== undefined) return;
    if (!entries.some(this.isBody)) {
      if (this.resize === null) {
        const box = this.dialog.getBoundingClientRect();
        this.height = box.height;
        this.width = box.width;
      }
      return;
    }
    if (this.resize !== null) {
      if (Math.abs(this.naturalHeight() - (this.height ?? 0)) < 1) return;
      const box = this.dialog.getBoundingClientRect();
      this.resizeFrom({ width: box.width, height: box.height });
      return;
    }
    if (this.height === null) {
      this.height = this.naturalHeight();
      this.width = this.dialog.getBoundingClientRect().width;
    } else this.resizeFrom({ width: this.width, height: this.height });
  };

  private readonly isBody = (entry: ResizeObserverEntry): boolean =>
    entry.target === this.body;

  private naturalHeight(): number {
    const content = this.body.parentElement;
    const sheet = getComputedStyle(this.dialog);
    const padding =
      content === null
        ? 0
        : Number.parseFloat(getComputedStyle(content).paddingTop) +
          Number.parseFloat(getComputedStyle(content).paddingBottom);
    const height =
      this.body.getBoundingClientRect().height +
      padding +
      Number.parseFloat(sheet.borderTopWidth) +
      Number.parseFloat(sheet.borderBottomWidth);
    const max = Number.parseFloat(sheet.maxHeight);
    return Number.isFinite(max) ? Math.min(height, max) : height;
  }

  private resizeFrom(from: SheetSize): void {
    this.resize?.cancel();
    this.resize = null;
    this.body.style.removeProperty("width");
    const width = this.dialog.getBoundingClientRect().width;
    const to = this.naturalHeight();
    this.height = to;
    this.width = width;
    const spring = themeSpring(this.dialog, "smooth");
    const widen = from.width !== null && Math.abs(from.width - width) >= 1;
    if ((Math.abs(from.height - to) < 1 && !widen) || !(spring.duration > 0)) {
      delete this.dialog.dataset.resizing;
      return;
    }
    if (widen)
      this.body.style.width = `${this.body.getBoundingClientRect().width}px`;
    const animation = this.dialog.animate(
      widen
        ? [
            { width: `${from.width}px`, height: `${from.height}px` },
            { width: `${width}px`, height: `${to}px` },
          ]
        : [{ height: `${from.height}px` }, { height: `${to}px` }],
      spring,
    );
    this.resize = animation;
    this.dialog.dataset.resizing = "";
    const end = this.endResize.bind(this, animation);
    animation.addEventListener("finish", end);
    animation.addEventListener("cancel", end);
  }

  private endResize(animation: Animation): void {
    if (this.resize !== animation) return;
    this.resize = null;
    this.body.style.removeProperty("width");
    delete this.dialog.dataset.resizing;
  }
}

function closeConnectionBackdrop(
  close: () => void,
  event: React.MouseEvent<HTMLDialogElement>,
): void {
  if (isBackdropClick(event)) close();
}
