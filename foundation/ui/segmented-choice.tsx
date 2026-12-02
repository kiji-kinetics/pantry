import React from "react";
import "./segmented-choice.css";

/**
 * One choice of two to four short options, as a segmented pill of native
 * radios. Use `Select` for more options, and `ViewTabs` for the views of a
 * page.
 */
export function SegmentedChoice<Value extends string>(props: {
  /** Names the choice for a screen reader. */
  readonly label: string;
  /** `lang` marks a label in another language, such as a language name. */
  readonly options: readonly Readonly<{
    value: Value;
    label: string;
    lang?: string;
  }>[];
  readonly value: Value;
  readonly disabled?: boolean;
  readonly onChange: (value: Value) => void;
}): React.ReactNode {
  const name = React.useId();
  return (
    <fieldset className="pantry-segmented" disabled={props.disabled}>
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
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
