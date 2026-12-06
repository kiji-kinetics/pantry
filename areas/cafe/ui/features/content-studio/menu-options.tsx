// The options of the menu draft (Plan 108 D5): one flat list after the
// sections. Each group is a row with its name, "Choose up to", "Required" and
// Remove, and its options follow as rows with a name and a price change, each
// with its stock changes under it (phase 3, `menu-option-stock.tsx`). Each
// item row has one Options field. No nested drawer and no expander.
import React from "react";
import { Button, Switch } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import {
  MENU_ITEM_OPTION_GROUP_LIMIT,
  MENU_OPTION_GROUP_LIMIT,
  MENU_OPTION_LIMIT,
  MENU_OPTION_PRICE_LIMIT,
  MENU_TEXT_LIMIT,
  type MenuDraftSnapshot,
  type MenuItem,
  type MenuOption,
  type MenuOptionGroup,
} from "@kiji-kinetics/menu-draft-crdt";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { MenuDraftClient } from "./menu-client";
import { MenuOptionStockRows, type MenuStockItem } from "./menu-option-stock";
import "./menu-options.css";

const MESSAGES = defineMessages({
  en: {
    options: "Options",
    optionsNote:
      "Choices that a guest makes for an item, such as a milk. Guests see a change after you publish.",
    optionGroup: "Option group",
    groupName: (group: string) => `Name of option group ${group}`,
    chooseUpTo: "Choose up to",
    required: "Required",
    remove: "Remove",
    removeGroup: (group: string) => `Remove option group ${group}`,
    optionName: (option: string) => `Name of option ${option}`,
    priceChange: "Price change",
    priceChangeOf: (option: string) => `Price change of ${option}`,
    removeOption: (option: string) => `Remove option ${option}`,
    addOption: "Add option",
    addOptionTo: (group: string) => `Add an option to ${group}`,
    addGroup: "Add option group",
    newGroup: (count: number) => `Option group ${count}`,
    newOption: (count: number) => `Option ${count}`,
    noOptions: "No options yet.",
    itemOptions: (item: string) => `Options of ${item}`,
    none: "No options",
  },
  ja: {
    options: "オプション",
    optionsNote:
      "お客様が商品ごとに選ぶ項目です（ミルクの種類など）。変更は公開後にお客様に表示されます。",
    optionGroup: "オプショングループ",
    groupName: (group) => `オプショングループ「${group}」の名前`,
    chooseUpTo: "最大選択数",
    required: "必須",
    remove: "外す",
    removeGroup: (group) => `オプショングループ「${group}」を外す`,
    optionName: (option) => `オプション「${option}」の名前`,
    priceChange: "追加料金",
    priceChangeOf: (option) => `「${option}」の追加料金`,
    removeOption: (option) => `オプション「${option}」を外す`,
    addOption: "オプションを追加",
    addOptionTo: (group) => `「${group}」にオプションを追加`,
    addGroup: "オプショングループを追加",
    newGroup: (count) => `オプショングループ${count}`,
    newOption: (count) => `オプション${count}`,
    noOptions: "まだオプションがありません。",
    itemOptions: (item) => `${item}のオプション`,
    none: "オプションなし",
  },
});

type Client = React.RefObject<MenuDraftClient | null>;

