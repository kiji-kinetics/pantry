const WORKBOOK_INPUT_SELECTOR =
  ".sheet-cell, .costs-overhead-chip, .sheet-bar, .costs-forecast-inline-field, .costs-pop-field";
const WORKBOOK_OVERLAY_SELECTOR =
  ".costs-assumptions-popover, .costs-bom-side-drawer";

export function isCostsUndoRedoTarget(
  surface: HTMLElement | null,
  target: EventTarget | null,
): boolean {
  if (
    surface === null ||
    surface.closest("[hidden]") !== null ||
    surface.getClientRects().length === 0
  ) {
    return false;
  }
  const blocks = (element: Element | null): boolean => {
    if (element === null) return false;
    if (element.closest(".costs-search-box") !== null) return true;
    if (
      (element instanceof HTMLElement && element.isContentEditable) ||
      element.closest("textarea, [contenteditable='true']") !== null
    ) {
      return true;
    }
    if (element.closest("input, select") !== null) {
      return element.closest(WORKBOOK_INPUT_SELECTOR) === null;
    }
    const dialog = element.closest(
      "dialog, [role='dialog'], [aria-modal='true']",
    );
    if (
      dialog !== null &&
      !dialog.matches(WORKBOOK_OVERLAY_SELECTOR) &&
      element.closest(WORKBOOK_OVERLAY_SELECTOR) === null
    ) {
      return true;
    }
    return false;
  };
  if (target instanceof Element && blocks(target)) return false;
  if (blocks(document.activeElement)) return false;
  return true;
}
