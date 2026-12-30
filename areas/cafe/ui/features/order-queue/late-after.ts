import React from "react";

export const LATE_AFTER = ["5", "8", "12"] as const;
export type LateAfter = (typeof LATE_AFTER)[number];

const LATE_AFTER_KEY = "pantry:kitchen-late-after";

function readLateAfter(): LateAfter {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(LATE_AFTER_KEY);
  } catch {}
  return LATE_AFTER.find((choice) => choice === stored) ?? "8";
}

function writeLateAfter(choice: LateAfter): void {
  try {
    window.localStorage.setItem(LATE_AFTER_KEY, choice);
  } catch {}
}

export function useLateAfter(): Readonly<{
  choice: LateAfter;
  ms: number;
  choose: (choice: LateAfter) => void;
}> {
  const [choice, setChoice] = React.useState(readLateAfter);
  const choose = React.useCallback((next: LateAfter): void => {
    setChoice(next);
    writeLateAfter(next);
  }, []);
  return { choice, ms: Number(choice) * 60_000, choose };
}