/** The option groups of the menu and their options, in one flat list. */
export function MenuOptionsPanel(props: Readonly<{
  draft: MenuDraftSnapshot;
  readOnly: boolean;
  client: Client;
  /** The shop's stock items, which a stock change of an option names. */
  stockItems: readonly MenuStockItem[];
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const groups = props.draft.optionGroups ?? [];
  const addGroup = (): void =>
    props.client.current?.addOptionGroup({
      id: newId("option_group"),
      name: messages.newGroup(groups.length + 1),
      order: nextOrder(groups),
      minimum: 0,
      maximum: 1,
    });
  return (
    <section className="menu-options" aria-labelledby="menu-options-heading">
      <div className="menu-options-header">
        <h3 id="menu-options-heading">{messages.options}</h3>
        <p>{messages.optionsNote}</p>
      </div>
      {groups.length === 0 ? (
        <p className="content-studio-menu-empty">{messages.noOptions}</p>
      ) : (
        <ol className="menu-options-list">
          {groups.map((group) => (
            <MenuOptionGroupRows
              key={group.id}
              group={group}
              stockItems={props.stockItems}
              readOnly={props.readOnly}
              client={props.client}
            />
          ))}
        </ol>
      )}
      <Button
        variant="secondary"
        disabled={props.readOnly || groups.length >= MENU_OPTION_GROUP_LIMIT}
        onClick={addGroup}
      >
        {messages.addGroup}
      </Button>
    </section>
  );
}

function MenuOptionGroupRows(props: Readonly<{
  group: MenuOptionGroup;
  stockItems: readonly MenuStockItem[];
  readOnly: boolean;
  client: Client;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { group, client } = props;
  const addOption = (): void =>
    client.current?.addOption(group.id, {
      id: newId("option"),
      name: messages.newOption(group.options.length + 1),
      price: 0,
      order: nextOrder(group.options),
    });
  return (
    <>
      <li className="menu-option-group-row" data-group-id={group.id}>
        <input
          aria-label={messages.groupName(group.name)}
          value={group.name}
          maxLength={MENU_TEXT_LIMIT}
          readOnly={props.readOnly}
          onChange={(event) =>
            client.current?.editOptionGroup(group.id, { name: event.currentTarget.value })
          }
        />
        <label className="menu-option-number">
          <span>{messages.chooseUpTo}</span>
          <DraftNumber
            value={group.maximum}
            minimum={1}
            maximum={MENU_OPTION_LIMIT}
            readOnly={props.readOnly}
            label={messages.chooseUpTo}
            onCommit={(maximum) =>
              client.current?.editOptionGroup(group.id, {
                maximum,
                ...(group.minimum > maximum ? { minimum: maximum } : {}),
              })
            }
          />
        </label>
        <label className="menu-option-required">
          <span>{messages.required}</span>
          <Switch
            checked={group.minimum > 0}
            disabled={props.readOnly}
            onCheckedChange={(required) =>
              client.current?.editOptionGroup(group.id, { minimum: required ? 1 : 0 })
            }
          />
        </label>
        <Button
          variant="secondary"
          aria-label={messages.removeGroup(group.name)}
          disabled={props.readOnly}
          onClick={() => client.current?.deleteOptionGroup(group.id)}
        >
          {messages.remove}
        </Button>
      </li>
      {group.options.map((option) => (
        <React.Fragment key={option.id}>
          <MenuOptionRow
            group={group}
            option={option}
            readOnly={props.readOnly}
            client={client}
          />
          <MenuOptionStockRows
            group={group}
            option={option}
            stockItems={props.stockItems}
            readOnly={props.readOnly}
            client={client}
          />
        </React.Fragment>
      ))}
      <li className="menu-option-add-row">
        <Button
          variant="link"
          aria-label={messages.addOptionTo(group.name)}
          disabled={props.readOnly || group.options.length >= MENU_OPTION_LIMIT}
          onClick={addOption}
        >
          {messages.addOption}
        </Button>
      </li>
    </>
  );
}

function MenuOptionRow(props: Readonly<{
  group: MenuOptionGroup;
  option: MenuOption;
  readOnly: boolean;
  client: Client;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { group, option, client } = props;
  return (
    <li className="menu-option-row" data-option-id={option.id}>
      <input
        aria-label={messages.optionName(option.name)}
        value={option.name}
        maxLength={MENU_TEXT_LIMIT}
        readOnly={props.readOnly}
        onChange={(event) =>
          client.current?.editOption(group.id, option.id, { name: event.currentTarget.value })
        }
      />
      <label className="menu-option-number">
        <span>{messages.priceChange}</span>
        <DraftNumber
          value={option.price}
          minimum={0}
          maximum={MENU_OPTION_PRICE_LIMIT}
          readOnly={props.readOnly}
          label={messages.priceChangeOf(option.name)}
          onCommit={(price) => client.current?.editOption(group.id, option.id, { price })}
        />
      </label>
      <Button
        variant="secondary"
        aria-label={messages.removeOption(option.name)}
        disabled={props.readOnly}
        onClick={() => client.current?.deleteOption(group.id, option.id)}
      >
        {messages.remove}
      </Button>
    </li>
  );
}

/** The Options field of an item row: the item's groups, in order. */
export function MenuItemOptionsField(props: Readonly<{
  item: MenuItem;
  draft: MenuDraftSnapshot;
  readOnly: boolean;
  client: Client;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const groups = props.draft.optionGroups ?? [];
  if (groups.length === 0) return null;
  const items = groups.map((group) => ({ value: group.id, label: group.name }));
  const value = props.item.optionGroupIds ?? [];
  const choose = (next: string[] | null): void => {
    const chosen = next ?? [];
    if (chosen.length > MENU_ITEM_OPTION_GROUP_LIMIT) return;
    // A new choice goes last, so the order is the order of the person's picks.
    const ordered = [
      ...value.filter((id) => chosen.includes(id)),
      ...chosen.filter((id) => !value.includes(id)),
    ];
    props.client.current?.setItemOptionGroups(props.item.id, ordered);
  };
  return (
    <div className="menu-item-options">
      <Select.Root<string, true>
        multiple
        items={items}
        value={[...value]}
        disabled={props.readOnly}
        onValueChange={choose}
      >
        <Select.Trigger size="sm" aria-label={messages.itemOptions(props.item.displayName)}>
          <Select.Value>
            {(chosen: string[]) =>
              chosen.length === 0
                ? messages.none
                : chosen
                    .map((id) => groups.find((group) => group.id === id)?.name ?? id)
                    .join(", ")
            }
          </Select.Value>
        </Select.Trigger>
        <Select.ItemsPopup items={items} />
      </Select.Root>
    </div>
  );
}

/**
 * A whole number that the draft keeps. The field holds what the person
 * types; a valid number goes to the draft at once.
 */
function DraftNumber(props: Readonly<{
  value: number;
  minimum: number;
  maximum: number;
  readOnly: boolean;
  label: string;
  onCommit: (value: number) => void;
}>): React.ReactNode {
  const [text, setText] = React.useState<string | null>(null);
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={props.label}
      min={props.minimum}
      max={props.maximum}
      step={1}
      value={text ?? String(props.value)}
      readOnly={props.readOnly}
      onBlur={() => setText(null)}
      onChange={(event) => {
        const typed = event.currentTarget.value;
        setText(typed);
        const value = Number(typed);
        if (
          typed.trim().length > 0 &&
          Number.isSafeInteger(value) &&
          value >= props.minimum &&
          value <= props.maximum &&
          value !== props.value
        )
          props.onCommit(value);
      }}
    />
  );
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

function nextOrder(records: readonly Readonly<{ order: number }>[]): number {
  return records.reduce((highest, record) => Math.max(highest, record.order + 1), 0);
}
