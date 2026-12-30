export type LiveSource<T> = Readonly<{
  get(): T;
  subscribe(listener: (value: T) => void): () => void;
}>;

export class LiveValue<T> implements LiveSource<T> {
  private readonly listeners = new Set<(value: T) => void>();

  constructor(private value: T) {}

  readonly get = (): T => this.value;

  set(value: T): void {
    if (Object.is(value, this.value)) return;
    this.value = value;
    for (const listener of [...this.listeners]) listener(value);
  }

  readonly subscribe = (listener: (value: T) => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export function deriveLive<T, S>(
  source: LiveSource<T>,
  derive: (value: T) => S,
): LiveSource<S> {
  let last: { input: T; output: S } | null = null;
  function get(value: T): S {
    if (last === null || !Object.is(last.input, value))
      last = { input: value, output: derive(value) };
    return last.output;
  }
  return {
    get: () => get(source.get()),
    subscribe: (listener) => source.subscribe((value) => listener(get(value))),
  };
}

export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}
