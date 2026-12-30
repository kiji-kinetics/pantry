import React from "react";
import { NumberField } from "@base-ui/react/number-field";
import { Minus, Plus } from "lucide-react";
import { portalLocale } from "./language-state";
import "./stepper-field.css";

export function StepperField(
  props: Readonly<{
    label: string;
    value: number;
    step: number;
    min: number;
    max: number;
    decrease: string;
    increase: string;
    unit?: string;
    onChange: (value: number) => void;
  }>,
): React.ReactNode {
  const { value, step, min, max } = props;
  const [held, setHeld] = React.useState<number | null>(value);
  React.useEffect(() => setHeld(value), [value]);
  const take = (next: number | null): void => {
    setHeld(next);
    if (next !== null && next >= min && next <= max) props.onChange(next);
  };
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
