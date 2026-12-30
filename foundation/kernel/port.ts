type Port<T> = Readonly<{
  register(implementation: T): void;
  use(): T;
}>;

export function definePort<T>(name: string): Port<T> {
  let registered: T | null = null;
  return {
    register(implementation) {
      registered = implementation;
    },
    use() {
      if (registered === null) throw new Error(`${name}_unregistered`);
      return registered;
    },
  };
}
