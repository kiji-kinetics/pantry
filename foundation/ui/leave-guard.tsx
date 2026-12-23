import React from "react";
import {
  UNSAFE_DataRouterContext,
  useBlocker,
  type BlockerFunction,
} from "react-router";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { PortalPage } from "@kiji-kinetics/control-api";
import { ConfirmDialog } from "./confirm-dialog";
import { useMessages } from "./language";
import { pageAddress } from "./page-address";
import { readPortalRoute } from "./route";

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

type LeaveGuardProps = Readonly<{
  /** The page that holds the changes. A page kept off the screen asks nothing. */
  page: PortalPage;
  /** True while leaving loses changes. It is read at each move. */
  unsaved: () => boolean;
  /** The question in the person's language, such as "Leave this recipe?". */
  title: string;
  /** What leaving loses; by default, that unsaved changes may be lost. */
  detail?: string;
  /** The leave button; by default "Leave page". */
  leaveLabel?: string;
}>;

type UnsavedChanges = Readonly<{
  page: PortalPage;
  unsaved: React.RefObject<() => boolean>;
}>;

/** The changes that each mounted guard holds. */
const guarded = new Set<UnsavedChanges>();

/** Whether a guard of this page holds changes that leaving loses. */
export function leavingLosesChanges(page: PortalPage): boolean {
  return [...guarded].some(
    (changes) => changes.page === page && changes.unsaved.current(),
  );
}

let agreedToLeave = false;

/**
 * Moves to another page without the question, for a move that the person
 * agreed to before, as when the agent asked in the chat.
 */
export function leaveAsAgreed(move: () => void): void {
  agreedToLeave = true;
  try {
    move();
  } finally {
    agreedToLeave = false;
  }
}

/**
 * Asks before the person leaves a page with changes that leaving loses. A
 * link to another page address opens the question; **Keep editing** stays.
 * A reload or a closed tab gets the question of the browser. The chat that
 * opens beside the page does not leave it, so it does not ask.
 *
 * Only a data router (the Portal's) can hold a link back. A page in another
 * router, such as the public workflow demo or a journey harness, gets the
 * question of the browser only.
 */
export function LeaveGuard(props: LeaveGuardProps): React.ReactNode {
  const unsaved = React.useRef(props.unsaved);
  React.useLayoutEffect(() => {
    unsaved.current = props.unsaved;
  });
  React.useEffect(askBeforeUnload.bind(null, unsaved), []);
  React.useEffect(guardChanges.bind(null, props.page, unsaved), [props.page]);
  const dataRouter = React.useContext(UNSAFE_DataRouterContext) !== null;
  return dataRouter ? <LinkGuard {...props} /> : null;
}

function guardChanges(
  page: PortalPage,
  unsaved: UnsavedChanges["unsaved"],
): () => void {
  const changes: UnsavedChanges = { page, unsaved };
  guarded.add(changes);
  return () => void guarded.delete(changes);
}

/** Holds a link to another page address and asks first. */
function LinkGuard(props: LeaveGuardProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const blocker = useBlocker(leavesPage.bind(null, props.page, props.unsaved));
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
  page: PortalPage,
  unsaved: () => boolean,
  move: Parameters<BlockerFunction>[0],
): boolean {
  const from = pageAddress(move.currentLocation);
  const to = pageAddress(move.nextLocation);
  return (
    !agreedToLeave &&
    shows(from.pathname, page) &&
    (from.pathname !== to.pathname || from.search !== to.search) &&
    unsaved()
  );
}

function shows(pathname: string, page: PortalPage): boolean {
  const route = readPortalRoute(pathname);
  return route.kind === "workspace" && route.destination.page === page;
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
