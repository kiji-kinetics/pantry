import React from "react";

/**
 * The bar above a Costs grid that shows the selected cell: its address, its
 * row and column, a field with the same value as the cell, and, if needed,
 * a note that says what the value means. The Ingredients grid and the recipe lines grid
 * use it; the margins grid has the formula bar, which also solves a price.
 */
export function CostsCellBar(
  props: Readonly<{
    /** The name of the bar for a screen reader. */
    label: string;
    /** The address of the cell, such as "B3". */
    address: string;
    row: string;
    column: string;
    /** The name of the field: the same as the name of the cell in the grid. */
    fieldLabel: string;
    value: string;
    canEdit: boolean;
    /** What the value means, beside the field; none when the grid says it. */
    note?: string;
    onFocus: (input: HTMLInputElement) => void;
    onBlur: () => void;
    onChange: (raw: string) => void;
  }>,
): React.ReactNode {
  return (
    <div className="costs-fx-bar" role="region" aria-label={props.label}>
      <div className="costs-fx-top">
        <div className="costs-fx-coord">
          <span className="costs-fx-coord-cell">{props.address}</span>
          <span className="costs-fx-coord-product">{props.row}</span>
          <span className="costs-fx-coord-sep">·</span>
          <span className="costs-fx-coord-col">{props.column}</span>
        </div>
        <label className="costs-fx-input-wrap">
          <span className="costs-fx-badge" aria-hidden="true">
            fx
          </span>
          <input
            type="text"
            inputMode="decimal"
            className="costs-fx-input"
            disabled={!props.canEdit}
            aria-label={props.fieldLabel}
            value={props.value}
            onFocus={(event) => props.onFocus(event.currentTarget)}
            onBlur={props.onBlur}
            onChange={(event) => props.onChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "Escape")
                event.currentTarget.blur();
            }}
          />
        </label>
        {props.note === undefined ? null : (
          <div className="costs-fx-actions">
            <span className="costs-fx-preview">{props.note}</span>
          </div>
        )}
      </div>
    </div>
  );
}
