import React from "react";
import type { Blocker } from "react-router";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  cancelDialog,
  closeDialogThen,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import { useMessages } from "@kiji-kinetics/ui/language";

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
 * Asks before the person leaves a page with a draft. "Keep editing" and
 * Escape play the exit and then reset the blocker, which removes the dialog;
 * "Leave" goes on to the next page at once.
 */
export function DraftLeaveDialog(
  props: Readonly<{
    blocker: VariantBy<Blocker, "state", "blocked">;
    /** The question in the person's language, such as "Leave this recipe?". */
    title: string;
    /** What leaving loses; by default, that unsaved changes may be lost. */
    detail?: string;
    /** The leave button; by default "Leave page". */
    leaveLabel?: string;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const ref = React.useRef<HTMLDialogElement>(null);
  const id = React.useId();
  React.useLayoutEffect(openDraftLeaveDialog.bind(null, ref), []);
  const stay = closeDialogThen(ref, props.blocker.reset);
  return (
    <dialog
      ref={ref}
      className="access35-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-detail`}
      onCancel={cancelDialog.bind(null, stay)}
    >
      <h2 id={`${id}-title`}>{props.title}</h2>
      <p id={`${id}-detail`}>{props.detail ?? messages.changesMayBeLost}</p>
      <div className="access35-dialog-actions">
        <button type="button" autoFocus onClick={stay}>
          {messages.keepEditing}
        </button>
        <button type="button" onClick={props.blocker.proceed}>
          {props.leaveLabel ?? messages.leavePage}
        </button>
      </div>
    </dialog>
  );
}

/** Opens the dialog; the page that leaves removes it, and it closes then. */
function openDraftLeaveDialog(
  ref: React.RefObject<HTMLDialogElement | null>,
): () => void {
  syncDialog(ref, true);
  return syncDialog.bind(null, ref, false);
}
