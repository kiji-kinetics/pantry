import React from "react";

import { Select } from "./select";

/**
 * A label with one `Select` whose values are a fixed list. The label names
 * the trigger, so the trigger needs no `aria-label`.
 */
export function SelectField(
  props: Readonly<{
    label: string;
    items: readonly Readonly<{ value: string; label: string }>[];
    value: string;
    onChange: (value: string | null) => void;
    className?: string;
  }>,
): React.ReactNode {
  return (
    <label className={props.className}>
      {props.label}
      <Select.Root
        items={props.items}
        value={props.value}
        onValueChange={props.onChange}
      >
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          {props.items.map((item) => (
            <Select.Item key={item.value} value={item.value}>
              {item.label}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
    </label>
  );
}
