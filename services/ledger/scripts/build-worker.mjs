#!/usr/bin/env node
// Builds the ledger Worker into an artifact that a test runs with Miniflare:
// `<outdir>/worker.js` plus the module files it imports, as a deployment
// bundles it. Usage: node scripts/build-worker.mjs <outdir> [test]
// With `test`, it builds the test Worker (tests/test-worker/worker.ts): the
// production Worker with one route that runs a statement on the books, so a
// journey can prove that the triggers refuse a change of a posted row.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const service = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outdir = resolve(process.argv[2] ?? join(service, ".built-worker"));
const entry =
  process.argv[3] === "test" ? "tests/test-worker/worker.ts" : "src/worker.ts";
const wrangler = readFileSync(join(service, "wrangler.jsonc"), "utf8");
const compatibilityDate = /"compatibility_date":\s*"([^"]+)"/u.exec(
  wrangler,
)?.[1];
if (compatibilityDate === undefined)
  throw new Error("wrangler.jsonc has no compatibility_date");

const scratch = mkdtempSync(join(tmpdir(), "ledger-worker-"));
try {
  const config = join(scratch, "wrangler.json");
  writeFileSync(
    config,
    JSON.stringify({
      name: "ledger-build",
      main: join(service, entry),
      compatibility_date: compatibilityDate,
      compatibility_flags: ["nodejs_compat"],
    }),
  );
  rmSync(outdir, { recursive: true, force: true });
  const result = spawnSync(
    join(service, "node_modules/.bin/wrangler"),
    ["deploy", "--dry-run", "--config", config, "--outdir", outdir],
    { cwd: service, encoding: "utf8" },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stdout + result.stderr);
    process.exit(result.status ?? 1);
  }
  writeFileSync(
    join(outdir, "built-worker.json"),
    `${JSON.stringify({ compatibilityDate, compatibilityFlags: ["nodejs_compat"] })}\n`,
  );
  console.log(`ledger Worker: ${join(outdir, "worker.js")}`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
