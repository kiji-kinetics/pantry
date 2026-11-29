import React from "react";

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
