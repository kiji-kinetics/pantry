import React from "react";

import { Select } from "./select";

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
