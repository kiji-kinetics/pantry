import React from "react";
import { createPortal } from "react-dom";

/*
 * The toolbar of the Books workbook: one row under the page heading with the
 * month switch at its start, the people and the undo of the page at its end,
 * and the tools of the shown sheet between them. The workbook owns the row,
 * so it stays while a sheet reads; a sheet fills its middle (`SheetTools`).
 */

const ToolbarSlot = React.createContext<HTMLElement | null>(null);

/** The middle of the toolbar, which the workbook gives to its sheets. */
export const SheetToolsSlot = ToolbarSlot.Provider;

/** The tools of one sheet, such as its search, in the toolbar of the workbook. */
export function SheetTools(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactNode {
  const slot = React.useContext(ToolbarSlot);
  return slot === null ? null : createPortal(props.children, slot);
}
