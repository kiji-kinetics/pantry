import React from "react";
import "./choice-cards.css";

/** One card: its name, an optional second line, and the value it chooses. */
export type ChoiceCardOption<Value extends string> = Readonly<{
  value: Value;
  label: string;
  detail?: string;
  /** The card's name for a screen reader, when it is not label and detail. */
  name?: string;
}>;

function visualWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  }
  return width;
}

/**
 * One choice of two to four options that need more words than a segment
 * holds, as a list of cards of native radios. The chosen card has a filled
 * mark. Compact two-option groups sit side by side; longer or multi-option
 * groups stack in one column. Use `SegmentedChoice` for short words and
 * `Select` for more options.
 */
export function ChoiceCards<Value extends string>(props: {
  /** The visible name of the choice. */
  readonly label: React.ReactNode;
  /** The choice's name for a screen reader, when the label does not give it. */
  readonly name?: string;
  readonly options: readonly ChoiceCardOption<Value>[];
  readonly value: Value;
  readonly disabled?: boolean;
  readonly onChange: (value: Value) => void;
}): React.ReactNode {
  const id = React.useId();
  const compactTwoColumn =
    props.options.length === 2 &&
    props.options.every(
      (option) =>
        option.detail === undefined && visualWidth(option.label) <= 22,
    );
  return (
    <div
      className="pantry-choice-cards"
      role="radiogroup"
      aria-label={props.name}
      aria-labelledby={props.name === undefined ? `${id}-label` : undefined}
    >
      <span className="pantry-choice-cards-label" id={`${id}-label`}>
        {props.label}
      </span>
      <div
        className="pantry-choice-cards-list"
        data-columns={compactTwoColumn ? 2 : 1}
      >
        {props.options.map((option) => (
          <label
            key={option.value}
            className="pantry-choice-card"
            data-value={option.value}
          >
            <input
              type="radio"
              name={id}
              value={option.value}
              aria-label={option.name}
              checked={option.value === props.value}
              disabled={props.disabled}
              onChange={props.onChange.bind(null, option.value)}
            />
            <span className="pantry-choice-card-text">
              <b>{option.label}</b>
              {option.detail !== undefined && <span>{option.detail}</span>}
            </span>
            <span className="pantry-choice-card-mark" aria-hidden="true">
              <svg viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 6.2L4.8 8.5L9.5 3.5"
                  stroke="currentColor"
                  strokeWidth="1.85"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
