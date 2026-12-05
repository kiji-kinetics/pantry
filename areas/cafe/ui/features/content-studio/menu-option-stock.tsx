// The stock effect of an option in the Items sheet (Plan 108 phase 3), flat
// as D5 asks: under each option row, one row for each stock change, with the
// kind, the stock item, the quantity in the item's unit and Remove, then
// "Add stock change". An option that has no stock effect in the draft yet
// keeps the live one, and says so.
import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import {
  MENU_OPTION_STOCK_LIMIT,
  MENU_STOCK_UNITS,
  parseStockQuantity,
  stockQuantityText,
  type MenuOption,
  type MenuOptionGroup,
  type MenuOptionStockChange,
  type MenuStockUnit,
} from "@kiji-kinetics/menu-draft-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { MenuDraftClient } from "./menu-client";

/** A stock item that a stock change can name, in its base unit. */
export type MenuStockItem = Readonly<{
  id: string;
  name: string;
  unit: MenuStockUnit;
}>;

type StockKind = MenuOptionStockChange["kind"];

const MESSAGES = defineMessages({
  en: {
    asPublished: "Stock as published",
    usesMore: "Uses more",
    usesLess: "Uses less",
    kindOf: (option: string) => `Stock change of ${option}`,
    itemOf: (option: string) => `Stock item of ${option}`,
    quantityOf: (item: string) => `Quantity of ${item}`,
    remove: "Remove",
    removeChange: (item: string) => `Remove the stock change of ${item}`,
    addChange: "Add stock change",
    addChangeTo: (option: string) => `Add a stock change to ${option}`,
    units: {
      each: "each",
      gram: "g",
      kilogram: "kg",
      milliliter: "ml",
      liter: "L",
    },
  },
  ja: {
    asPublished: "在庫は公開中のまま",
    usesMore: "多く使う",
    usesLess: "少なく使う",
    kindOf: (option) => `「${option}」の在庫の増減`,
    itemOf: (option) => `「${option}」の在庫品目`,
    quantityOf: (item) => `「${item}」の量`,
    remove: "外す",
    removeChange: (item) => `「${item}」の在庫の増減を外す`,
    addChange: "在庫の増減を追加",
    addChangeTo: (option) => `「${option}」に在庫の増減を追加`,
    units: {
      each: "個",
      gram: "g",
      kilogram: "kg",
      milliliter: "ml",
      liter: "L",
    },
  },
});

type Client = React.RefObject<MenuDraftClient | null>;

/** The stock items of the menu publication read; a broken record is left out. */
export function parseMenuStockItems(value: unknown): readonly MenuStockItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) =>
    isRecord(item) &&
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    MENU_STOCK_UNITS.some((unit) => unit === item.unit)
      ? [{ id: item.id, name: item.name, unit: item.unit as MenuStockUnit }]
      : [],
  );
}

