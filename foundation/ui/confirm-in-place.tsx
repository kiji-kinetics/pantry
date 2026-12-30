import React from "react";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import "./confirm-in-place.css";

export type ConfirmInPlaceProps = {
  readonly label: string;
  readonly question: string;
  readonly consequence: string;
  readonly confirmLabel: string;
  readonly variant?: "danger" | "primary" | "secondary";
  readonly labelVariant?: "danger" | "primary" | "secondary";
  readonly busy: boolean;
  readonly onConfirm: (
    event: React.MouseEvent<HTMLButtonElement>,
  ) => void | Promise<void>;
  readonly data?: Readonly<Record<string, string>>;
  readonly confirming?: boolean;
  readonly onCancel?: () => void;
};

export function ConfirmInPlace(props: ConfirmInPlaceProps): React.ReactNode {
  const [asked, setAsked] = React.useState(false);
  const common = useMessages(COMMON_MESSAGES);
  const variant = props.variant ?? "danger";
  const controlled = props.confirming !== undefined;
  const confirming = controlled ? props.confirming === true : asked;
  const setConfirming = (value: boolean): void => {
    if (controlled) {
      if (!value) props.onCancel?.();
    } else setAsked(value);
  };
  if (!confirming) {
    if (controlled) return null;
    return (
      <Button
        variant={props.labelVariant ?? variant}
        disabled={props.busy}
        onClick={setFlag.bind(null, setConfirming, true)}
      >
        {props.label}
      </Button>
    );
  }
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(props.data ?? {}))
    attributes[`data-${key}`] = value;
  return (
    <div className="pantry-confirm" role="group" aria-label={props.question}>
      <p className="pantry-confirm-copy">
        <strong>{props.question}</strong> {props.consequence}
      </p>
      <Button
        variant={variant === "secondary" ? "primary" : variant}
        {...attributes}
        disabled={props.busy}
        onClick={runConfirmed.bind(null, props.onConfirm)}
      >
        {props.confirmLabel}
      </Button>
      <Button
        variant="secondary"
        disabled={props.busy}
        onClick={setFlag.bind(null, setConfirming, false)}
      >
        {common.cancel}
      </Button>
    </div>
  );
}

function setFlag(set: (value: boolean) => void, value: boolean): void {
  set(value);
}

function runConfirmed(
  action: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<void>,
  event: React.MouseEvent<HTMLButtonElement>,
): void {
  void action(event);
}
