#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import {
  areaOf,
  compareModules,
  coveredSourceFiles,
  crossingKind,
  hasLayer,
  importStatementsOf,
  isContractModule,
  isPublic,
  keysWithoutReason,
  layerOf,
  linkCounter,
  moduleOf,
  packageFile,
  publicPaths,
  relativeResolver,
  root,
  targets,
  TARGETS,
  trackedFiles,
  workspaceImport,
} from "./lib/layers.mjs";

const BASELINE = "scripts/layers-ratchet.json";

const mode = process.argv[2] ?? "check";
if (
  ![
    "check",
    "--update",
    "--init",
    "--report",
    "--list",
    "--tables",
    "--misfits",
    "--areas",
  ].includes(mode)
) {
  console.error(`unknown argument ${mode}`);
  process.exit(2);
}

const contractPackages = new Set(
  (targets.contracts ?? []).filter(
    (path) => targets.packages[path] !== undefined,
  ),
);
const coveredPackage = (folder) =>
  targets.covers.some((cover) => `${folder}/`.startsWith(cover));

const faults = [];

function crossing(from, to) {
  return crossingKind(from, to, (module) =>
    faults.push(`${TARGETS}: foundationOrder lacks ${module}`),
  );
}

for (const module of [
  ...Object.values(targets.rules),
  ...Object.values(targets.files),
  ...Object.values(targets.packages),
]) {
  if (!hasLayer(module)) {
    faults.push(`${TARGETS}: ${module} names no layer`);
  }
}

const tracked = coveredSourceFiles();
const trackedSet = new Set(tracked);
const resolveRelative = relativeResolver(trackedSet);

for (const entry of publicPaths) {
  if (!targets.covers.some((folder) => entry.startsWith(folder))) {
    faults.push(`${TARGETS}: contracts names ${entry}, which no cover holds`);
    continue;
  }
  const module = entry.endsWith("/")
    ? (tracked.filter((path) => path.startsWith(entry)).map(moduleOf)[0] ??
      null)
    : moduleOf(entry);
  if (module === null || layerOf(module) !== "areas") {
    faults.push(
      `${TARGETS}: contracts names ${entry}, which is not in an area`,
    );
  }
}

const found = new Map();
const { links, link } = linkCounter();
const throughContracts = { files: 0, packages: 0 };

function contractMayNotImport(from, to, library) {
  if (!isContractModule(from) || to === from) return false;
  const layer = layerOf(to);
  if (layer === "surfaces" || layer === "workers") return true;
  return layer === "areas" && !isContractModule(to) && !library;
}
function contractFault(path, target, to) {
  faults.push(
    `${path}: the contract of an area imports ${target} (${to}). A contract imports only the foundation, outside packages and the contract of another area: move the type into the contract, or let the Worker wire the service.`,
  );
}

function record(from, to, site) {
  const kind = crossing(from, to);
  if (kind === null) return;
  const pair = `${from} -> ${to}`;
  const entry = found.get(pair) ?? { kind, count: 0, sites: [] };
  entry.count += 1;
  entry.sites.push(site);
  found.set(pair, entry);
}

for (const path of tracked) {
  const from = moduleOf(path);
  if (from === null) {
    faults.push(`${path}: no module. Add a rule or a line to ${TARGETS}.`);
    continue;
  }
  const publicFile = isPublic(path);
  for (const { specifier, typeOnly } of importStatementsOf(
    readFileSync(join(root, path), "utf8"),
  )) {
    const named = specifier.startsWith(".") ? null : workspaceImport(specifier);
    const coveredFile =
      named !== null && coveredPackage(named.entry.folder)
        ? packageFile(named.entry, named.subpath, trackedSet)
        : null;
    if (specifier.startsWith(".") || coveredFile !== null) {
      const target = coveredFile ?? resolveRelative(path, specifier);
      if (target === null) continue;
      const to = moduleOf(target);
      if (to === null) continue;
      const targetPublic = isPublic(target);
      if (publicFile && to === from && !targetPublic && !typeOnly) {
        faults.push(
          `${path}: a public file imports ${target}, a file of its area that is not public. Import a public file, use import type, or let the Worker wire the service.`,
        );
      }
      if (contractMayNotImport(from, to, false)) {
        contractFault(path, target, to);
      }
      if (
        targetPublic &&
        areaOf(from) !== areaOf(to) &&
        layerOf(from) === "areas" &&
        layerOf(to) === "areas"
      ) {
        throughContracts.files += 1;
      } else {
        record(from, to, `${path} -> ${target}`);
      }
      if (target !== path) {
        link(path, to);
        link(target, from);
      }
      continue;
    }
    if (named === null) continue;
    const to = named.entry.module;
    if (contractMayNotImport(from, to, true)) {
      contractFault(path, specifier, to);
    }
    if (layerOf(from) === "areas" && layerOf(to) === "areas") {
      if (areaOf(from) !== areaOf(to)) throughContracts.packages += 1;
      continue;
    }
    record(from, to, `${path} -> ${specifier}`);
  }
}

