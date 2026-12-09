import React from "react";
import { handleSheetKeyDown } from "./costs-sheet-focus";

/**
 * A cell of a Costs & margins grid that the arrow keys reach and that nobody
 * types in: a computed value, a bar or a share.
 */
export function readonlyGridCell(
  rowIndex: number,
  column: string,
  label: string,
  content: React.ReactNode,
  align: "start" | "end" = "start",
): React.ReactNode {
  return (
    <div
      className={`costs-cell-box is-readonly${align === "start" ? " is-align-start" : ""}`}
      tabIndex={0}
      data-sheet-row={rowIndex}
      data-sheet-col={column}
      aria-label={label}
      onKeyDown={(event) => handleSheetKeyDown(event, rowIndex, column)}
    >
      {content}
    </div>
  );
}
