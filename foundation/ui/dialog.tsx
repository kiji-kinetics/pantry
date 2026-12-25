/**
 * The console's modal primitives, shared by every feature.
 *
 * These wrap the native `<dialog>` element rather than a custom overlay: the
 * platform already gives us the focus trap, the inert background, and Escape.
 * What it does not give us is focus restoration, so the trigger is remembered
 * on open and refocused on close.
 *
 * Every modal moves the same way (dialog.css): it fades in and out, and it
 * grows or shrinks when its content changes (dialog-size.ts). A dialog that
 * moves on its own, such as a drawer, has `data-own-motion`; a dialog that
 * resizes itself has `data-own-resize`. A dialog whose CSS has no fade on
 * `[data-closing]` closes at once.
 */
import React from "react";
import { X } from "lucide-react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { DialogSize } from "./dialog-size";
import { useMessages } from "./language";
import "./dialog.css";

/** For a dialog that resizes itself (`data-own-resize`) on the theme spring. */
export { themeSpring } from "./theme-spring";

const MESSAGES = defineMessages({
  en: { close: (title: string) => `Close ${title.toLowerCase()}` },
  ja: { close: (title) => `${title}を閉じる` },
});

/**
 * The controls that get the focus back, the nearest first. A dialog that takes
 * the place of another one starts from a control that is gone when it closes:
 * then the control that opened the first dialog gets the focus.
 */
const DIALOG_TRIGGERS = new WeakMap<
  HTMLDialogElement,
  readonly HTMLElement[]
>();
/** Stops the exit in progress, so a dialog that opens again stays open. */
const DIALOG_EXITS = new WeakMap<HTMLDialogElement, () => void>();
/** A hidden tab can hold a transition; the dialog closes after this anyway. */
const EXIT_LIMIT_MS = 400;
/** The size of each open modal, which follows its content. */
const DIALOG_SIZES = new WeakMap<HTMLDialogElement, DialogSize>();
/** The modals that these helpers opened, the last one on top. */
const OPEN_MODALS: HTMLDialogElement[] = [];

export function DialogHeading(
  props: Readonly<{ id: string; title: string; close: () => void }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <div className="access35-dialog-heading">
      <h2 id={props.id}>{props.title}</h2>
      <button
        type="button"
        className="icon-button"
        aria-label={messages.close(props.title)}
        onClick={props.close}
      >
        <X aria-hidden="true" size={18} />
      </button>
    </div>
  );
}

/**
 * Drives the dialog from React state. Runs only inside an effect, so the
 * document access here never reaches a server render. `onClosed` runs when
 * the dialog has closed, after its exit.
 */
export function syncDialog(
  ref: React.RefObject<HTMLDialogElement | null>,
  open: boolean,
  onClosed?: () => void,
): void {
  const dialog = ref.current;
  if (dialog === null) return;
  if (open) showDialog(dialog);
  else closeDialog(dialog, onClosed);
}

/**
 * True from the render that opens a dialog until its exit ends. The render
 * that closes it still keeps its content, so the exit starts from it.
 */
export function useDialogPresent(
  open: boolean,
): [boolean, React.Dispatch<React.SetStateAction<boolean>>] {
  const [present, setPresent] = React.useState(open);
  if (open && !present) setPresent(true);
  return [open || present, setPresent];
}

/**
 * Opens and closes the dialog from React state, with its exit. Returns true
 * from the render that opens it until its exit ends: render the dialog's
 * content while it is true, so the content stays while the dialog fades out
 * and starts again on the next open.
 */
export function useSyncedDialog(
  ref: React.RefObject<HTMLDialogElement | null>,
  open: boolean,
): boolean {
  const [present, setPresent] = useDialogPresent(open);
  React.useEffect(() => {
    syncDialog(ref, open, () => setPresent(false));
  }, [ref, open]);
  return present;
}

/** The value from the last render while `open`: what a closing dialog shows. */
export function useHeldWhileClosed<T>(value: T, open: boolean): T {
  const held = React.useRef(value);
  if (open) held.current = value;
  return open ? value : held.current;
}

/**
 * Opens the dialog as a modal. A dialog in its exit stays open instead.
 * `trigger` replaces the focused control as the one that gets focus back,
 * for a dialog that opens again from a toast that `hideDialog` left.
 */
