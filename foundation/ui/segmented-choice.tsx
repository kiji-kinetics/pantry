import React from "react";
import "./segmented-choice.css";

export function SegmentedChoice<Value extends string>(props: {
  readonly label: string;
  readonly options: readonly Readonly<{
    value: Value;
    label: string;
    lang?: string;
    icon?: React.ReactNode;
  }>[];
  readonly value: Value | null;
  readonly size?: "sm";
  readonly disabled?: boolean;
  readonly onChange: (value: Value) => void;
}): React.ReactNode {
  const name = React.useId();
  return (
    <fieldset
      className="pantry-segmented"
      data-size={props.size}
      disabled={props.disabled}
    >
      <legend className="visually-hidden">{props.label}</legend>
      {props.options.map((option) => (
        <label
          key={option.value}
          className="pantry-segmented-option"
          lang={option.lang}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === props.value}
            onChange={props.onChange.bind(null, option.value)}
          />
          {option.icon === undefined ? (
            option.label
          ) : (
            <>
              {option.icon}
              <span className="visually-hidden">{option.label}</span>
            </>
          )}
        </label>
      ))}
    </fieldset>
  );
}
