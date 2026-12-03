import React from "react";
import { Select } from "@kiji-kinetics/ui/select";
import { commerceOptionLabel } from "./presentation";

// Select choices and parts for the commerce entity plane (route.tsx).

export type CommerceSelectItem = Readonly<{ value: string; label: string }>;

/** The choices of a Select, in order, each with its label. */
export function commerceSelectItems<Value extends string>(
  values: readonly Value[],
  labels: Readonly<Record<Value, string>>,
): readonly CommerceSelectItem[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

export function commerceOptionItem(
  option: Readonly<{ id: string; label: string }>,
): CommerceSelectItem {
  return { value: option.id, label: commerceOptionLabel(option) };
}

/** The trigger and the list of a Select that offers every item. */
export function renderCommerceSelectParts(
  items: readonly CommerceSelectItem[],
): React.ReactNode {
  return (
    <>
      <Select.Trigger>
        <Select.Value />
      </Select.Trigger>
      <Select.Popup>{items.map(renderCommerceSelectItem)}</Select.Popup>
    </>
  );
}

function renderCommerceSelectItem(item: CommerceSelectItem): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}
