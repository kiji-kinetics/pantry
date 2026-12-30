import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { startReceiver } from "./receive.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: "string", default: "1" },
    out: { type: "string", default: "output/otel-bottlenecks" },
  },
});
if (positionals.length === 0) throw new Error("Name one journey or more");

let failed = false;
for (const journey of positionals)
  for (let run = 1; run <= Number(values.runs); run += 1) {
    const out = join(resolve(ROOT, values.out), `${journey}.${run}.jsonl`);
    rmSync(out, { force: true });
    const receiver = await startReceiver({ out });
    const code = await runJourney(journey, receiver.endpoint);
    await receiver.close();
    failed ||= code !== 0;
    console.log(`${journey} run ${run}: ${code === 0 ? "passed" : "FAILED"}`);
  }
process.exitCode = failed ? 1 : 0;

function runJourney(journey, endpoint) {
  const child = spawn(
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      "--config",
      "vitest.e2e.config.ts",
      `tests/e2e/${journey}.test.ts`,
    ],
    {
      cwd: join(ROOT, "workers/platform"),
      env: { ...process.env, PANTRY_E2E_OTLP_ENDPOINT: endpoint },
      stdio: "inherit",
    },
  );
  return new Promise((resolve_) => child.once("exit", resolve_));
}
