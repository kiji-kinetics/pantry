import { randomBytes, randomUUID } from "node:crypto";

export type SystemSources = Readonly<{
  nowMs: () => number;
  newId: () => string;
  randomBytes: (length: number) => Uint8Array;
  fetch: typeof fetch;
}>;

export const SYSTEM_SOURCES: SystemSources = {
  nowMs: () => Date.now(),
  newId: randomUUID,
  randomBytes,
  fetch: (input, init) => fetch(input, init),
};
