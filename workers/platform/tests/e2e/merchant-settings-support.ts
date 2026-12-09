// Steps that the journeys of a shop's payment settings share: the lines that
// the Worker logs, a record of an answer, and the journey's evidence file.
import { env } from "cloudflare:workers";
import { expect, vi } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

/** Every line that the Worker writes to the console while the journey runs. */
export function captureLogs() {
  const lines: string[] = [];
  const spies = (["log", "info", "warn", "error", "debug"] as const).map(
    (level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => safeText(arg)).join(" "));
      }),
  );
  return {
    lines: () => [...lines],
    restore: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

function safeText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Not a record: ${String(value)}`);
  return value;
}

export async function writeJourneyArtifact(
  name: string,
  evidence: unknown,
): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-98/${name}`,
    { method: "PUT", body: JSON.stringify(evidence, null, 2) },
  );
  expect(written.status).toBe(200);
}
