// Runs the built test Worker of the ledger engine in Miniflare, as a
// deployment runs the production Worker: the journey talks HTTP only.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Miniflare } from "miniflare";

const service = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export type LedgerTestWorker = Readonly<{
  operatorToken: string;
  fetch(request: Request): Promise<Response>;
  /** The keys of the files in R2 under a prefix. */
  files(prefix: string): Promise<string[]>;
  dispose(): Promise<void>;
}>;

export async function startLedgerTestWorker(): Promise<LedgerTestWorker> {
  const artifact = mkdtempSync(join(tmpdir(), "ledger-test-worker-"));
  execFileSync(
    process.execPath,
    [join(service, "scripts/build-worker.mjs"), artifact, "test"],
    {
      stdio: "ignore",
    },
  );
  const settings = JSON.parse(
    readFileSync(join(artifact, "built-worker.json"), "utf8"),
  ) as {
    compatibilityDate: string;
    compatibilityFlags: string[];
  };
  const operatorToken = "ledger-test-operator-token";
  const files = readdirSync(artifact).filter((file) => file.endsWith(".js"));
  const miniflare = new Miniflare({
    modulesRoot: artifact,
    modules: ["worker.js", ...files.filter((file) => file !== "worker.js")].map(
      (file) => ({
        type: "ESModule" as const,
        path: join(artifact, file),
      }),
    ),
    compatibilityDate: settings.compatibilityDate,
    compatibilityFlags: settings.compatibilityFlags,
    durableObjects: {
      LEDGER_BOOKS: { className: "LedgerBooksDO", useSQLite: true },
    },
    r2Buckets: ["BUCKET"],
    bindings: { LEDGER_SERVICE_TOKEN: operatorToken },
  });
  await miniflare.ready;
  return {
    operatorToken,
    fetch: async (request) =>
      (await miniflare.dispatchFetch(request.url, {
        method: request.method,
        headers: Object.fromEntries(request.headers),
        ...(request.body === null
          ? {}
          : { body: new Uint8Array(await request.arrayBuffer()) }),
      })) as unknown as Response,
    files: async (prefix) => {
      const bucket = await miniflare.getR2Bucket("BUCKET");
      return (await bucket.list({ prefix })).objects.map(
        (object) => object.key,
      );
    },
    dispose: () => miniflare.dispose(),
  };
}
