import React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Check } from "lucide-react";
import { withClass } from "./class-name";
import {
  DialogContainer,
  useDialogContainer,
  useDialogTrigger,
} from "./dialog-container";
import { GlideHighlight } from "./glide-highlight";
import "./action-menu.css";

export type ActionMenuItem = {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly icon?: React.ReactNode;
  /** Display text for a keyboard shortcut; the menu does not bind the key. */
  readonly shortcut?: string;
  readonly tone?: "neutral" | "danger";
  readonly disabled?: boolean;
  readonly onSelect: () => void;
};
export type ActionMenuSection = {
  readonly id: string;
  readonly label?: string;
  /**
   * A section of choices: each item is one choice, its `id` the value. The
   * chosen item has a check, and a screen reader hears a radio item.
   */
  readonly choice?: string;
  readonly items: readonly ActionMenuItem[];
  /** A quiet line under the items, such as the keys of the menu. */
  readonly note?: React.ReactNode;
};
type ActionMenuProps = {
  readonly className?: string;
  /** Accessible name of the menu. */
  readonly label: string;
  /** The one element that opens the menu, usually a button. */
  readonly trigger: React.ReactElement;
  readonly sections: readonly ActionMenuSection[];
  readonly side?: "top" | "right" | "bottom" | "left";
  readonly align?: "start" | "center" | "end";
  /** Runs when the menu opens or closes. */
  readonly onOpenChange?: (open: boolean) => void;
};

function Root<Payload = unknown>(
  props: BaseMenu.Root.Props<Payload>,
): React.ReactNode {
  return (
    <DialogContainer>
      <BaseMenu.Root {...props} />
    </DialogContainer>
  );
}

function Trigger<Payload = unknown>({
  ref,
  ...props
}: BaseMenu.Trigger.Props<Payload>): React.ReactNode {
  return <BaseMenu.Trigger ref={useDialogTrigger(ref)} {...props} />;
}

