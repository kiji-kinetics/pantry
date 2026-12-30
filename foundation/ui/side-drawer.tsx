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
  readonly children?: React.ReactNode;
  readonly footer?: React.ReactNode;
  readonly className?: string;
  readonly dialogRef?: React.RefObject<HTMLDialogElement | null>;
};

export function SideDrawer(props: SideDrawerProps): React.ReactNode {
  return <ModalPanel {...props} placement="side" />;
}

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
