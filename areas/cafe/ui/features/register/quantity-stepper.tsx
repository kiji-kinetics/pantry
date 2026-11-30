import React from "react";

/**
 * A count with a minus key and a plus key, for a finger on the counter tablet.
 * At the least count the minus key is off; a basket line gives a least count
 * of zero, so its minus key removes the line.
 */
export function QuantityStepper(
  props: Readonly<{
    /** What the keys count: "Café latte", or "quantity". */
    of: string;
    quantity: number;
    least: number;
    most: number;
    onChange: (quantity: number) => void;
  }>,
): React.ReactNode {
  const { of, quantity, least, most, onChange } = props;
  return (
    <div
      className="register-stepper"
      role="group"
      aria-label={`Count of ${of}`}
    >
      <button
        type="button"
        className="register-stepper-key"
        aria-label={quantity - 1 === 0 ? `Remove ${of}` : `Decrease ${of}`}
        disabled={quantity <= least}
        onClick={() => onChange(quantity - 1)}
      >
        −
      </button>
      <output className="register-stepper-count">{quantity}</output>
      <button
        type="button"
        className="register-stepper-key"
        aria-label={`Increase ${of}`}
        disabled={quantity >= most}
        onClick={() => onChange(quantity + 1)}
      >
        +
      </button>
    </div>
  );
}
