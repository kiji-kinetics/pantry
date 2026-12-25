import React from "react";
import { startOfDay } from "./local-day";

/** The clock of this device, read every `everyMs` while `active`. */
export function useNow(everyMs: number, active = true): number {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    if (!active) return undefined;
    const read = (): void => setNow(Date.now());
    read();
    const timer = window.setInterval(read, everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs, active]);
  return now;
}

/**
 * The start of the day of now on the clock of `timeZone`, or of this device.
 * A page that stays open moves to the new day in the minute after midnight.
 */
export function useDayStart(timeZone: string | null = null): number {
  return startOfDay(useNow(60_000), timeZone);
}
