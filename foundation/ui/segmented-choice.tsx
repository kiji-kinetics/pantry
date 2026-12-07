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
  /**
   * `lang` marks a label in another language, such as a language name. With
   * `icon`, the segment shows the icon, and the label is for a screen reader.
   */
  readonly options: readonly Readonly<{
    value: Value;
    label: string;
    lang?: string;
    icon?: React.ReactNode;
  }>[];
  /** Null when no option is chosen yet, as on a theme that is not on. */
  readonly value: Value | null;
  /** `sm` is the size for a menu or a dense panel. */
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
