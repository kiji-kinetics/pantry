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
  page: PortalPage;
  unsaved: () => boolean;
  title: string;
  detail?: string;
  leaveLabel?: string;
}>;

type UnsavedChanges = Readonly<{
  page: PortalPage;
  unsaved: React.RefObject<() => boolean>;
}>;

const guarded = new Set<UnsavedChanges>();

export function leavingLosesChanges(page: PortalPage): boolean {
  return [...guarded].some(
    (changes) => changes.page === page && changes.unsaved.current(),
  );
}

let agreedToLeave = false;

export function leaveAsAgreed(move: () => void): void {
  agreedToLeave = true;
  try {
    move();
  } finally {
    agreedToLeave = false;
  }
}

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

function askBeforeUnload(unsaved: React.RefObject<() => boolean>): () => void {
  const ask = (event: BeforeUnloadEvent): void => {
    if (!unsaved.current()) return;
    event.preventDefault();
    event.returnValue = "";
  };
  window.addEventListener("beforeunload", ask);
  return window.removeEventListener.bind(window, "beforeunload", ask);
}
