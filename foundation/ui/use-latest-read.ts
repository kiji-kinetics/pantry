import React from "react";

type LatestRead<Value> =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; error: unknown }>
  | (Answer<Value> & Readonly<{ oldSince: number | null }>);

type Answer<Value> = Readonly<{
  kind: "ready";
  value: Value;
  readAt: number;
  stale: boolean;
}>;

type ReadState<Value> =
  Exclude<LatestRead<Value>, Readonly<{ kind: "ready" }>> | Answer<Value>;

type LatestReadOptions = Readonly<{
  everyMs?: number;
  pauseWhenHidden?: boolean;
  reloadOn?: unknown;
}>;

type LatestReadControl<Value> = Readonly<{
  read: LatestRead<Value>;
  reload: () => Promise<void>;
  retry: () => Promise<void>;
}>;

type Tracked<Value> = {
  next: number;
  shown: number;
  floor: number;
  readonly read: (signal: AbortSignal) => Promise<Value>;
  readonly running: Map<number, AbortController>;
  fenced: Promise<void> | null;
  closed: boolean;
};

function track<Value>(
  read: (signal: AbortSignal) => Promise<Value>,
): Tracked<Value> {
  return {
    next: 0,
    shown: -1,
    floor: 0,
    read,
    running: new Map(),
    fenced: null,
    closed: false,
  };
}

function cancelBelow(tracked: Tracked<unknown>, number: number): void {
  for (const [started, controller] of tracked.running) {
    if (started >= number) continue;
    tracked.running.delete(started);
    controller.abort();
  }
}

const MINUTE_MS = 60_000;
const AGE_CHECK_MS = 15_000;

function useOldSince(
  state: ReadState<unknown>,
  everyMs: number | undefined,
): number | null {
  const readAt = state.kind === "ready" ? state.readAt : null;
  const stale = state.kind === "ready" && state.stale;
  const [old, setOld] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (readAt === null || everyMs === undefined) return undefined;
    const limit = stale
      ? Math.max(everyMs, MINUTE_MS)
      : 2 * everyMs + MINUTE_MS;
    const check = (): void => {
      if (Date.now() - readAt >= limit) setOld(readAt);
    };
    check();
    const timer = setInterval(check, AGE_CHECK_MS);
    return () => clearInterval(timer);
  }, [readAt, stale, everyMs]);
  return old === readAt ? old : null;
}

export function useLatestRead<Value>(
  read: (signal: AbortSignal) => Promise<Value>,
  options: LatestReadOptions = {},
): LatestReadControl<Value> {
  const { everyMs, pauseWhenHidden = false, reloadOn } = options;
  const [state, setState] = React.useState<ReadState<Value>>({
    kind: "loading",
  });
  const oldSince = useOldSince(state, everyMs);
  const order = React.useRef(track(read));
  const behind = React.useRef(false);
  const reloadKey = React.useRef({ latest: reloadOn, readFor: reloadOn });
  reloadKey.current.latest = reloadOn;

  const start = React.useCallback(async (fence: boolean): Promise<void> => {
    const tracked = order.current;
    if (tracked.closed) return;
    const number = tracked.next++;
    if (fence) {
      tracked.floor = number;
      cancelBelow(tracked, number);
    }
    const controller = new AbortController();
    tracked.running.set(number, controller);
    const accept = (): boolean =>
      !tracked.closed && number >= tracked.floor && number > tracked.shown;
    try {
      const value = await tracked.read(controller.signal);
      if (!accept()) return;
      tracked.shown = number;
      behind.current = false;
      cancelBelow(tracked, number);
      setState({ kind: "ready", value, readAt: Date.now(), stale: false });
    } catch (error) {
      if (!accept()) return;
      behind.current = true;
      setState((current) =>
        current.kind === "ready"
          ? { ...current, stale: true }
          : { kind: "failed", error },
      );
    } finally {
      tracked.running.delete(number);
    }
  }, []);

  const fence = React.useCallback(async (): Promise<void> => {
    const tracked = order.current;
    tracked.fenced = start(true);
    let waited: Promise<void> | null = null;
    while (waited !== tracked.fenced) {
      waited = tracked.fenced;
      await waited;
    }
  }, [start]);

  React.useEffect(() => {
    const tracked = track(read);
    order.current = tracked;
    setState({ kind: "loading" });
    reloadKey.current.readFor = reloadKey.current.latest;
    void start(false);
    return () => {
      tracked.closed = true;
      cancelBelow(tracked, tracked.next);
    };
  }, [read, start]);

  React.useEffect(() => {
    if (everyMs === undefined) return undefined;
    const paused = (): boolean => pauseWhenHidden && document.hidden;
    const timer = setInterval(() => {
      if (paused()) behind.current = true;
      else void start(false);
    }, everyMs);
    const catchUp = (): void => {
      if (!behind.current || paused()) return;
      behind.current = false;
      void start(false);
    };
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
    };
  }, [everyMs, pauseWhenHidden, start]);

  React.useEffect(() => {
    if (Object.is(reloadKey.current.readFor, reloadOn)) return;
    reloadKey.current.readFor = reloadOn;
    void fence();
  }, [reloadOn, fence]);

  const reload = fence;
  const retry = React.useCallback(() => {
    setState({ kind: "loading" });
    return fence();
  }, [fence]);
  const latest = React.useMemo<LatestRead<Value>>(
    () => (state.kind === "ready" ? { ...state, oldSince } : state),
    [state, oldSince],
  );
  return React.useMemo(
    () => ({ read: latest, reload, retry }),
    [latest, reload, retry],
  );
}