function Popup({
  className,
  children,
  side = "bottom",
  sideOffset = side === "top" ? 8 : 6,
  align = "start",
  ...props
}: BaseMenu.Popup.Props &
  Pick<
    BaseMenu.Positioner.Props,
    "align" | "side" | "sideOffset"
  >): React.ReactNode {
  return (
    <BaseMenu.Portal container={useDialogContainer()}>
      <BaseMenu.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        collisionPadding={12}
        className="action-menu-positioner"
      >
        <BaseMenu.Popup
          className={withClass("action-menu", className)}
          {...props}
        >
          <GlideHighlight target="[data-highlighted]" />
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

function GroupLabel({
  className,
  ...props
}: BaseMenu.GroupLabel.Props): React.ReactNode {
  return (
    <BaseMenu.GroupLabel
      className={withClass("action-menu-heading", className)}
      {...props}
    />
  );
}

function Item({ className, ...props }: BaseMenu.Item.Props): React.ReactNode {
  return (
    <BaseMenu.Item
      className={withClass("action-menu-item", className)}
      {...props}
    />
  );
}

function LinkItem({
  className,
  ...props
}: BaseMenu.LinkItem.Props): React.ReactNode {
  return (
    <BaseMenu.LinkItem
      className={withClass("action-menu-item", className)}
      closeOnClick
      {...props}
    />
  );
}

function CheckboxItem({
  className,
  children,
  ...props
}: BaseMenu.CheckboxItem.Props): React.ReactNode {
  return (
    <BaseMenu.CheckboxItem
      className={withClass("action-menu-item", className)}
      closeOnClick
      {...props}
    >
      <span className="action-menu-check" aria-hidden="true">
        <BaseMenu.CheckboxItemIndicator>
          <Check size={16} />
        </BaseMenu.CheckboxItemIndicator>
      </span>
      {children}
    </BaseMenu.CheckboxItem>
  );
}

function RadioItem({
  className,
  children,
  ...props
}: BaseMenu.RadioItem.Props): React.ReactNode {
  return (
    <BaseMenu.RadioItem
      className={withClass("action-menu-item", className)}
      closeOnClick
      {...props}
    >
      <span className="action-menu-check" aria-hidden="true">
        <BaseMenu.RadioItemIndicator>
          <Check size={16} />
        </BaseMenu.RadioItemIndicator>
      </span>
      {children}
    </BaseMenu.RadioItem>
  );
}

function Separator({
  className,
  ...props
}: BaseMenu.Separator.Props): React.ReactNode {
  return (
    <BaseMenu.Separator
      className={withClass("action-menu-separator", className)}
      {...props}
    />
  );
}

/**
 * The parts of the Portal menu: the Base UI Menu parts
 * (https://base-ui.com/react/components/menu) with the style and the gliding
 * highlight of `ActionMenu`. Popup adds the Portal and the Positioner. Each
 * item closes the menu when a person chooses it, unless `closeOnClick` is false.
 */
export const Menu = {
  Root,
  Trigger,
  Popup,
  Group: BaseMenu.Group,
  GroupLabel,
  Item,
  LinkItem,
  CheckboxItem,
  RadioGroup: BaseMenu.RadioGroup,
  RadioItem,
  Separator,
} as const;

/**
 * A dropdown of actions, grouped in optional labelled sections. One highlight
 * glides between items; choosing an item runs it at once, blinks its highlight
 * and fades the menu out.
 */
export function ActionMenu(props: ActionMenuProps): React.ReactNode {
  return (
    <Menu.Root onOpenChange={props.onOpenChange}>
      <Menu.Trigger render={props.trigger} />
      <Menu.Popup
        className={props.className}
        aria-label={props.label}
        side={props.side}
        align={props.align}
      >
        {props.sections.map(renderSection)}
      </Menu.Popup>
    </Menu.Root>
  );
}

function renderSection(section: ActionMenuSection): React.ReactNode {
  const choices = section.choice !== undefined;
  return (
    <Menu.Group
      key={section.id}
      className="action-menu-section"
      data-choices={choices ? "" : undefined}
    >
      {section.label === undefined ? null : (
        <Menu.GroupLabel>{section.label}</Menu.GroupLabel>
      )}
      {choices ? (
        <Menu.RadioGroup className="action-menu-items" value={section.choice}>
          {section.items.map(renderChoice)}
        </Menu.RadioGroup>
      ) : (
        <div className="action-menu-items">{section.items.map(renderItem)}</div>
      )}
      {section.note === undefined ? null : (
        <p className="action-menu-note">{section.note}</p>
      )}
    </Menu.Group>
  );
}

function renderChoice(item: ActionMenuItem): React.ReactNode {
  return (
    <Menu.RadioItem
      key={item.id}
      value={item.id}
      data-tone={item.tone ?? "neutral"}
      disabled={item.disabled ?? false}
      onClick={item.onSelect}
    >
      {itemBody(item)}
    </Menu.RadioItem>
  );
}

function renderItem(item: ActionMenuItem): React.ReactNode {
  return (
    <Menu.Item
      key={item.id}
      data-tone={item.tone ?? "neutral"}
      disabled={item.disabled ?? false}
      onClick={item.onSelect}
    >
      {itemBody(item)}
    </Menu.Item>
  );
}

/** The icon, the label, the description and the shortcut of an item. */
function itemBody(item: ActionMenuItem): React.ReactNode {
  return (
    <>
      {item.icon === undefined ? null : (
        <span className="action-menu-icon" aria-hidden="true">
          {item.icon}
        </span>
      )}
      <span className="action-menu-copy">
        <span>{item.label}</span>
        {item.description === undefined ? null : (
          <small>{item.description}</small>
        )}
      </span>
      {item.shortcut === undefined ? null : <kbd>{item.shortcut}</kbd>}
    </>
  );
}
