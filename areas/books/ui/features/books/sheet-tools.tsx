import React from "react";
import { createPortal } from "react-dom";

const ToolbarSlot = React.createContext<HTMLElement | null>(null);

export const SheetToolsSlot = ToolbarSlot.Provider;

export function SheetTools(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactNode {
  const slot = React.useContext(ToolbarSlot);
  return slot === null ? null : createPortal(props.children, slot);
}