export function showDialog(
  dialog: HTMLDialogElement,
  trigger: HTMLElement | null = null,
): void {
  const exit = DIALOG_EXITS.get(dialog);
  if (exit !== undefined) {
    exit();
    return;
  }
  if (dialog.open) return;
  const focused = trigger ?? document.activeElement;
  // A modal that its caller removed while it was open is gone.
  for (const shown of OPEN_MODALS.filter(isGone)) forgetModal(shown);
  const below = OPEN_MODALS.at(-1);
  DIALOG_TRIGGERS.set(dialog, [
    ...(focused instanceof HTMLElement && focused !== document.body
      ? [focused]
      : []),
    ...((below === undefined ? undefined : DIALOG_TRIGGERS.get(below)) ?? []),
  ]);
  dialog.showModal();
  OPEN_MODALS.push(dialog);
  dialog.addEventListener("close", forgetClosedModal, { once: true });
  // showModal focuses the first control, usually the close button, and
  // browsers draw its focus ring. Start on the dialog itself unless a child
  // asks for focus; Tab still reaches the first control.
  if (dialog.querySelector("[autofocus]") === null) {
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
  }
  followDialogSize(dialog);
}

/** The open modal grows or shrinks with its content, unless it sizes itself. */
function followDialogSize(dialog: HTMLDialogElement): void {
  if (
    DIALOG_SIZES.has(dialog) ||
    dialog.hasAttribute("data-own-motion") ||
    dialog.hasAttribute("data-own-resize")
  )
    return;
  DIALOG_SIZES.set(dialog, new DialogSize(dialog));
  // A form with method="dialog" closes the dialog without these helpers.
  dialog.addEventListener("close", stopClosedDialogSize, { once: true });
}

function stopDialogSize(dialog: HTMLDialogElement): void {
  DIALOG_SIZES.get(dialog)?.stop();
  DIALOG_SIZES.delete(dialog);
}

function forgetClosedModal(event: Event): void {
  const dialog = event.currentTarget;
  if (dialog instanceof HTMLDialogElement && !dialog.open) forgetModal(dialog);
}

function stopClosedDialogSize(event: Event): void {
  const dialog = event.currentTarget;
  if (dialog instanceof HTMLDialogElement && !dialog.open)
    stopDialogSize(dialog);
}

/**
 * Plays the dialog's exit, then closes it and returns focus to the control
 * that opened it. The exit is the opacity transition that `[data-closing]`
 * starts; without one, the dialog closes at once.
 */
export function closeDialog(
  dialog: HTMLDialogElement,
  onClosed?: () => void,
): void {
  if (!dialog.open || DIALOG_EXITS.has(dialog)) return;
  dialog.dataset.closing = "";
  const exits = dialog.getAnimations().filter(isFadeTransition);
  if (exits.length === 0) {
    closeDialogNow(dialog, onClosed);
    return;
  }
  let settled = false;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    window.clearTimeout(limit);
    dialog.removeEventListener("cancel", passEscape);
    DIALOG_EXITS.delete(dialog);
    closeDialogNow(dialog, onClosed);
  };
  // The browser gives Escape to the top modal, which is this one until its
  // exit ends. Escape during the exit belongs to the modal below: this
  // dialog closes at once, and the modal below gets the Escape.
  const passEscape = (event: Event): void => {
    event.preventDefault();
    finish();
    cancelTopModal();
  };
  dialog.addEventListener("cancel", passEscape);
  const limit = window.setTimeout(finish, EXIT_LIMIT_MS);
  DIALOG_EXITS.set(dialog, () => {
    settled = true;
    window.clearTimeout(limit);
    dialog.removeEventListener("cancel", passEscape);
    DIALOG_EXITS.delete(dialog);
    delete dialog.dataset.closing;
  });
  // A dialog that opens again cancels the transition and settles first, so
  // that is not a close. A dialog that its caller removes as it closes, such
  // as one that closes in an unmount cleanup, gets no exit: it closes and
  // gives focus back at once.
  void Promise.all(exits.map(finishedAnimation)).then(finish, finish);
  void Promise.resolve().then(() => {
    if (!dialog.isConnected) finish();
  });
}

/**
 * For a dialog that its caller removes when it closes: a handler for its
 * close button, Escape and backdrop that plays the exit and then calls
 * `close`. A dialog that is not open calls `close` at once.
 */
