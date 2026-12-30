import React from "react";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import { CenterDialog } from "./side-drawer";

type ConfirmDialogProps = {
  readonly open: boolean;
  readonly question: string;
  readonly consequence: string;
  readonly facts?: readonly (readonly [label: string, value: string])[];
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly busy: boolean;
  readonly error?: string | null;
  readonly onConfirm: () => void;
  readonly close: () => void;
};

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
