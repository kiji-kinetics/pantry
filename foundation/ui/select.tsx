import React from "react";
import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Select as BaseSelect } from "@base-ui/react/select";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Search as SearchIcon,
} from "lucide-react";
import { withClass } from "./class-name";
import { COMMON_MESSAGES } from "./common-messages";
import {
  DialogContainer,
  useDialogContainer,
  useDialogTrigger,
} from "./dialog-container";
import { useMessages } from "./language";
import "./select.css";

const SelectName = React.createContext<string | undefined>(undefined);

function Root<Value, Multiple extends boolean | undefined = false>(
  props: BaseSelect.Root.Props<Value, Multiple>,
): React.ReactNode {
  return (
    <SelectName.Provider value={props.name}>
      <DialogContainer>
        <BaseSelect.Root {...props} />
      </DialogContainer>
    </SelectName.Provider>
  );
}

function Trigger({
  className,
  size = "default",
  variant = "default",
  children,
  ref,
  render = renderTrigger,
  ...props
}: BaseSelect.Trigger.Props & {
  readonly size?: "sm" | "default";
  readonly variant?: "default" | "ghost" | "swatch";
}): React.ReactNode {
  const name = React.useContext(SelectName);
  return (
    <BaseSelect.Trigger
      data-size={size}
      data-variant={variant}
      data-name={name}
      className={withClass("pantry-select-trigger", className)}
      ref={useDialogTrigger(ref)}
      render={render}
      {...props}
    >
      {children}
      <BaseSelect.Icon className="pantry-select-icon">
        <ChevronDown aria-hidden="true" />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

function renderTrigger(
  props: React.ComponentPropsWithRef<"button">,
  state: BaseSelect.Trigger.State,
): React.ReactElement {
  return <button {...props} data-value={valueText(state.value)} />;
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(String).join(",");
  return String(value);
}

function Value({
  className,
  ...props
}: BaseSelect.Value.Props): React.ReactNode {
  return (
    <BaseSelect.Value
      className={withClass("pantry-select-value", className)}
      {...props}
    />
  );
}

function Popup({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  alignItemWithTrigger = true,
  ...props
}: BaseSelect.Popup.Props &
  Pick<
    BaseSelect.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
  >): React.ReactNode {
  return (
    <BaseSelect.Portal container={useDialogContainer()}>
      <BaseSelect.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        collisionPadding={12}
        className="pantry-select-positioner"
      >
        <BaseSelect.Popup
          data-align-trigger={alignItemWithTrigger}
          className={withClass("pantry-select-popup", className)}
          {...props}
        >
          <BaseSelect.ScrollUpArrow className="pantry-select-scroll pantry-select-scroll-up">
            <ChevronUp aria-hidden="true" />
          </BaseSelect.ScrollUpArrow>
          <BaseSelect.List className="pantry-select-list">
            {children}
          </BaseSelect.List>
          <BaseSelect.ScrollDownArrow className="pantry-select-scroll pantry-select-scroll-down">
            <ChevronDown aria-hidden="true" />
          </BaseSelect.ScrollDownArrow>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

function Item({
  className,
  children,
  ...props
}: BaseSelect.Item.Props): React.ReactNode {
  return (
    <BaseSelect.Item
      data-value={typeof props.value === "string" ? props.value : undefined}
      className={withClass("pantry-select-item", className)}
      {...props}
    >
      <BaseSelect.ItemText className="pantry-select-item-text">
        {children}
      </BaseSelect.ItemText>
      <BaseSelect.ItemIndicator
        className="pantry-select-item-indicator"
        render={<span />}
      >
        <Check aria-hidden="true" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

function ItemsPopup(
  props: Readonly<{
    items: readonly Readonly<{ value: string; label: React.ReactNode }>[];
  }>,
): React.ReactNode {
  return (
    <Popup>
      {props.items.map((item) => (
        <Item key={item.value} value={item.value}>
          {item.label}
        </Item>
      ))}
    </Popup>
  );
}

function Group({
  className,
  ...props
}: BaseSelect.Group.Props): React.ReactNode {
  return (
    <BaseSelect.Group
      className={withClass("pantry-select-group", className)}
      {...props}
    />
  );
}

function GroupLabel({
  className,
  ...props
}: BaseSelect.GroupLabel.Props): React.ReactNode {
  return (
    <BaseSelect.GroupLabel
      className={withClass("pantry-select-group-label", className)}
      {...props}
    />
  );
}

function Separator({
  className,
  ...props
}: BaseSelect.Separator.Props): React.ReactNode {
  return (
    <BaseSelect.Separator
      className={withClass("pantry-select-separator", className)}
      {...props}
    />
  );
}

type SearchItem = Readonly<{
  value: string;
  label: string;
  disabled?: boolean;
}>;

function Search({
  items,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  className,
  size = "default",
  variant = "default",
  disabled,
  id,
  name,
  invalid,
  footer,
  "aria-label": label,
  "aria-describedby": describedBy,
  cell,
}: Readonly<{
  items: readonly SearchItem[];
  value?: string | null;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyLabel: string;
  className?: string;
  size?: "sm" | "default";
  variant?: "default" | "ghost";
  disabled?: boolean;
  id?: string;
  name?: string;
  invalid?: boolean;
  footer?: React.ReactNode;
  "aria-label"?: string;
  "aria-describedby"?: string;
  cell?: Readonly<{
    row: number;
    column: string;
    onKeyDown: NonNullable<BaseCombobox.Trigger.Props["onKeyDown"]>;
  }>;
}>): React.ReactNode {
  const [container, setContainer] = React.useState<HTMLElement | null>(null);
  const [own, setOwn] = React.useState<string | null>(defaultValue ?? null);
  const unavailable = useMessages(COMMON_MESSAGES).unavailable;
  const current = value === undefined ? own : value;
  const chosen = items.find((item) => item.value === current) ?? null;
  return (
    <BaseCombobox.Root
      items={items}
      value={chosen}
      name={name}
      disabled={disabled}
      autoHighlight
      onValueChange={(next) => {
        if (next === null) return;
        setOwn(next.value);
        onValueChange?.(next.value);
      }}
    >
      <BaseCombobox.Trigger
        id={id}
        data-size={size}
        data-variant={variant}
        data-value={current ?? ""}
        aria-label={label}
        aria-invalid={invalid === true ? true : undefined}
        aria-describedby={describedBy}
        data-sheet-row={cell?.row}
        data-sheet-col={cell?.column}
        onKeyDown={cell?.onKeyDown}
        className={withClass("pantry-select-trigger", className)}
        ref={(node) => setContainer(node?.closest("dialog") ?? null)}
      >
        <span
          className="pantry-select-value"
          data-placeholder={chosen === null ? "" : undefined}
        >
          {chosen?.label ?? placeholder}
        </span>
        <BaseCombobox.Icon className="pantry-select-icon">
          <ChevronDown aria-hidden="true" />
        </BaseCombobox.Icon>
      </BaseCombobox.Trigger>
      <BaseCombobox.Portal container={container ?? undefined}>
        <BaseCombobox.Positioner
          side="bottom"
          sideOffset={4}
          align="start"
          collisionPadding={12}
          className="pantry-select-positioner"
        >
          <BaseCombobox.Popup
            aria-label={label ?? placeholder}
            className="pantry-select-popup pantry-select-search-popup"
          >
            <label className="pantry-select-search">
              <SearchIcon aria-hidden="true" />
              <BaseCombobox.Input
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
              />
            </label>
            <BaseCombobox.Empty className="pantry-select-empty">
              {emptyLabel}
            </BaseCombobox.Empty>
            <BaseCombobox.List className="pantry-select-list">
              {(item: SearchItem) => (
                <BaseCombobox.Item
                  key={item.value}
                  value={item}
                  disabled={item.disabled === true}
                  data-value={item.value}
                  className="pantry-select-item"
                >
                  <span className="pantry-select-item-text">{item.label}</span>
                  {item.disabled === true ? (
                    <small className="pantry-select-item-note">
                      {unavailable}
                    </small>
                  ) : null}
                  <BaseCombobox.ItemIndicator
                    className="pantry-select-item-indicator"
                    render={<span />}
                  >
                    <Check aria-hidden="true" />
                  </BaseCombobox.ItemIndicator>
                </BaseCombobox.Item>
              )}
            </BaseCombobox.List>
            {footer === undefined ? null : (
              <div className="pantry-select-footer">{footer}</div>
            )}
          </BaseCombobox.Popup>
        </BaseCombobox.Positioner>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  );
}

export const Select = {
  Root,
  Trigger,
  Value,
  Popup,
  ItemsPopup,
  Search,
  Item,
  Group,
  GroupLabel,
  Separator,
} as const;
