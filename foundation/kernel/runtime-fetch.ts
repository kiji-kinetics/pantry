export const runtimeFetch: typeof fetch = (input, init) =>
  globalThis.fetch(input, init);
