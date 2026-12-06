import React from "react";
import type { Blocker } from "react-router";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { syncDialog, cancelDialog } from "@kiji-kinetics/ui/dialog";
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

export function DraftLeaveDialog(
  props: Readonly<{
    blocker: VariantBy<Blocker, "state", "blocked">;
    /** The question in the person's language, such as "Leave this recipe?". */
    title: string;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(syncDialog.bind(null, ref, true), []);
  return (
    <dialog
      ref={ref}
      className="access35-dialog"
      aria-labelledby="draft-leave-title"
      onCancel={cancelDialog.bind(null, props.blocker.reset)}
    >
      <h2 id="draft-leave-title">{props.title}</h2>
      <p>{messages.changesMayBeLost}</p>
      <div className="access35-dialog-actions">
        <button type="button" autoFocus onClick={props.blocker.reset}>
          {messages.keepEditing}
        </button>
        <button type="button" onClick={props.blocker.proceed}>
          {messages.leavePage}
        </button>
      </div>
    </dialog>
  );
}
