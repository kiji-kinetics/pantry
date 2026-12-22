import React from "react";
import { NumberField } from "@base-ui/react/number-field";
import { Minus, Plus } from "lucide-react";
import { portalLocale } from "./language-state";
import "./stepper-field.css";

/**
 * A whole number between a minus key and a plus key, for a finger on a
 * tablet: how many pieces to make of a recipe. A key goes to the next
 * multiple of `step`, and a person types any other number in the field. It
 * is the Base UI NumberField
 * (https://base-ui.com/react/components/number-field): the arrow keys step,
 * a held key repeats, and the field reads the digits of a Japanese input
 * method. A number below `min` is not taken: the field shows the last good
 * number again when the person leaves it.
 */
export function StepperField(
  props: Readonly<{
    /** Names the field for a screen reader. */
    label: string;
    value: number;
    /** A key goes to the next multiple of this number. */
    step: number;
    min: number;
    max: number;
    /** The names of the minus key and the plus key. */
    decrease: string;
    increase: string;
    /** What the number counts, after the keys: "pieces". */
    unit?: string;
    onChange: (value: number) => void;
  }>,
): React.ReactNode {
  const { value, step, min, max } = props;
  // What the field holds: also a number that is not good yet, or nothing.
  const [held, setHeld] = React.useState<number | null>(value);
  React.useEffect(() => setHeld(value), [value]);
  const take = (next: number | null): void => {
    setHeld(next);
    if (next !== null && next >= min && next <= max) props.onChange(next);
  };
  // The multiple of the step below the number, where the minus key goes.
  const below = (Math.ceil(value / step - 1e-9) - 1) * step;
  return (
    <NumberField.Root
      className="pantry-stepper"
      value={held}
      onValueChange={take}
      onValueCommitted={(next) => {
        if (next === null || next < min) setHeld(value);
      }}
      min={0}
      max={max}
      step={step}
      snapOnStep
      locale={portalLocale()}
      format={WHOLE}
    >
      <NumberField.Group className="pantry-stepper-group">
        <NumberField.Decrement
          className="pantry-stepper-key"
          aria-label={props.decrease}
          disabled={below < min}
        >
          <Minus size={20} strokeWidth={1.75} aria-hidden="true" />
        </NumberField.Decrement>
        <NumberField.Input
          className="pantry-stepper-input"
          aria-label={props.label}
        />
        <NumberField.Increment
          className="pantry-stepper-key"
          aria-label={props.increase}
        >
          <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
        </NumberField.Increment>
      </NumberField.Group>
      {props.unit === undefined ? null : (
        <span className="pantry-stepper-unit">{props.unit}</span>
      )}
    </NumberField.Root>
  );
}

const WHOLE: Intl.NumberFormatOptions = { maximumFractionDigits: 0 };