/** The stock rows of one option, then its add row. */
export function MenuOptionStockRows(
  props: Readonly<{
    group: MenuOptionGroup;
    option: MenuOption;
    stockItems: readonly MenuStockItem[];
    readOnly: boolean;
    client: Client;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { group, option, stockItems, client } = props;
  const stock = option.stock;
  const write = (next: readonly MenuOptionStockChange[]): void =>
    client.current?.setOptionStock(group.id, option.id, next);
  const next = nextStockChange(stock ?? [], stockItems);
  const add = (): void => {
    if (next !== null) write([...(stock ?? []), next]);
  };
  return (
    <>
      {stock === undefined ? (
        <li className="menu-option-stock-row" data-option-stock="as_published">
          <span className="menu-option-stock-note">{messages.asPublished}</span>
        </li>
      ) : (
        stock.map((change, index) => (
          <MenuOptionStockRow
            key={`${change.kind}:${change.inventoryItemId}`}
            option={option}
            change={change}
            stockItems={stockItems}
            readOnly={props.readOnly}
            onChange={(next) =>
              write(stock.map((current, at) => (at === index ? next : current)))
            }
            onRemove={() => write(stock.filter((_, at) => at !== index))}
          />
        ))
      )}
      <li className="menu-option-stock-add-row">
        <Button
          variant="link"
          aria-label={messages.addChangeTo(option.name)}
          disabled={
            props.readOnly ||
            next === null ||
            (stock?.length ?? 0) >= MENU_OPTION_STOCK_LIMIT
          }
          onClick={add}
        >
          {messages.addChange}
        </Button>
      </li>
    </>
  );
}

/**
 * The first new stock change that the draft accepts: the first stock item
 * that the option does not use more of yet, else the first that it does not
 * use less of. The draft refuses two changes of the same kind and item.
 * Null when every pair is taken or the shop has no stock item.
 */
function nextStockChange(
  stock: readonly MenuOptionStockChange[],
  stockItems: readonly MenuStockItem[],
): MenuOptionStockChange | null {
  for (const kind of ["add", "reduce"] as const)
    for (const item of stockItems)
      if (
        !stock.some(
          (change) =>
            change.kind === kind && change.inventoryItemId === item.id,
        )
      )
        return {
          kind,
          inventoryItemId: item.id,
          quantity: { amount: 1, scale: 0, unit: item.unit },
        };
  return null;
}

function MenuOptionStockRow(
  props: Readonly<{
    option: MenuOption;
    change: MenuOptionStockChange;
    stockItems: readonly MenuStockItem[];
    readOnly: boolean;
    onChange: (change: MenuOptionStockChange) => void;
    onRemove: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { change, option } = props;
  const kinds: readonly Readonly<{ value: StockKind; label: string }>[] = [
    { value: "add", label: messages.usesMore },
    { value: "reduce", label: messages.usesLess },
  ];
  // An item that the shop no longer has stays visible by its id.
  const known = props.stockItems.find(
    (item) => item.id === change.inventoryItemId,
  );
  const items = [
    ...props.stockItems.map((item) => ({ value: item.id, label: item.name })),
    ...(known === undefined
      ? [{ value: change.inventoryItemId, label: change.inventoryItemId }]
      : []),
  ];
  const itemName = known?.name ?? change.inventoryItemId;
  return (
    <li
      className="menu-option-stock-row"
      data-stock-kind={change.kind}
      data-inventory-item-id={change.inventoryItemId}
    >
      <Select.Root<StockKind>
        items={kinds}
        value={change.kind}
        disabled={props.readOnly}
        onValueChange={(kind) => {
          if (kind !== null) props.onChange({ ...change, kind });
        }}
      >
        <Select.Trigger size="sm" aria-label={messages.kindOf(option.name)}>
          <Select.Value />
        </Select.Trigger>
        <Select.ItemsPopup items={kinds} />
      </Select.Root>
      <Select.Root<string>
        items={items}
        value={change.inventoryItemId}
        disabled={props.readOnly}
        onValueChange={(id) => {
          const item = props.stockItems.find(
            (candidate) => candidate.id === id,
          );
          // The quantity keeps its number and takes the new item's unit.
          if (item !== undefined)
            props.onChange({
              ...change,
              inventoryItemId: item.id,
              quantity: { ...change.quantity, unit: item.unit },
            });
        }}
      >
        <Select.Trigger size="sm" aria-label={messages.itemOf(option.name)}>
          <Select.Value />
        </Select.Trigger>
        <Select.ItemsPopup items={items} />
      </Select.Root>
      <label className="menu-option-number">
        <StockQuantity
          change={change}
          readOnly={props.readOnly}
          label={messages.quantityOf(itemName)}
          onCommit={(quantity) => props.onChange({ ...change, quantity })}
        />
        <span>{messages.units[change.quantity.unit]}</span>
      </label>
      <Button
        variant="secondary"
        aria-label={messages.removeChange(itemName)}
        disabled={props.readOnly}
        onClick={props.onRemove}
      >
        {messages.remove}
      </Button>
    </li>
  );
}

/**
 * A decimal quantity in the item's unit, such as "210" or "0.5". The field
 * holds what the person types; a valid quantity goes to the draft at once.
 */
function StockQuantity(
  props: Readonly<{
    change: MenuOptionStockChange;
    readOnly: boolean;
    label: string;
    onCommit: (quantity: MenuOptionStockChange["quantity"]) => void;
  }>,
): React.ReactNode {
  const [text, setText] = React.useState<string | null>(null);
  const current = stockQuantityText(props.change.quantity);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={props.label}
      value={text ?? current}
      readOnly={props.readOnly}
      onBlur={() => setText(null)}
      onChange={(event) => {
        const typed = event.currentTarget.value;
        setText(typed);
        const quantity = parseStockQuantity(typed, props.change.quantity.unit);
        if (quantity !== null && stockQuantityText(quantity) !== current)
          props.onCommit(quantity);
      }}
    />
  );
}
