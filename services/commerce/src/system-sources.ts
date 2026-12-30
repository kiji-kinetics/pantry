import { randomUUID } from "node:crypto";

export type SystemSources = Readonly<{
  nowMs: () => number;
  newId: () => string;
  fetch: typeof fetch;
}>;

export const SYSTEM_SOURCES: SystemSources = {
  nowMs: () => Date.now(),
  newId: randomUUID,
  fetch: (input, init) => fetch(input, init),
};
