import React from "react";
import { Check, Lock } from "lucide-react";

import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { ACCESS_MESSAGES } from "./access-messages";
import { cancelDialog, DialogHeading, syncDialog } from "./dialog-elements";
import "./defaults-dialog.css";

/**
 * Confirms the baseline materializer before it runs, naming exactly what the
 * recommended profile grants and what it deliberately leaves closed.
 */
export function ApplyDefaultsDialog(
  props: Readonly<{
    open: boolean;
    busy: boolean;
    close: () => void;
    apply: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const words = messages.defaults;
  const common = useMessages(COMMON_MESSAGES);
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(syncDialog.bind(null, dialog, props.open), [props.open]);
  return (
    <dialog
      className="access35-dialog"
      ref={dialog}
      aria-labelledby="access35-defaults-dialog-title"
      onCancel={cancelDialog.bind(null, props.close)}
    >
      <form method="dialog" onSubmit={submitDefaults.bind(null, props.apply)}>
        <DialogHeading
          id="access35-defaults-dialog-title"
          title={messages.applyRecommended}
          close={props.close}
        />
        <div className="access35-defaults-groups">
          <section
            className="access35-defaults-on"
            aria-labelledby="access35-defaults-on-title"
          >
            <h3 id="access35-defaults-on-title">{words.turnsOn}</h3>
            <ul>
              <li>
                <Check aria-hidden="true" size={18} />
                <span>{words.ownersRead}</span>
              </li>
              <li>
                <Check aria-hidden="true" size={18} />
                <span>{words.slackKeeps}</span>
              </li>
            </ul>
          </section>
          <section aria-labelledby="access35-defaults-off-title">
            <h3 id="access35-defaults-off-title">{words.staysOff}</h3>
            <ul>
              <li>
                <Lock aria-hidden="true" size={18} />
                <span>{words.providerData}</span>
              </li>
            </ul>
          </section>
        </div>
        <p className="access35-defaults-note">{words.neverRestores}</p>
        <div className="access35-dialog-actions">
          <button
            type="button"
            className="secondary"
            autoFocus
            onClick={props.close}
          >
            {common.cancel}
          </button>
          <button
            type="submit"
            className="connection-primary-action"
            disabled={props.busy}
          >
            {props.busy ? words.applying : messages.applyRecommended}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function submitDefaults(
  apply: () => void,
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  apply();
}
