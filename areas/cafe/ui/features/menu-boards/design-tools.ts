import React from "react";

/**
 * The design tools of the board editor: the rulers, the screen guides, the
 * size badges, the alignment tools, the layer order, the layout, the exact
 * colours and the type scale. They are off until a person turns them on, so
 * that the editor opens as a menu and not as a drawing tool. The choice is
 * the person's own, for this browser.
 */
const DESIGN_TOOLS_KEY = "pantry:menu-board-design-tools";

function stored(): boolean {
  try {
    return window.localStorage.getItem(DESIGN_TOOLS_KEY) === "on";
  } catch {
    return false;
  }
}

export function useDesignTools(): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = React.useState(stored);
  const change = React.useCallback((next: boolean) => {
    setOn(next);
    try {
      window.localStorage.setItem(DESIGN_TOOLS_KEY, next ? "on" : "off");
    } catch {
      // Without storage the choice lasts until the page closes.
    }
  }, []);
  return [on, change];
}
