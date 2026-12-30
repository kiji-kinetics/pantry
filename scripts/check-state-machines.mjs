import { readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { machineProblems } from "../packages/std/src/state-machine.ts";
import { COMMERCE_MACHINES } from "../packages/commerce-contracts/src/commerce-machines.ts";
import { filesIn, SOURCE_ROOTS } from "./lib/source-roots.mjs";

const root = new URL("..", import.meta.url).pathname;

const sources = filesIn(root, SOURCE_ROOTS, (name) =>
  /\.(ts|tsx)$/u.test(name),
);
const machineFiles = sources.filter((path) => path.endsWith(".machine.ts"));
const reconcilerNames = new Set();
for (const path of sources)
  for (const match of readFileSync(path, "utf8").matchAll(
    /\bname:\s*"([a-z0-9_]+)"/gu,
  ))
    reconcilerNames.add(match[1]);

const problems = [];
const names = new Set();
for (const path of machineFiles) {
  const module = await import(pathToFileURL(path).href);
  for (const [exported, machine] of Object.entries(module)) {
    if (
      typeof machine !== "object" ||
      machine === null ||
      !("states" in machine) ||
      !("transitions" in machine)
    )
      continue;
    const where = `${relative(root, path)} ${exported}`;
    if (names.has(machine.name))
      problems.push(`${where}: a second machine is named ${machine.name}`);
    names.add(machine.name);
    for (const problem of machineProblems(machine, { requireExits: true }))
      problems.push(`${where}: ${problem}`);
    if (machine.owner !== undefined) {
      try {
        statSync(join(root, machine.owner));
      } catch {
        problems.push(`${where}: owner ${machine.owner} does not exist`);
      }
    }
    for (const [state, definition] of Object.entries(machine.states))
      if (
        definition.exit?.kind === "due" &&
        !reconcilerNames.has(definition.exit.reconciler)
      )
        problems.push(
          `${where}: ${state} names reconciler ${definition.exit.reconciler}, which no alarm defines`,
        );
  }
}

for (const machine of Object.values(COMMERCE_MACHINES))
  for (const [state, definition] of Object.entries(machine.states))
    if (
      definition.exit?.kind === "due" &&
      !reconcilerNames.has(definition.exit.reconciler)
    )
      problems.push(
        `commerce-machines.ts ${machine.name}: ${state} names reconciler ${definition.exit.reconciler}, which no alarm defines`,
      );

if (problems.length > 0) {
  console.error(`state machines: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(`state machines: ${names.size} machine(s) pass`);
