import React from "react";
import { X } from "lucide-react";
import { COMMON_MESSAGES } from "./common-messages";
import {
  cancelDialog,
  isBackdropClick,
  useHeldWhileClosed,
  useSyncedDialog,
} from "./dialog";
import { useMessages } from "./language";
import "./side-drawer.css";

export type SideDrawerProps = {
  readonly open: boolean;
  readonly title: React.ReactNode;
  readonly close: () => void;
  /** Rendered while the drawer is open and during its exit. Wrap plain
   * content in `.side-drawer-body`; a form that scrolls its own fields may
   * skip it. */
  readonly children?: React.ReactNode;
  /** The main action, pinned to the bottom edge. */
  readonly footer?: React.ReactNode;
  readonly className?: string;
  /** For a caller that queries inside the drawer, such as focusing the first
   * invalid field after a refused save. */
  readonly dialogRef?: React.RefObject<HTMLDialogElement | null>;
};

/**
 * A full-height panel that opens from the inline end. It is a modal
 * `<dialog>`: Escape and a click on the backdrop call `close`, and focus goes
 * back to the control that opened it. On a phone it fills the screen. It
 * slides out with what it showed when it closes.
 */
export function SideDrawer(props: SideDrawerProps): React.ReactNode {
  return <ModalPanel {...props} placement="side" />;
}

/**
 * The same panel in the middle of the window, for a short task with a clear
 * end: a form of a few fields, or a question before an action that has no
 * way back. It fades with the other modals and follows the size of its
 * content. On a phone it takes the width of the screen.
 */
export function CenterDialog(props: SideDrawerProps): React.ReactNode {
  return <ModalPanel {...props} placement="center" />;
}

function ModalPanel(
  props: SideDrawerProps & { readonly placement: "side" | "center" },
): React.ReactNode {
  const ownRef = React.useRef<HTMLDialogElement>(null);
  const dialog = props.dialogRef ?? ownRef;
  const backdropPress = React.useRef(false);
  const headingId = React.useId();
  const common = useMessages(COMMON_MESSAGES);
  const present = useSyncedDialog(dialog, props.open);
  const shown = useHeldWhileClosed(props, props.open);
  return (
    <dialog
      ref={dialog}
      className={`${props.placement === "side" ? "side-drawer" : "center-dialog"} ${props.className ?? ""}`}
      // A drawer slides in from its edge instead of the modal fade.
      data-own-motion={props.placement === "side" ? "" : undefined}
      aria-labelledby={headingId}
      onPointerDown={(event) => {
        backdropPress.current = isBackdropClick(event);
      }}
      onClick={(event) => {
        const startedOnBackdrop = backdropPress.current;
        backdropPress.current = false;
        if (event.detail > 0 && !startedOnBackdrop) return;
        if (isBackdropClick(event)) props.close();
      }}
      onCancel={cancelDialog.bind(null, props.close)}
    >
      {present ? (
        <>
          <header className="side-drawer-header">
            <h2 id={headingId}>{shown.title}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label={common.close}
              onClick={props.close}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          {shown.children}
          {shown.footer === undefined ? null : (
            <footer className="side-drawer-footer">{shown.footer}</footer>
          )}
        </>
      ) : null}
    </dialog>
  );
}
