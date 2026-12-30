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
