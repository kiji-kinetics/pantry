import React from "react";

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
    } catch {}
  }, []);
  return [on, change];
}
