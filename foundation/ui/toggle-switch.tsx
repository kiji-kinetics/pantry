import React from "react";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import "./toggle-switch.css";

type SwitchProps = Readonly<{
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-label"?: string;
  busy?: boolean;
}>;

export function Switch(props: SwitchProps): React.ReactNode {
  return (
    <BaseSwitch.Root
      className="pantry-toggle-switch"
      checked={props.checked}
      onCheckedChange={(checked) => props.onCheckedChange(checked)}
      disabled={props.disabled === true || props.busy === true}
      aria-labelledby={props["aria-labelledby"]}
      aria-describedby={props["aria-describedby"]}
      aria-label={props["aria-label"]}
      aria-busy={props.busy === true ? true : undefined}
      data-busy={props.busy === true ? "" : undefined}
    >
      <BaseSwitch.Thumb className="pantry-toggle-switch-thumb" />
    </BaseSwitch.Root>
  );
}
