import React from "react";
import { X } from "lucide-react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { DialogSize } from "./dialog-size";
import { useMessages } from "./language";
import "./dialog.css";

export { themeSpring } from "./theme-spring";

const MESSAGES = defineMessages({
  en: { close: (title: string) => `Close ${title.toLowerCase()}` },
  ja: { close: (title) => `${title}を閉じる` },
});

const DIALOG_TRIGGERS = new WeakMap<
  HTMLDialogElement,
  readonly HTMLElement[]
>();
const DIALOG_EXITS = new WeakMap<HTMLDialogElement, () => void>();
const EXIT_LIMIT_MS = 400;
const DIALOG_SIZES = new WeakMap<HTMLDialogElement, DialogSize>();
const OPEN_MODALS: HTMLDialogElement[] = [];
const BACKDROP_PRESSES = new WeakSet<HTMLDialogElement>();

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

export function useDialogPresent(
  open: boolean,
): [boolean, React.Dispatch<React.SetStateAction<boolean>>] {
  const [present, setPresent] = React.useState(open);
  if (open && !present) setPresent(true);
  return [open || present, setPresent];
}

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

export function useHeldWhileClosed<T>(value: T, open: boolean): T {
  const held = React.useRef(value);
  if (open) held.current = value;
  return open ? value : held.current;
}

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
  if (dialog.querySelector("[autofocus]") === null) {
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
  }
  followDialogSize(dialog);
}

function followDialogSize(dialog: HTMLDialogElement): void {
  if (
    DIALOG_SIZES.has(dialog) ||
    dialog.hasAttribute("data-own-motion") ||
    dialog.hasAttribute("data-own-resize")
  )
    return;
  DIALOG_SIZES.set(dialog, new DialogSize(dialog));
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
  void Promise.all(exits.map(finishedAnimation)).then(finish, finish);
  void Promise.resolve().then(() => {
    if (!dialog.isConnected) finish();
  });
}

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

const SHEET_RETURNS = new Map<
  HTMLDialogElement,
  (from: DOMRectReadOnly) => void
>();

export function registerSheet(
  dialog: HTMLDialogElement,
  growBack: (from: DOMRectReadOnly) => void,
): () => void {
  SHEET_RETURNS.set(dialog, growBack);
  return (): void => {
    if (SHEET_RETURNS.get(dialog) === growBack) SHEET_RETURNS.delete(dialog);
  };
}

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

export function returnToSheet(
  dialog: HTMLDialogElement,
  from: DOMRectReadOnly,
): void {
  SHEET_RETURNS.get(dialog)?.(from);
}

export function cancelDialog(
  close: () => void,
  event: React.SyntheticEvent<HTMLDialogElement>,
): void {
  event.preventDefault();
  event.stopPropagation();
  close();
}

export function backdropDismiss(
  close: () => void,
): Required<
  Pick<React.DOMAttributes<HTMLDialogElement>, "onPointerDown" | "onClick">
> {
  return {
    onPointerDown: (event) => {
      if (isBackdropClick(event)) BACKDROP_PRESSES.add(event.currentTarget);
      else BACKDROP_PRESSES.delete(event.currentTarget);
    },
    onClick: (event) => {
      const startedOnBackdrop = BACKDROP_PRESSES.delete(event.currentTarget);
      if (event.detail > 0 && !startedOnBackdrop) return;
      if (isBackdropClick(event)) close();
    },
  };
}

function isBackdropClick(event: React.MouseEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const bounds = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  );
}
