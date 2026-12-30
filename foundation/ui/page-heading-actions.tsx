import React from "react";
import { createPortal } from "react-dom";

type Slot = Readonly<{
  element: HTMLElement | null;
  attach: (element: HTMLElement | null) => void;
}>;

const PageHeadingActionsSlot = React.createContext<Slot | null>(null);

export function PageHeadingActionsScope(props: {
  readonly children: React.ReactNode;
}): React.ReactNode {
  const [element, attach] = React.useState<HTMLElement | null>(null);
  const slot = React.useMemo(() => ({ element, attach }), [element]);
  return (
    <PageHeadingActionsSlot.Provider value={slot}>
      {props.children}
    </PageHeadingActionsSlot.Provider>
  );
}

export function PageHeadingActionsHost(): React.ReactNode {
  const slot = React.useContext(PageHeadingActionsSlot);
  return slot === null ? null : (
    <div className="portal-heading-actions" ref={slot.attach} />
  );
}

export function PageHeadingActions(props: {
  readonly children: React.ReactNode;
}): React.ReactNode {
  const slot = React.useContext(PageHeadingActionsSlot);
  if (slot === null) return props.children;
  return slot.element === null
    ? null
    : createPortal(props.children, slot.element);
}
