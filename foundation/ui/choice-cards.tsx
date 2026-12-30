import React from "react";
import "./choice-cards.css";

export type ChoiceCardOption<Value extends string> = Readonly<{
  value: Value;
  label: string;
  detail?: string;
  name?: string;
}>;

function visualWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  }
  return width;
}

export function ChoiceCards<Value extends string>(props: {
  readonly label: React.ReactNode;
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
