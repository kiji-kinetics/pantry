import React from "react";
import { useBlocker, type BlockerFunction } from "react-router";
import { defineMessages } from "@kiji-kinetics/std/language";
import { ConfirmDialog } from "./confirm-dialog";
import { useMessages } from "./language";
import { pageAddress } from "./page-address";

const MESSAGES = defineMessages({
  en: {
    changesMayBeLost: "Your unsaved changes may be lost.",
    keepEditing: "Keep editing",
    leavePage: "Leave page",
  },
  ja: {
    changesMayBeLost: "保存していない変更は失われる可能性があります。",
    keepEditing: "編集を続ける",
    leavePage: "ページを離れる",
  },
});

/**
 * Asks before the person leaves a page with changes that leaving loses. A
 * link to another page address opens the question; **Keep editing** stays.
 * A reload or a closed tab gets the question of the browser. The chat that
 * opens beside the page does not leave it, so it does not ask.
 */
export function LeaveGuard(
  props: Readonly<{
    /** True while leaving loses changes. It is read at each move. */
    unsaved: () => boolean;
    /** The question in the person's language, such as "Leave this recipe?". */
    title: string;
    /** What leaving loses; by default, that unsaved changes may be lost. */
    detail?: string;
    /** The leave button; by default "Leave page". */
    leaveLabel?: string;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const unsaved = React.useRef(props.unsaved);
  React.useLayoutEffect(() => {
    unsaved.current = props.unsaved;
  });
  React.useEffect(askBeforeUnload.bind(null, unsaved), []);
  const blocker = useBlocker(leavesPage.bind(null, props.unsaved));
  return (
    <ConfirmDialog
      open={blocker.state === "blocked"}
      question={props.title}
      consequence={props.detail ?? messages.changesMayBeLost}
      confirmLabel={props.leaveLabel ?? messages.leavePage}
      cancelLabel={messages.keepEditing}
      busy={false}
      onConfirm={() => blocker.proceed?.()}
      close={() => blocker.reset?.()}
    />
  );
}

/** A move to another page address, with changes that it would lose. */
function leavesPage(
  unsaved: () => boolean,
  move: Parameters<BlockerFunction>[0],
): boolean {
  const from = pageAddress(move.currentLocation);
  const to = pageAddress(move.nextLocation);
  return (
    (from.pathname !== to.pathname || from.search !== to.search) && unsaved()
  );
}

/** The browser asks before a reload or a closed tab while leaving loses changes. */
function askBeforeUnload(unsaved: React.RefObject<() => boolean>): () => void {
  const ask = (event: BeforeUnloadEvent): void => {
    if (!unsaved.current()) return;
    event.preventDefault();
    event.returnValue = "";
  };
  window.addEventListener("beforeunload", ask);
  return window.removeEventListener.bind(window, "beforeunload", ask);
}
