import { readFileSync } from "node:fs";
import { fileURLToPath, URL as NodeUrl } from "node:url";

const ENDPOINT = process.env.PANTRY_E2E_OTLP_ENDPOINT;
const TAIL_WORKER = fileURLToPath(
  new NodeUrl("../../../scripts/traces/tail-worker.mjs", import.meta.url),
);

export function streamingTails(service: string): {
  readonly streamingTails?: string[];
} {
  return ENDPOINT === undefined ? {} : { streamingTails: [tailName(service)] };
}

export function traceTailWorkers(services: readonly string[]) {
  if (ENDPOINT === undefined) return [];
  const contents = readFileSync(TAIL_WORKER, "utf8");
  return services.map((service) => ({
    name: tailName(service),
    modules: [{ type: "ESModule" as const, path: "tail-worker.js", contents }],
    compatibilityDate: "2026-07-07",
    compatibilityFlags: ["streaming_tail_worker", "experimental"],
    bindings: { OTLP_ENDPOINT: ENDPOINT, TRACED_SERVICE: service },
  }));
}

function tailName(service: string): string {
  return `trace-tail-${service}`;
}
