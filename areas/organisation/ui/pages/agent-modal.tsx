import React from "react";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import {
  cancelDialog,
  closeDialogNow,
  closeDialogThen,
  isBackdropClick,
  showDialog,
} from "@kiji-kinetics/ui/dialog";
import { useMessages } from "@kiji-kinetics/ui/language";

/**
 * Modal dialog for agent console creation flows, on the shared modal
 * helpers: it moves like every modal. The caller shows it only while it is
 * open, so Escape, the close button and the backdrop play the exit first and
 * then call `close`.
 */
export function AgentModal(props: {
  readonly title: string;
  readonly description: string | null;
  readonly close: () => void;
  readonly children: React.ReactNode;
  readonly footer: React.ReactNode;
  /** A flow with its own look adds a class next to `agent-modal`. */
  readonly className?: string;
}): React.ReactNode {
  const common = useMessages(COMMON_MESSAGES);
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(openAgentModal.bind(null, dialog), []);
  const close = closeDialogThen(dialog, props.close);
  return (
    <dialog
      className={
        props.className === undefined
          ? "agent-modal"
          : `agent-modal ${props.className}`
      }
      aria-label={props.title}
      onCancel={cancelDialog.bind(null, close)}
      onClick={closeAgentModalFromBackdrop.bind(null, close)}
      ref={dialog}
    >
      <div className="agent-modal-panel">
        <div className="agent-modal-header">
          <div>
            <h3>{props.title}</h3>
            {props.description === null ? null : <p>{props.description}</p>}
          </div>
          <button
            type="button"
            className="agent-modal-close"
            aria-label={common.close}
            onClick={close}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="agent-modal-body">{props.children}</div>
        <div className="agent-modal-footer">{props.footer}</div>
      </div>
    </dialog>
  );
}

function openAgentModal(
  dialog: React.RefObject<HTMLDialogElement | null>,
): (() => void) | undefined {
  const element = dialog.current;
  if (element === null) return;
  showDialog(element);
  // A caller that removes the modal at once gets no exit.
  return closeDialogNow.bind(null, element, undefined);
}

function closeAgentModalFromBackdrop(
  close: () => void,
  event: React.MouseEvent<HTMLDialogElement>,
): void {
  if (isBackdropClick(event)) close();
}

function CloseIcon(): React.ReactNode {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="m4 4 8 8M12 4l-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
