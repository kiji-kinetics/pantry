import React from "react";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import { CenterDialog } from "./side-drawer";

type ConfirmDialogProps = {
  readonly open: boolean;
  /** The question, for example "Close April 2026?". */
  readonly question: string;
  /** What changes, and that it has no way back. */
  readonly consequence: string;
  /** The last numbers of what the action settles, as label and value. */
  readonly facts?: readonly (readonly [label: string, value: string])[];
  /** The button that runs the action, for example "Close the month". */
  readonly confirmLabel: string;
  /** The button that keeps things as they are; by default "Cancel". */
  readonly cancelLabel?: string;
  readonly busy: boolean;
  /** The words of a refused action; the dialog stays open with them. */
  readonly error?: string | null;
  readonly onConfirm: () => void;
  readonly close: () => void;
};

/**
 * The question before an action that has no way back, such as the close of
 * a month, in a dialog with the last numbers of what it settles. Use
 * `ConfirmInPlace` for an action that a person can undo.
 */
export function ConfirmDialog(props: ConfirmDialogProps): React.ReactNode {
  const common = useMessages(COMMON_MESSAGES);
  const facts = props.facts ?? [];
  return (
    <CenterDialog
      open={props.open}
      title={props.question}
      close={props.close}
      className="confirm-dialog"
      footer={
        <>
          <Button
            variant="secondary"
            disabled={props.busy}
            onClick={props.close}
          >
            {props.cancelLabel ?? common.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={props.busy}
            onClick={props.onConfirm}
          >
            {props.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="side-drawer-body">
        <p className="confirm-dialog-consequence">{props.consequence}</p>
        {facts.length === 0 ? null : (
          <dl className="confirm-dialog-facts">
            {facts.map(([label, value]) => (
              <React.Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </React.Fragment>
            ))}
          </dl>
        )}
        {props.error === undefined || props.error === null ? null : (
          <p className="error-text" role="alert">
            {props.error}
          </p>
        )}
      </div>
    </CenterDialog>
  );
}
