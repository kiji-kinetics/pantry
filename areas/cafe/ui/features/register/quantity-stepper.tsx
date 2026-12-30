import React from "react";
import { useMessages } from "@kiji-kinetics/ui/language";
import { REGISTER_MESSAGES } from "./register-messages";

export function QuantityStepper(
  props: Readonly<{
    of: string;
    quantity: number;
    least: number;
    most: number;
    onChange: (quantity: number) => void;
  }>,
): React.ReactNode {
  const { of, quantity, least, most, onChange } = props;
  const messages = useMessages(REGISTER_MESSAGES).stepper;
  return (
    <div
      className="register-stepper"
      role="group"
      aria-label={messages.count(of)}
    >
      <button
        type="button"
        className="register-stepper-key"
        aria-label={
          quantity - 1 === 0 ? messages.remove(of) : messages.decrease(of)
        }
        disabled={quantity <= least}
        onClick={() => onChange(quantity - 1)}
      >
        −
      </button>
      <output className="register-stepper-count">{quantity}</output>
      <button
        type="button"
        className="register-stepper-key"
        aria-label={messages.increase(of)}
        disabled={quantity >= most}
        onClick={() => onChange(quantity + 1)}
      >
        +
      </button>
    </div>
  );
}
