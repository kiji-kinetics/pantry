import React from "react";

type MutationState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "running"; idempotencyKey: string }>
  | Readonly<{ kind: "failed"; error: unknown }>;

type MutationOutcome<Value> =
  | Readonly<{ kind: "done"; value: Value }>
  | Readonly<{ kind: "failed"; error: unknown }>
  | Readonly<{ kind: "busy" }>;

export type Mutation<Key extends string, Input, Value> = Readonly<{
  run: (key: Key, input: Input) => Promise<MutationOutcome<Value>>;
  state: (key: Key) => MutationState;
  busy: boolean;
  reset: (key: Key) => void;
}>;

const IDLE: MutationState = { kind: "idle" };

export function useMutation<Key extends string, Input, Value>(
  write: (input: Input, idempotencyKey: string, key: Key) => Promise<Value>,
  settled?: (key: Key) => Promise<void> | void,
): Mutation<Key, Input, Value> {
  const [states, setStates] = React.useState<ReadonlyMap<Key, MutationState>>(
    () => new Map(),
  );
  const running = React.useRef(new Set<Key>());
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latest = React.useRef({ write, settled });
  latest.current = { write, settled };

  const update = React.useCallback((key: Key, state: MutationState) => {
    if (!mounted.current) return;
    setStates((current) => {
      const next = new Map(current);
      if (state.kind === "idle") next.delete(key);
      else next.set(key, state);
      return next;
    });
  }, []);

  const run = React.useCallback(
    async (key: Key, input: Input): Promise<MutationOutcome<Value>> => {
      if (running.current.has(key)) return { kind: "busy" };
      running.current.add(key);
      const idempotencyKey = `portal-${crypto.randomUUID()}`;
      update(key, { kind: "running", idempotencyKey });
      let outcome: MutationOutcome<Value>;
      try {
        outcome = {
          kind: "done",
          value: await latest.current.write(input, idempotencyKey, key),
        };
      } catch (error) {
        outcome = { kind: "failed", error };
      }
      try {
        await latest.current.settled?.(key);
      } finally {
        running.current.delete(key);
        update(key, outcome.kind === "failed" ? outcome : IDLE);
      }
      return outcome;
    },
    [update],
  );

  const state = React.useCallback(
    (key: Key): MutationState => states.get(key) ?? IDLE,
    [states],
  );
  const reset = React.useCallback(
    (key: Key) => {
      if (!running.current.has(key)) update(key, IDLE);
    },
    [update],
  );
  const busy = React.useMemo(() => {
    for (const current of states.values())
      if (current.kind === "running") return true;
    return false;
  }, [states]);
  return React.useMemo(
    () => ({ run, state, busy, reset }),
    [run, state, busy, reset],
  );
}
