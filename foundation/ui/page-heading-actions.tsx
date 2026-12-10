import React from "react";
import { createPortal } from "react-dom";

type Slot = Readonly<{
  element: HTMLElement | null;
  attach: (element: HTMLElement | null) => void;
}>;

const PageHeadingActionsSlot = React.createContext<Slot | null>(null);

/**
 * One page and its heading. The heading keeps a place for the actions of the
 * whole page at the end of its row of page tabs (`PageHeadingActionsHost`),
 * and the page fills it (`PageHeadingActions`).
 */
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

/** The place for the page actions in the heading: empty until a page fills it. */
export function PageHeadingActionsHost(): React.ReactNode {
  const slot = React.useContext(PageHeadingActionsSlot);
  return slot === null ? null : (
    <div className="portal-heading-actions" ref={slot.attach} />
  );
}

/**
 * The actions of a whole page, such as Save changes, in the heading of the
 * page. A page with no scope around it, such as a preview, shows them in place.
 * A heading kind with no row (a page that heads itself) has no host, so a page
 * that uses this keeps a Portal heading.
 */
export function PageHeadingActions(props: {
  readonly children: React.ReactNode;
}): React.ReactNode {
  const slot = React.useContext(PageHeadingActionsSlot);
  if (slot === null) return props.children;
  return slot.element === null
    ? null
    : createPortal(props.children, slot.element);
}
