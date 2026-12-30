#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LEDGER_ROUTES } from "../packages/ledger-contracts/src/routes.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const specPath = join(root, "services/ledger/docs/spec.md");
const START = "<!-- ledger-spec:routes:start -->";
const END = "<!-- ledger-spec:routes:end -->";

const spec = readFileSync(specPath, "utf8");
const start = spec.indexOf(START);
const end = spec.indexOf(END);
if (start < 0 || end < start) {
  console.error(`${specPath} has no route table between ${START} and ${END}`);
  process.exit(1);
}
const routes = Object.entries(LEDGER_ROUTES).map(([kind, route]) => [
  `\`${route.method}\``,
  `\`/v1/books/:booksId${route.path}\``,
  `\`${kind}\``,
  route.access,
]);
const written = spec
  .slice(start + START.length, end)
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .slice(2)
  .map((line) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );
if (process.argv.includes("--write")) {
  const table = [
    "| Method | Path | Kind | Access |",
    "| ------ | ---- | ---- | ------ |",
    ...routes.map((cells) => `| ${cells.join(" | ")} |`),
  ].join("\n");
  writeFileSync(
    specPath,
    `${spec.slice(0, start + START.length)}\n\n${table}\n\n${spec.slice(end)}`,
  );
  console.log(
    `ledger spec: wrote ${routes.length} routes; run Prettier on the spec`,
  );
} else if (JSON.stringify(written) !== JSON.stringify(routes)) {
  console.error(
    "services/ledger/docs/spec.md does not list the routes of packages/ledger-contracts/src/routes.ts; run node scripts/check-ledger-spec.mjs --write and describe each new route",
  );
  process.exit(1);
} else {
  console.log(`ledger spec: ${routes.length} routes match`);
}
