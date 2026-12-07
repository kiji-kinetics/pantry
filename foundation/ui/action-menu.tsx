import React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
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

/**
 * A dropdown of actions, grouped in optional labelled sections. One highlight
 * glides between items; choosing an item runs it at once, blinks its highlight
 * and fades the menu out.
 */
export function ActionMenu(props: ActionMenuProps): React.ReactNode {
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [container, setContainer] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(
    findMenuContainer.bind(null, trigger, setContainer),
    [],
  );
  return (
    <Menu.Root onOpenChange={props.onOpenChange}>
      <Menu.Trigger asChild ref={trigger}>
        {props.trigger}
      </Menu.Trigger>
      <Menu.Portal container={container}>
        <ActionMenuContent
          className={props.className}
          aria-label={props.label}
          side={props.side ?? "bottom"}
          align={props.align ?? "start"}
          sideOffset={props.side === "top" ? 8 : 6}
        >
          {props.sections.map(renderSection)}
        </ActionMenuContent>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * The popup of an action menu: the menu style and the gliding highlight. A
 * menu that renders its own Radix items puts it in its `Menu.Portal`.
 */
export function ActionMenuContent({
  className,
  children,
  sideOffset = 6,
  collisionPadding = 12,
  ...props
}: Menu.DropdownMenuContentProps): React.ReactNode {
  return (
    <Menu.Content
      {...props}
      className={
        className === undefined ? "action-menu" : `action-menu ${className}`
      }
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
    >
      <GlideHighlight target="[data-highlighted]" />
      {children}
    </Menu.Content>
  );
}

function findMenuContainer(
  trigger: React.RefObject<HTMLButtonElement | null>,
  setContainer: React.Dispatch<React.SetStateAction<HTMLElement | null>>,
): void {
  setContainer(trigger.current?.closest("dialog") ?? null);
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
        <Menu.Label className="action-menu-heading">{section.label}</Menu.Label>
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
      className="action-menu-item"
      data-tone={item.tone ?? "neutral"}
      disabled={item.disabled ?? false}
      onSelect={item.onSelect}
    >
      <span className="action-menu-check" aria-hidden="true">
        <Menu.ItemIndicator>
          <Check size={16} />
        </Menu.ItemIndicator>
      </span>
      {itemBody(item)}
    </Menu.RadioItem>
  );
}

function renderItem(item: ActionMenuItem): React.ReactNode {
  return (
    <Menu.Item
      key={item.id}
      className="action-menu-item"
      data-tone={item.tone ?? "neutral"}
      disabled={item.disabled ?? false}
      onSelect={item.onSelect}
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
