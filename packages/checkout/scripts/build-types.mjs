#!/usr/bin/env node
// Writes the type declarations of the published entries to dist/types. The
// compiler keeps the `.ts` of a relative import in a declaration; a package
// with no sources names the built `.js`.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const types = join(root, "dist/types");
rmSync(types, { recursive: true, force: true });
const built = spawnSync(
  join(root, "node_modules/.bin/tsrs"),
  ["-p", "tsconfig.build.json"],
  { cwd: root, stdio: "inherit" },
);
if (built.status !== 0) process.exit(built.status ?? 1);
for (const file of readdirSync(types, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".d.ts")) continue;
  const path = join(types, file);
  writeFileSync(
    path,
    readFileSync(path, "utf8").replaceAll(
      /(from\s+"\.{1,2}\/[^"]+)\.ts"/gu,
      '$1.js"',
    ),
  );
}