export function closeDialogThen(
  ref: React.RefObject<HTMLDialogElement | null>,
  close: () => void,
): () => void {
  return (): void => {
    const dialog = ref.current;
    if (dialog === null || !dialog.open) close();
    else closeDialog(dialog, close);
  };
}

/** Sends Escape to the top open modal, as the browser does. */
function cancelTopModal(): void {
  for (let index = OPEN_MODALS.length - 1; index >= 0; index -= 1) {
    const dialog = OPEN_MODALS[index];
    if (dialog === undefined || isGone(dialog)) continue;
    if (dialog.dispatchEvent(new Event("cancel", { cancelable: true })))
      dialog.close();
    return;
  }
}

function isGone(dialog: HTMLDialogElement): boolean {
  return !dialog.open || !dialog.isConnected;
}

function forgetModal(dialog: HTMLDialogElement): void {
  const index = OPEN_MODALS.lastIndexOf(dialog);
  if (index >= 0) OPEN_MODALS.splice(index, 1);
}

/** Closes the dialog without its exit and returns focus to its trigger. */
export function closeDialogNow(
  dialog: HTMLDialogElement,
  onClosed?: () => void,
): void {
  DIALOG_EXITS.get(dialog)?.();
  delete dialog.dataset.closing;
  stopDialogSize(dialog);
  forgetModal(dialog);
  if (dialog.open) dialog.close();
  const triggers = DIALOG_TRIGGERS.get(dialog);
  DIALOG_TRIGGERS.delete(dialog);
  triggers?.find((trigger) => trigger.isConnected)?.focus();
  onClosed?.();
}

/**
 * Closes the dialog at once and keeps focus where the caller puts it, such as
 * on the toast that the dialog minimizes into. Returns the control that
 * opened the dialog, for `showDialog` when the dialog opens again.
 */
export function hideDialog(dialog: HTMLDialogElement): HTMLElement | null {
  DIALOG_EXITS.get(dialog)?.();
  delete dialog.dataset.closing;
  stopDialogSize(dialog);
  forgetModal(dialog);
  if (dialog.open) dialog.close();
  const trigger = DIALOG_TRIGGERS.get(dialog)?.[0] ?? null;
  DIALOG_TRIGGERS.delete(dialog);
  return trigger;
}

function isFadeTransition(animation: Animation): boolean {
  return (
    animation instanceof CSSTransition &&
    animation.transitionProperty === "opacity"
  );
}

function finishedAnimation(animation: Animation): Promise<Animation> {
  return animation.finished;
}

/**
 * Sheets that a sign-in screen can stand in for. A screen that opens over a
 * shown sheet takes its place and grows from its size; when the screen
 * closes, the sheet grows back from the screen's card.
 */
const SHEET_RETURNS = new Map<
  HTMLDialogElement,
  (from: DOMRectReadOnly) => void
>();

/** Registers an open sheet and how it grows back; returns the unregister. */
export function registerSheet(
  dialog: HTMLDialogElement,
  growBack: (from: DOMRectReadOnly) => void,
): () => void {
  SHEET_RETURNS.set(dialog, growBack);
  return (): void => {
    if (SHEET_RETURNS.get(dialog) === growBack) SHEET_RETURNS.delete(dialog);
  };
}

/** The sheet the person sees now, last opened first; null when none shows. */
export function shownSheet(): HTMLDialogElement | null {
  let shown: HTMLDialogElement | null = null;
  for (const dialog of SHEET_RETURNS.keys())
    if (
      dialog.open &&
      dialog.dataset.closing === undefined &&
      getComputedStyle(dialog).visibility === "visible"
    )
      shown = dialog;
  return shown;
}

/** The sheet shows again in place of a closed screen: it grows from `from`. */
export function returnToSheet(
  dialog: HTMLDialogElement,
  from: DOMRectReadOnly,
): void {
  SHEET_RETURNS.get(dialog)?.(from);
}

/** Escape and the backdrop close through React state, not the DOM default. */
export function cancelDialog(
  close: () => void,
  event: React.SyntheticEvent<HTMLDialogElement>,
): void {
  event.preventDefault();
  event.stopPropagation();
  close();
}

/** True when a click on a modal dialog fell on its backdrop, outside its box. */
export function isBackdropClick(
  event: React.MouseEvent<HTMLDialogElement>,
): boolean {
  if (event.target !== event.currentTarget) return false;
  const bounds = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  );
}