for (const [folder, from] of Object.entries(targets.packages)) {
  const manifest = join(root, folder, "package.json");
  if (!existsSync(manifest)) {
    faults.push(`${TARGETS}: ${folder} has no package.json`);
    continue;
  }
  const json = JSON.parse(readFileSync(manifest, "utf8"));
  for (const dependency of Object.keys({
    ...json.dependencies,
    ...json.devDependencies,
  })) {
    const named = workspaceImport(dependency);
    if (named === null) continue;
    const to = named.entry.module;
    if (contractMayNotImport(from, to, !coveredPackage(named.entry.folder))) {
      faults.push(
        `${folder}/package.json: the contract of an area depends on ${dependency} (${to}). A contract package depends only on the foundation, outside packages and the contract of another area.`,
      );
    }
    if (
      layerOf(from) === "areas" &&
      layerOf(to) === "areas" &&
      (contractPackages.has(named.entry.folder) || coveredPackage(folder))
    )
      continue;
    const kind = crossing(from, to);
    if (kind === null) continue;
    const pair = `package ${folder} -> ${dependency}`;
    found.set(pair, { kind, count: 1, sites: [`${folder}/package.json`] });
  }
}

const homes = [
  ...targets.covers,
  ...Object.keys(targets.packages).map((folder) => `${folder}/`),
  ...Object.keys(targets.placement),
];
function hasHome(path) {
  const folder = path.includes("/") ? `${posix.dirname(path)}/` : "";
  return homes.some((home) =>
    home.endsWith("*") ? `${folder}*` === home : path.startsWith(home),
  );
}
const homeless = new Set();
for (const path of trackedFiles()) {
  if (hasHome(path)) continue;
  homeless.add(`${path.split("/").slice(0, -1).slice(0, 2).join("/")}/`);
}
for (const folder of homeless) {
  faults.push(`${folder}: no place. Add a prefix to placement in ${TARGETS}.`);
}

const tables = new Map();
for (const database of ["global", "regional"]) {
  const sql = readFileSync(
    join(
      root,
      `workers/platform/migrations-${database}/0001_current_schema.sql`,
    ),
    "utf8",
  );
  for (const match of sql.matchAll(
    /^create table (?:if not exists )?"?([a-z0-9_]+)"?/gim,
  )) {
    tables.set(match[1], { database, writers: {} });
  }
}
const WRITE =
  /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+"?([a-z0-9_]+)"?/g;
for (const path of tracked) {
  const from = areaOf(moduleOf(path));
  if (from === null) continue;
  for (const match of readFileSync(join(root, path), "utf8").matchAll(WRITE)) {
    const table = tables.get(match[1].toLowerCase());
    if (table === undefined) continue;
    (table.writers[from] ??= []).push(path);
  }
}
for (const [name, { writers }] of tables) {
  const owner = targets.tables[name];
  if (owner === undefined) {
    faults.push(`table ${name}: no owner. Add it to tables in ${TARGETS}.`);
    continue;
  }
  for (const [module, sites] of Object.entries(writers)) {
    if (module === owner) continue;
    found.set(`table ${name} (${owner}) <- ${module}`, {
      kind: "table",
      count: sites.length,
      sites,
    });
  }
}
for (const name of Object.keys(targets.tables)) {
  if (!tables.has(name)) {
    faults.push(`${TARGETS}: tables names ${name}, which no baseline has`);
  }
}

const LAYERS_PAGE = "docs/layers.md";
const LAYERS_PAGE_HEAD = `# The modules of the three layers

This page is made by \`node scripts/check-layers.mjs --areas --write\` from
\`scripts/layers.json\` and the tracked files. Do not edit it. \`pnpm lint\`
fails when the page is older than the map or the files: after a new folder, a
new table or a changed line of the map, write the page again. Each section is
one module, bottom-up: the foundation in its order, the areas, the surfaces
and the Workers ([ENG-02](specs/engineering/02-code-and-repository.md)). "Folders" gives the folders
that hold the source files of the module. The page gives no file counts, so a
new file in a known folder does not make it old; \`--areas\` with no option
prints the counts. "Packages" gives its workspace packages. "Tables" gives the D1
tables that the module owns; only the owner writes a table, and the contract
of an area writes the tables of its area. "Public files" gives the public
files and folders of an area that another area may import. The module
\`areas/<area>/contract\` is the contract package of an area: another area may
import each of its files. A module with no line for one of these has none.

`;

