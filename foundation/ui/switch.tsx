import React from "react";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { withClass } from "./class-name";
import "./switch.css";

export type SwitchProps = BaseSwitch.Root.Props &
  React.RefAttributes<HTMLElement>;

export function Switch({ className, ...props }: SwitchProps): React.ReactNode {
  return (
    <BaseSwitch.Root
      className={withClass("pantry-switch", className)}
      {...props}
    >
      <BaseSwitch.Thumb className="pantry-switch-thumb" />
    </BaseSwitch.Root>
  );
}
