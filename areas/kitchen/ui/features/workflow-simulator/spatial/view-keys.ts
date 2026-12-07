/**
 * True when a plain key of the page belongs to this view: no modifier is
 * down, no text field or list has the focus, and the view is on screen. The
 * Simulator stays mounted under a recording, and while another Portal page
 * shows; a key must not change a floor that the person does not see.
 */
export function viewTakesKey(event: KeyboardEvent, view: Element): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey)
    return false;
  if (!view.checkVisibility({ visibilityProperty: true })) return false;
  const active = document.activeElement;
  return !(
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    (active instanceof HTMLElement &&
      (active.isContentEditable ||
        active.closest("[role=combobox], [role=listbox]") !== null))
  );
}