function moduleList(only, counts) {
  const modules = new Set([
    ...Object.values(targets.rules),
    ...Object.values(targets.files),
    ...Object.values(targets.packages),
    ...Object.values(targets.tables),
  ]);
  const selected = [...modules]
    .filter(hasLayer)
    .filter(
      (module) =>
        only === null || module === only || module === `areas/${only}`,
    )
    .sort(compareModules);
  const sections = [];
  for (const module of selected) {
    const lines = [`## ${module}`, ""];
    const files = tracked.filter((path) => moduleOf(path) === module);
    if (files.length > 0) {
      const folders = new Map();
      for (const path of files) {
        const folder = `${posix.dirname(path)}/`;
        folders.set(folder, (folders.get(folder) ?? 0) + 1);
      }
      lines.push(
        counts
          ? `- Files: ${files.length} in ${folders.size} folders`
          : `- Folders: ${folders.size}`,
      );
      for (const [folder, count] of [...folders].sort(([a], [b]) =>
        a < b ? -1 : 1,
      ))
        lines.push(counts ? `  - \`${folder}\` ${count}` : `  - \`${folder}\``);
    }
    const packages = Object.entries(targets.packages)
      .filter(([, owner]) => owner === module)
      .map(([folder]) => folder)
      .sort();
    if (packages.length > 0)
      lines.push(
        `- Packages: ${packages.map((folder) => `\`${folder}\``).join(", ")}`,
      );
    const owned = Object.entries(targets.tables)
      .filter(([, owner]) => owner === module)
      .map(([name]) => name)
      .sort();
    if (owned.length > 0)
      lines.push(
        `- Tables (${owned.length}): ${owned.map((name) => `\`${name}\``).join(", ")}`,
      );
    const contract = (targets.contracts ?? [])
      .filter((entry) =>
        targets.packages[entry] !== undefined
          ? targets.packages[entry] === module
          : entry.endsWith("/")
            ? tracked.some(
                (path) => path.startsWith(entry) && moduleOf(path) === module,
              )
            : moduleOf(entry) === module,
      )
      .sort();
    if (contract.length > 0)
      lines.push(
        `- Public files: ${contract.map((entry) => `\`${entry}\``).join(", ")}`,
      );
    sections.push(lines.join("\n"));
  }
  return sections.length === 0 ? "" : `${sections.join("\n\n")}\n`;
}

function totals(entries) {
  const sum = { upward: 0, areas: 0, order: 0, table: 0 };
  for (const { kind, count } of entries) sum[kind] += count;
  return sum;
}

const current = Object.fromEntries(
  [...found]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([pair, { count }]) => [pair, count]),
);

if (mode === "--report") {
  const sum = totals(found.values());
  console.log(
    `files ${tracked.length} | upward ${sum.upward} | areas ${sum.areas} | order ${sum.order} | table ${sum.table} | total ${sum.upward + sum.areas + sum.order + sum.table}`,
  );
  console.log(
    `through contracts ${throughContracts.files + throughContracts.packages} | public files ${throughContracts.files} | area packages ${throughContracts.packages}`,
  );
  for (const [pair, { kind, count }] of [...found].sort(
    (a, b) => b[1].count - a[1].count,
  )) {
    console.log(`${String(count).padStart(4)}  ${kind.padEnd(6)}  ${pair}`);
  }
  if (faults.length > 0) console.error(faults.join("\n"));
  process.exit(faults.length === 0 ? 0 : 1);
}

if (mode === "--areas") {
  const option = process.argv[3];
  const page = option === "--write" || option === "--check";
  const text = moduleList(
    option === undefined || option.startsWith("--") ? null : option,
    !page,
  );
  if (page) {
    const content = `${LAYERS_PAGE_HEAD}${text}`;
    const path = join(root, LAYERS_PAGE);
    if (option === "--write") {
      writeFileSync(path, content);
      console.log(`wrote ${LAYERS_PAGE}`);
      process.exit(0);
    }
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) {
      console.error(
        `${LAYERS_PAGE} is older than the map. Run node scripts/check-layers.mjs --areas --write.`,
      );
      process.exit(1);
    }
    console.log(`${LAYERS_PAGE} lists the map of today`);
    process.exit(0);
  }
  process.stdout.write(text);
  process.exit(text === "" ? 2 : 0);
}

if (mode === "--tables") {
  let shared = 0;
  for (const [name, { database, writers }] of [...tables].sort()) {
    const list = Object.entries(writers).sort(
      (a, b) => b[1].length - a[1].length,
    );
    if (list.length > 1) shared += 1;
    if (process.argv[3] === "--shared" && list.length < 2) continue;
    console.log(
      `${database.padEnd(8)} ${name.padEnd(44)} ${(targets.tables[name] ?? "no owner").padEnd(24)} ${list.map(([module, sites]) => `${module} ${sites.length}`).join(", ") || "no writer found"}`,
    );
  }
  console.log(
    `${tables.size} tables. ${shared} have writers in two or more modules.`,
  );
  process.exit(0);
}

if (mode === "--misfits") {
  const neutral = new Set([
    "foundation/std",
    "foundation/kernel",
    "foundation/contracts",
  ]);
  const share = Number(process.argv[3] ?? 0.6);
  const least = Number(process.argv[4] ?? 4);
  let count = 0;
  for (const [path, entry] of [...links].sort()) {
    const own = moduleOf(path);
    const list = Object.entries(entry)
      .filter(([module]) => !neutral.has(module))
      .sort((a, b) => b[1] - a[1]);
    const total = list.reduce((sum, [, n]) => sum + n, 0);
    const [top, n] = list[0] ?? [];
    if (top === undefined || top === own) continue;
    if (n < least || n / total < share) continue;
    count += 1;
    console.log(
      `${path}\n    ${own} (${entry[own] ?? 0} links), but ${top} has ${n} of ${total}`,
    );
  }
  console.log(`${count} of ${tracked.length} files.`);
  process.exit(0);
}

if (mode === "--list") {
  const entry = found.get(process.argv[3] ?? "");
  if (entry === undefined) {
    console.error(`no crossing "${process.argv[3] ?? ""}"`);
    process.exit(2);
  }
  console.log(entry.sites.join("\n"));
  process.exit(0);
}

if (faults.length > 0) {
  console.error(faults.join("\n"));
  process.exit(1);
}

const stored = existsSync(join(root, BASELINE))
  ? JSON.parse(readFileSync(join(root, BASELINE), "utf8"))
  : { crossings: {}, reasons: {} };
const reasons = stored.reasons ?? {};

function writeBaseline(crossings) {
  const sum = totals(
    Object.entries(crossings).map(([pair, count]) => ({
      kind: found.get(pair).kind,
      count,
    })),
  );
  const kept = Object.fromEntries(
    Object.keys(crossings)
      .filter((pair) => reasons[pair] !== undefined)
      .map((pair) => [pair, reasons[pair]]),
  );
  writeFileSync(
    join(root, BASELINE),
    `${JSON.stringify({ totals: sum, crossings, reasons: kept }, null, 2)}\n`,
  );
}

function unexplained(crossings) {
  return keysWithoutReason(Object.keys(crossings), reasons).map(
    (pair) =>
      `${pair}: no written reason. Add { "reason": "...", "fix": "..." } for it under reasons in ${BASELINE}.`,
  );
}

if (mode === "--init") {
  writeBaseline(current);
  console.log(`wrote ${BASELINE}: ${Object.keys(current).length} pairs`);
  process.exit(0);
}

const baseline = stored.crossings;
const grown = [];
for (const [pair, count] of Object.entries(current)) {
  const allowed = baseline[pair];
  if (allowed === undefined) {
    grown.push(
      `${pair}: a new ${found.get(pair).kind} crossing (${count}). First site: ${found.get(pair).sites[0]}`,
    );
  } else if (count > allowed) {
    grown.push(
      `${pair}: ${count} imports, the baseline allows ${allowed}. Run --list "${pair}" to see them.`,
    );
  }
}

if (mode === "--update") {
  if (grown.length > 0) {
    console.error(grown.join("\n"));
    console.error("A crossing grew, so the baseline is not changed.");
    process.exit(1);
  }
  writeBaseline(current);
  console.log(`wrote ${BASELINE}: ${Object.keys(current).length} pairs`);
  const missing = unexplained(current);
  if (missing.length > 0) {
    console.error(missing.join("\n"));
    process.exit(1);
  }
  process.exit(0);
}

if (grown.length > 0) {
  console.error(grown.join("\n"));
  console.error(
    'An import may only go down the layers. Use a port: the lower module defines an interface, and the higher one gives the implementation. Only the owner of a table writes it: call a function of the owner. See docs/specs/engineering/02-code-and-repository.md, "The three layers".',
  );
  process.exit(1);
}
const stale = Object.keys(reasons).filter(
  (pair) => current[pair] === undefined,
);
const missing = [
  ...unexplained(current),
  ...stale.map(
    (pair) =>
      `${pair}: a reason for a crossing that is gone. Run node scripts/check-layers.mjs --update.`,
  ),
];
if (missing.length > 0) {
  console.error(missing.join("\n"));
  process.exit(1);
}
const lower = Object.entries(baseline).filter(
  ([pair, allowed]) => (current[pair] ?? 0) < allowed,
);
if (lower.length > 0) {
  console.log(
    `${lower.length} pairs are below their baseline. Run node scripts/check-layers.mjs --update.`,
  );
}
