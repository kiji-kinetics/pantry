import React from "react";
import { startOfDay } from "./local-day";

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

export function useDayStart(timeZone: string | null = null): number {
  return startOfDay(useNow(60_000), timeZone);
}
