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

export function builtWorkerArtifact(
  input: Readonly<{
    cacheName: string;
    sources: readonly string[];
    script: string;
    scriptArguments?: readonly string[];
    file?: string;
  }>,
): string {
  const cache = join(tmpdir(), input.cacheName, sourceKey(input.sources));
  if (existsSync(join(cache, input.file ?? "worker.js"))) return cache;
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
    rmSync(building, { recursive: true, force: true });
  }
  return cache;
}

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
    .filter((entry) => entry.name !== "node_modules")
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => listFiles(join(path, entry.name)));
}
