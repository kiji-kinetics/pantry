import React from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { withClass } from "./class-name";
import {
  DialogContainer,
  useDialogContainer,
  useDialogTrigger,
} from "./dialog-container";
import "./popover.css";

function Root<Payload = unknown>(
  props: BasePopover.Root.Props<Payload>,
): React.ReactNode {
  return (
    <DialogContainer>
      <BasePopover.Root {...props} />
    </DialogContainer>
  );
}

function Trigger<Payload = unknown>({
  className,
  ref,
  ...props
}: BasePopover.Trigger.Props<Payload>): React.ReactNode {
  return (
    <BasePopover.Trigger
      className={withClass("pantry-popover-trigger", className)}
      ref={useDialogTrigger(ref)}
      {...props}
    />
  );
}

function Popup({
  className,
  children,
  side = "bottom",
  sideOffset = 6,
  align = "center",
  alignOffset = 0,
  ...props
}: BasePopover.Popup.Props &
  Pick<
    BasePopover.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >): React.ReactNode {
  return (
    <BasePopover.Portal container={useDialogContainer()}>
      <BasePopover.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        collisionPadding={12}
        className="pantry-popover-positioner"
      >
        <BasePopover.Popup
          className={withClass("pantry-popover-popup", className)}
          {...props}
        >
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}

function Title({
  className,
  ...props
}: BasePopover.Title.Props): React.ReactNode {
  return (
    <BasePopover.Title
      className={withClass("pantry-popover-title", className)}
      {...props}
    />
  );
}

function Description({
  className,
  ...props
}: BasePopover.Description.Props): React.ReactNode {
  return (
    <BasePopover.Description
      className={withClass("pantry-popover-description", className)}
      {...props}
    />
  );
}

function Close({
  className,
  ...props
}: BasePopover.Close.Props): React.ReactNode {
  return (
    <BasePopover.Close
      className={withClass("pantry-popover-close", className)}
      {...props}
    />
  );
}

export const Popover = {
  Root,
  Trigger,
  Popup,
  Title,
  Description,
  Close,
} as const;
