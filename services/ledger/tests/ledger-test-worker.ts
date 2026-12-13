// Runs the built test Worker of the ledger engine in Miniflare, as a
// deployment runs the production Worker: the journey talks HTTP only.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Miniflare } from "miniflare";

const service = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export type LedgerTestWorker = Readonly<{
  operatorToken: string;
  fetch(request: Request): Promise<Response>;
  /** A POST to a test hook of one set of books: `sql`, `clock` or `migrate`. */
  hook(
    booksId: string,
    name: "sql" | "clock" | "migrate",
    body: unknown,
  ): Promise<Response>;
  /** Fixes the time of a set of books, or gives it back to the machine. */
  setClock(booksId: string, at: string | null): Promise<void>;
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
  const fetch = async (request: Request) =>
    (await miniflare.dispatchFetch(request.url, {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      ...(request.body === null
        ? {}
        : { body: new Uint8Array(await request.arrayBuffer()) }),
    })) as unknown as Response;
  const hook: LedgerTestWorker["hook"] = (booksId, name, body) =>
    fetch(
      new Request(`https://ledger.test/__test/books/${booksId}/${name}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${operatorToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  return {
    operatorToken,
    fetch,
    hook,
    setClock: async (booksId, at) => {
      const response = await hook(booksId, "clock", { at });
      if (response.status !== 200)
        throw new Error(`The clock hook answered ${response.status}`);
    },
    files: async (prefix) => {
      const bucket = await miniflare.getR2Bucket("BUCKET");
      return (await bucket.list({ prefix })).objects.map(
        (object) => object.key,
      );
    },
    dispose: () => miniflare.dispose(),
  };
}

/** Writes the artifact of a journey under `output/` of the repository. */
export function writeLedgerArtifact(path: string, value: unknown): void {
  const target = join(service, "../..", "output", path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`);
}
