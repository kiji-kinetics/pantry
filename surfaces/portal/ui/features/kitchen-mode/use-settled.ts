import React from "react";

const SETTLE_MS = 700;

export function useSettled(): boolean {
  const [settled, setSettled] = React.useState(false);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return settled;
}
