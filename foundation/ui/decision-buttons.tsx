import React from "react";

export type DecisionButton = Readonly<{
  label: React.ReactNode;
  className?: string;
  onSelect: () => void | Promise<void>;
  disabled?: boolean;
}>;

export type DecisionRefusalConfirm = Readonly<{
  label: React.ReactNode;
  className?: string;
  keepLabel: React.ReactNode;
  keepClassName?: string;
  groupLabel?: string;
  resetWhenDone?: boolean;
}>;

export type DecisionButtonsProps = Readonly<{
  allow: DecisionButton | null;
  refuse:
    (DecisionButton & Readonly<{ confirm?: DecisionRefusalConfirm }>) | null;
  between?: React.ReactNode;
  disabled: boolean;
  className?: string;
  groupLabel?: string;
}>;

export function DecisionButtons(props: DecisionButtonsProps): React.ReactNode {
  const [confirming, setConfirming] = React.useState(false);
  const confirm = props.refuse?.confirm;

  const refuse = props.refuse;
  const asking = confirming && refuse !== null && confirm !== undefined;
  const buttons = asking ? (
    <>
      <button
        type="button"
        className={confirm.className}
        onClick={() => {
          const done = refuse.onSelect();
          if (confirm.resetWhenDone === true)
            void Promise.resolve(done).finally(() => setConfirming(false));
        }}
        disabled={props.disabled}
      >
        {confirm.label}
      </button>
      <button
        type="button"
        className={confirm.keepClassName}
        onClick={() => setConfirming(false)}
        disabled={props.disabled}
      >
        {confirm.keepLabel}
      </button>
    </>
  ) : (
    <>
      {props.allow === null ? null : (
        <button
          type="button"
          className={props.allow.className}
          onClick={() => void props.allow?.onSelect()}
          disabled={props.disabled || props.allow.disabled === true}
        >
          {props.allow.label}
        </button>
      )}
      {props.between}
      {refuse === null ? null : (
        <button
          type="button"
          className={refuse.className}
          onClick={() => {
            if (refuse.confirm === undefined) void refuse.onSelect();
            else setConfirming(true);
          }}
          disabled={props.disabled || refuse.disabled === true}
        >
          {refuse.label}
        </button>
      )}
    </>
  );
  if (props.className === undefined) return buttons;
  return (
    <div
      className={props.className}
      role={props.groupLabel === undefined ? undefined : "group"}
      aria-label={
        asking ? (confirm.groupLabel ?? props.groupLabel) : props.groupLabel
      }
    >
      {buttons}
    </div>
  );
}
