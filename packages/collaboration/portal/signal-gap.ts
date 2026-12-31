export function gathered(
  run: () => void,
  gapMs: number,
): Readonly<{ call: () => void; stop: () => void }> {
  let last = Number.NEGATIVE_INFINITY;
  let timer: number | null = null;
  const now = (): void => {
    timer = null;
    last = performance.now();
    run();
  };
  return {
    call: () => {
      if (timer !== null) return;
      const wait = last + gapMs - performance.now();
      if (wait <= 0) now();
      else timer = window.setTimeout(now, wait);
    },
    stop: () => {
      if (timer !== null) window.clearTimeout(timer);
    },
  };
}
