import { createHash } from "node:crypto";

import type { Simulation } from "./simulation.ts";

export const settle = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

export async function withSimulatedGlobals<Value>(
  simulation: Simulation,
  report: (warning: string, sinceMs: number) => void,
  use: () => Promise<Value>,
): Promise<Value> {
  const { log, info, warn, error } = console;
  const { now } = Date;
  const { randomUUID } = crypto;
  const { digest } = SubtleCrypto.prototype;
  const random = simulation.random("random ids");
  const record = (...parts: unknown[]) => {
    const text = parts.map(String).join(" ");
    simulation.record(text);
    return text;
  };
  const fail = (...parts: unknown[]) =>
    report(record(...parts), simulation.nowMs());
  Object.assign(console, {
    log: record,
    info: record,
    warn: fail,
    error: fail,
  });
  Object.assign(Date, { now: simulation.nowMs });
  Object.assign(crypto, {
    randomUUID: () =>
      "00000000-0000-4000-8000-000000000000".replace(/0/gu, () =>
        random.between(0, 15).toString(16),
      ),
  });
  Object.assign(SubtleCrypto.prototype, { digest: digestAtOnce });
  try {
    return await use();
  } finally {
    Object.assign(console, { log, info, warn, error });
    Object.assign(Date, { now });
    Object.assign(crypto, { randomUUID });
    Object.assign(SubtleCrypto.prototype, { digest });
  }
}

async function digestAtOnce(
  algorithm: string | Readonly<{ name: string }>,
  data: ArrayBuffer | NodeJS.ArrayBufferView,
): Promise<ArrayBuffer> {
  const name = typeof algorithm === "string" ? algorithm : algorithm.name;
  const hash = createHash(name.replace("-", "").toLowerCase());
  hash.update(ArrayBuffer.isView(data) ? data : new Uint8Array(data));
  return new Uint8Array(hash.digest()).buffer;
}
