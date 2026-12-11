// The cache of a Worker that a test runs from its build, such as the commerce
// engine's fixture Worker (Plan 76 phase 1) and the ledger engine (Plan 110).
// A build runs once for each state of its sources; two test processes that
// build the same state keep one copy.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * The directory of a built Worker. It builds the Worker with the script when
 * a source changed, and else answers the cached directory.
 */
export function builtWorkerArtifact(
  input: Readonly<{
    /** The folder of the cache under the temporary directory. */
    cacheName: string;
    /** The files and folders whose change needs a new build. */
    sources: readonly string[];
    /** The build script, relative to the repository; it takes the out dir. */
    script: string;
    /** More arguments of the build script after the out dir. */
    scriptArguments?: readonly string[];
  }>,
): string {
  const cache = join(tmpdir(), input.cacheName, sourceKey(input.sources));
  if (existsSync(join(cache, "worker.js"))) return cache;
  const building = `${cache}.building-${process.pid}-${Date.now()}`;
  mkdirSync(dirname(cache), { recursive: true });
  execFileSync(
    process.execPath,
    [
      join(repository, input.script),
      building,
      ...(input.scriptArguments ?? []),
    ],
    { stdio: "ignore" },
  );
  try {
    renameSync(building, cache);
  } catch {
    // Another test process built the same sources first.
    rmSync(building, { recursive: true, force: true });
  }
  return cache;
}

// Paths, sizes and modification times of every input: a cheap key for the
// built artifact that changes whenever a source changes.
function sourceKey(sources: readonly string[]): string {
  const hash = createHash("sha256");
  for (const source of sources) {
    for (const file of listFiles(join(repository, source))) {
      const stat = statSync(file);
      hash.update(
        `${relative(repository, file)}:${stat.size}:${stat.mtimeMs}\n`,
      );
    }
  }
  return hash.digest("hex").slice(0, 24);
}

function listFiles(path: string): string[] {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => listFiles(join(path, entry.name)));
}
