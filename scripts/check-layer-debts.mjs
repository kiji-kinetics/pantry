#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  areaOf,
  coveredSourceFiles,
  crossingKind,
  importStatementsOf,
  isPublic,
  keysWithoutReason,
  layerOf,
  linkCounter,
  moduleOf as moduleOfFile,
  packageFile,
  relativeResolver,
  root,
  targets,
  workspaceImport,
} from "./lib/layers.mjs";

const BASELINE = "scripts/layer-debts-ratchet.json";
const SCRIPT = "scripts/check-layer-debts.mjs";

const KINDS = [
  "env-merge",
  "foundation-misfit",
  "table-read",
  "surface-nonpublic",
  "area-package",
  "worker-logic",
  "interpolated-table",
  "portal-default",
  "contract-runtime",
];

function moduleOf(path) {
  return areaOf(moduleOfFile(path));
}

const mode = process.argv[2] ?? "check";
if (!["check", "--update", "--init", "--report"].includes(mode)) {
  console.error(`unknown argument ${mode}`);
  process.exit(2);
}

function mayNotImport(from, to) {
  return crossingKind(from, to) !== null;
}

const tracked = coveredSourceFiles();
const known = new Set(tracked);
const resolveRelative = relativeResolver(known);
const texts = new Map(
  tracked.map((path) => [path, readFileSync(join(root, path), "utf8")]),
);

function resolveImport(path, specifier) {
  if (specifier.startsWith(".")) {
    const file = resolveRelative(path, specifier);
    const module = file === null ? null : moduleOf(file);
    return module === null ? null : { file, module, package: null };
  }
  const named = workspaceImport(specifier);
  if (named === null) return null;
  const { entry, subpath } = named;
  const file = packageFile(entry, subpath, known);
  return {
    file,
    module: (file === null ? null : moduleOf(file)) ?? areaOf(entry.module),
    package: entry,
  };
}

const imports = new Map();
for (const path of tracked) {
  const list = [];
  for (const { specifier, dynamic } of importStatementsOf(texts.get(path))) {
    const target = resolveImport(path, specifier);
    if (target !== null) list.push({ specifier, target, dynamic });
  }
  imports.set(path, list);
}

const PAGE_TABLES = new Set(targets.wiring?.pageTables ?? []);
const PREVIEWS = targets.wiring?.previews ?? [];
const isPreview = (path) => PREVIEWS.some((folder) => path.startsWith(folder));
const DEVELOPMENT_LOADS = new Set(
  Object.entries(targets.wiring?.developmentLoads ?? {})
    .filter(([, reason]) => typeof reason === "string" && reason !== "")
    .map(([load]) => load),
);

const previewLeaks = [];
for (const [path, list] of imports) {
  if (isPreview(path)) continue;
  for (const { target } of list) {
    if (target.file === null || !isPreview(target.file)) continue;
    const load = `${path} -> ${target.file}`;
    if (!DEVELOPMENT_LOADS.has(load)) previewLeaks.push(load);
  }
}

const found = new Map(KINDS.map((kind) => [kind, new Map()]));

function record(kind, key, site, weight = 1) {
  const keys = found.get(kind);
  const entry = keys.get(key) ?? { count: 0, sites: [] };
  entry.count += weight;
  entry.sites.push(site);
  keys.set(key, entry);
}

function lineOf(text, index) {
  let line = 1;
  for (let at = text.indexOf("\n"); at !== -1 && at < index;) {
    line += 1;
    at = text.indexOf("\n", at + 1);
  }
  return line;
}

const MERGE = /^declare\s+module\s+["']([^"']+)["']\s*\{/gm;
const mergedClasses = [];
for (const path of tracked) {
  const text = texts.get(path);
  if (!text.includes("declare module")) continue;
  const from = moduleOf(path);
  if (from === null) continue;
  for (const match of text.matchAll(MERGE)) {
    const target = resolveImport(path, match[1]);
    if (target === null || !mayNotImport(target.module, from)) continue;
    record(
      "env-merge",
      `merges ${from} -> ${target.module}`,
      `${path}:${lineOf(text, match.index)} -> ${match[1]}`,
    );
    const end = text.indexOf("\n}", match.index);
    const block = text.slice(match.index, end === -1 ? undefined : end);
    for (const bound of block.matchAll(/<([A-Z]\w*)>/g)) {
      mergedClasses.push({ name: bound[1], file: path });
    }
  }
}

const HANDLERS = new Set([
  "constructor",
  "fetch",
  "alarm",
  "webSocketMessage",
  "webSocketClose",
  "webSocketError",
]);
const MEMBER = /^ {2}(?:async\s+)?([a-zA-Z_]\w*)\s*(?:<[^>\n]*>)?\(/gm;

function classIn(file, name) {
  const text = texts.get(file);
  const start = new RegExp(
    `^(?:export\\s+)?(?:abstract\\s+)?class\\s+${name}\\b`,
    "m",
  ).exec(text);
  if (start === null) return null;
  const end = text.indexOf("\n}", start.index);
  const body = text.slice(start.index, end === -1 ? undefined : end);
  const base = /\bextends\s+([A-Za-z_]\w*)/.exec(
    body.slice(0, body.indexOf("{")),
  );
  return { body, base: base === null ? null : base[1] };
}

function declaringFile(file, name) {
  if (classIn(file, name) !== null) return file;
  const clause = new RegExp(
    `import\\s+(?:type\\s+)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["']([^"']+)["']`,
  ).exec(texts.get(file));
  if (clause === null) return null;
  const target = resolveImport(file, clause[1]);
  return target?.file != null && classIn(target.file, name) !== null
    ? target.file
    : null;
}

const mergedMethods = new Map();
const classFiles = new Set();
for (const { name, file } of mergedClasses) {
  let at = declaringFile(file, name);
  let className = name;
  for (let depth = 0; at !== null && depth < 12; depth += 1) {
    const declared = classIn(at, className);
    if (declared === null) break;
    classFiles.add(at);
    for (const member of declared.body.matchAll(MEMBER)) {
      if (HANDLERS.has(member[1])) continue;
      const files = mergedMethods.get(member[1]) ?? new Set();
      files.add(at);
      mergedMethods.set(member[1], files);
    }
    if (declared.base === null) break;
    className = declared.base;
    at = declaringFile(at, className);
  }
}
const methodModule = new Map(
  [...mergedMethods]
    .filter(([, files]) => files.size === 1)
    .map(([name, files]) => [name, moduleOf([...files][0])]),
);
if (methodModule.size > 0) {
  const names = [...methodModule.keys()].join("|");
  const DECLARED = new RegExp(
    `^\\s+(?:readonly\\s+|async\\s+)*(${names})\\??\\s*(?:<[^>\\n]*>)?(?::|=[^=>]|\\([^)]*\\)\\s*(?::|\\{))`,
    "gm",
  );
  for (const [path, text] of texts) {
    if (classFiles.has(path)) continue;
    for (const match of text.matchAll(DECLARED)) methodModule.delete(match[1]);
  }
}
if (methodModule.size > 0) {
  const CALLED = new RegExp(
    `\\.(${[...methodModule.keys()].join("|")})\\(`,
    "g",
  );
  for (const [path, text] of texts) {
    const from = moduleOf(path);
    if (from === null) continue;
    const seen = new Set();
    for (const match of text.matchAll(CALLED)) {
      const module = methodModule.get(match[1]);
      if (seen.has(match[1]) || !mayNotImport(from, module)) continue;
      seen.add(match[1]);
      record(
        "env-merge",
        `methods ${from} -> ${module}`,
        `${match[1]} ${path}:${lineOf(text, match.index)}`,
      );
    }
  }
  for (const [key, entry] of found.get("env-merge")) {
    if (!key.startsWith("methods ")) continue;
    entry.count = new Set(entry.sites.map((site) => site.split(" ")[0])).size;
  }
}

const NEUTRAL = new Set([
  "foundation/std",
  "foundation/kernel",
  "foundation/contracts",
]);
const MISFIT_SHARE = 0.6;
const MISFIT_LINKS = 4;
const { links, link } = linkCounter();
for (const [path, list] of imports) {
  const from = moduleOf(path);
  if (from === null) continue;
  for (const { target } of list) {
    if (target.file === null || target.file === path) continue;
    link(path, target.module);
    link(target.file, from);
  }
}
for (const [path, entry] of [...links].sort()) {
  const own = moduleOf(path);
  if (own === null || layerOf(own) !== "foundation") continue;
  const list = Object.entries(entry)
    .filter(([module]) => !NEUTRAL.has(module))
    .sort((a, b) => b[1] - a[1]);
  const total = list.reduce((sum, [, count]) => sum + count, 0);
  const [top, count] = list[0] ?? [];
  if (top === undefined || top === own) continue;
  if (count < MISFIT_LINKS || count / total < MISFIT_SHARE) continue;
  if (!["areas", "surfaces"].includes(layerOf(top))) continue;
  record(
    "foundation-misfit",
    `links ${own}`,
    `${path}: ${top} has ${count} of ${total} links`,
  );
}

const WORDS = {
  "areas/brain": ["brain", "memory", "evals"],
  "areas/cafe": ["cafe"],
  "areas/commerce": ["commerce", "payout", "payouts", "checkout"],
  "areas/devices": ["devices", "device"],
  "areas/inbox": ["inbox", "mailbox"],
  "areas/integrations": ["integrations", "jev", "typesafe"],
  "areas/kitchen": ["kitchen", "bakery", "bake", "recipe", "recipes"],
  "areas/organisation": ["onboarding"],
  "areas/billing": ["billing", "stripe"],
  "surfaces/email": ["email", "mail", "gmail"],
  "surfaces/slack": ["slack"],
  "surfaces/voice": ["voice"],
  "surfaces/webhooks": ["webhooks", "webhook"],
  "surfaces/whatsapp": ["whatsapp"],
};
const wordOwner = new Map(
  Object.entries(WORDS).flatMap(([module, words]) =>
    words.map((word) => [word, module]),
  ),
);
function pathInCover(path) {
  const cover = targets.covers
    .filter((folder) => path.startsWith(folder))
    .sort((a, b) => b.length - a.length)[0];
  return cover === undefined ? path : path.slice(cover.length);
}
for (const path of tracked) {
  const own = moduleOf(path);
  if (own === null || layerOf(own) !== "foundation") continue;
  const word = pathInCover(path)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .find((part) => wordOwner.has(part));
  if (word === undefined) continue;
  record(
    "foundation-misfit",
    `names ${own}`,
    `${path}: "${word}" names ${wordOwner.get(word)}`,
  );
}

const READ = /(?<!DELETE\s+)\b(?:FROM|JOIN)\s+"?([a-z0-9_]+)"?/g;
for (const path of tracked) {
  const from = moduleOf(path);
  if (from === null) continue;
  const text = texts.get(path);
  for (const match of text.matchAll(READ)) {
    const owner = targets.tables[match[1]];
    if (owner === undefined || !mayNotImport(from, owner)) continue;
    record(
      "table-read",
      `reads ${from} -> ${owner}`,
      `${path}:${lineOf(text, match.index)} ${match[1]}`,
    );
  }
}

for (const [path, list] of imports) {
  const from = moduleOf(path);
  if (from === null) continue;
  for (const { specifier, target, dynamic } of list) {
    if (
      layerOf(from) === "surfaces" &&
      target.file !== null &&
      layerOf(target.module) === "areas" &&
      !isPublic(target.file) &&
      !(dynamic && PAGE_TABLES.has(path)) &&
      !isPreview(path)
    ) {
      record(
        "surface-nonpublic",
        `imports ${from} -> ${target.module}`,
        `${path} -> ${target.file}`,
      );
    }
    if (
      layerOf(from) === "areas" &&
      target.package !== null &&
      layerOf(target.package.module) === "areas" &&
      areaOf(target.package.module) !== from &&
      !target.package.contract &&
      !(target.file !== null && isPublic(target.file))
    ) {
      record(
        "area-package",
        `imports ${from} -> ${target.package.name}`,
        `${path} -> ${specifier}`,
      );
    }
  }
}

const BRANCH = /^\s*(?:\}\s*else\s+)?(?:if|for|while|switch)\s*\(/m;
for (const path of tracked) {
  const module = moduleOf(path);
  if (module === null || layerOf(module) !== "workers") continue;
  const text = texts.get(path);
  if (/^export\s+default\b/m.test(text)) continue;
  if (/^(?:export\s+)?(?:abstract\s+)?class\s+\w/m.test(text)) continue;
  if (!BRANCH.test(text)) continue;
  const lines = text.split("\n").length - 1;
  record("worker-logic", `files ${module}`, `${path}: ${lines} lines`);
  record("worker-logic", `lines ${module}`, `${path}: ${lines} lines`, lines);
}

const INTERPOLATED =
  /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+"?\$\{/g;
for (const path of tracked) {
  const module = moduleOf(path);
  if (module === null) continue;
  const text = texts.get(path);
  for (const match of text.matchAll(INTERPOLATED)) {
    record(
      "interpolated-table",
      `writes ${module}`,
      `${path}:${lineOf(text, match.index)}`,
    );
  }
}

const ruleKeys = Object.keys(targets.rules).sort((a, b) => b.length - a.length);
for (const path of tracked) {
  if (targets.files[path] !== undefined) continue;
  const rule = ruleKeys.find((prefix) => path.startsWith(prefix));
  if (rule === undefined || !targets.covers.includes(rule)) continue;
  record("portal-default", `files ${targets.rules[rule]}`, path);
}

const CONTRACTS_RANK = targets.foundationOrder.indexOf("contracts");
for (const path of tracked) {
  const own = moduleOfFile(path);
  if (own === null || layerOf(own) !== "areas" || !isPublic(path)) continue;
  for (const { specifier, typeOnly } of importStatementsOf(texts.get(path))) {
    if (typeOnly) continue;
    const target = resolveImport(path, specifier);
    if (target === null || layerOf(target.module) !== "foundation") continue;
    const name = target.module.slice("foundation/".length);
    if (targets.foundationOrder.indexOf(name) <= CONTRACTS_RANK) continue;
    record(
      "contract-runtime",
      `imports ${areaOf(own)} -> ${target.module}`,
      `${path} -> ${specifier}`,
    );
  }
}

function totalsOf(counts) {
  const totals = {};
  for (const [kind, keys] of Object.entries(counts)) {
    const units = {};
    for (const [key, count] of Object.entries(keys)) {
      const unit = key.slice(0, key.indexOf(" "));
      units[unit] = (units[unit] ?? 0) + count;
    }
    totals[kind] = units;
  }
  return totals;
}

function summary(units) {
  return Object.entries(units)
    .map(([unit, count]) => `${count} ${unit}`)
    .join(", ");
}

const current = Object.fromEntries(
  KINDS.map((kind) => [
    kind,
    Object.fromEntries(
      [...found.get(kind)]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, { count }]) => [key, count]),
    ),
  ]).filter(([, keys]) => Object.keys(keys).length > 0),
);

if (previewLeaks.length > 0) {
  console.error(
    `A file outside a preview folder imports a preview file. A preview page may import an area file because no product page loads it (\`wiring\` in scripts/layers.json).\n${previewLeaks.map((leak) => `    ${leak}`).join("\n")}`,
  );
  process.exit(1);
}

if (mode === "--report") {
  const kind = process.argv[3];
  if (kind === undefined) {
    for (const [name, units] of Object.entries(totalsOf(current))) {
      console.log(`${name}: ${summary(units)}`);
      for (const [key, count] of Object.entries(current[name])) {
        console.log(`${String(count).padStart(6)}  ${key}`);
      }
    }
    process.exit(0);
  }
  if (!KINDS.includes(kind)) {
    console.error(`no kind "${kind}". The kinds: ${KINDS.join(", ")}`);
    process.exit(2);
  }
  for (const [key, { count, sites }] of [...found.get(kind)].sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    console.log(`${key}: ${count}`);
    for (const site of sites) console.log(`    ${site}`);
  }
  process.exit(0);
}

const stored = existsSync(join(root, BASELINE))
  ? JSON.parse(readFileSync(join(root, BASELINE), "utf8"))
  : { kinds: {} };
const storedKinds = stored.kinds ?? {};

function writeBaseline(counts) {
  const kinds = Object.fromEntries(
    Object.entries(counts).map(([kind, keys]) => [
      kind,
      {
        reason: storedKinds[kind]?.reason ?? "",
        fix: storedKinds[kind]?.fix ?? "",
        ...(storedKinds[kind]?.accepted === undefined
          ? {}
          : { accepted: storedKinds[kind].accepted }),
        counts: keys,
      },
    ]),
  );
  writeFileSync(
    join(root, BASELINE),
    `${JSON.stringify({ totals: totalsOf(counts), kinds }, null, 2)}\n`,
  );
}

function unexplained(counts) {
  return keysWithoutReason(Object.keys(counts), storedKinds).map(
    (kind) =>
      `${kind}: no written reason. Add "reason" and "fix" for it under kinds in ${BASELINE}.`,
  );
}

function siteName(site) {
  return site.replace(/^(\S+?):\d+/, "$1");
}

function acceptedCounts() {
  const faults = [];
  const totals = {};
  for (const [kind, { accepted }] of Object.entries(storedKinds)) {
    if (accepted === undefined) continue;
    const present = new Map();
    for (const { sites } of found.get(kind)?.values() ?? []) {
      for (const site of sites) {
        const name = siteName(site);
        present.set(name, (present.get(name) ?? 0) + 1);
      }
    }
    totals[kind] = 0;
    for (const group of accepted) {
      if (typeof group.reason !== "string" || group.reason === "") {
        faults.push(`${kind}: an accepted group has no reason.`);
      }
      for (const [site, count] of Object.entries(group.sites ?? {})) {
        const left = present.get(site) ?? 0;
        if (left < count) {
          faults.push(
            `${kind}: the accepted site "${site}" is ${count} in ${BASELINE}, and the tree has ${left} not yet named. Lower or remove it.`,
          );
        }
        present.set(site, left - count);
        totals[kind] += count;
      }
    }
  }
  if (faults.length > 0) {
    console.error(faults.join("\n"));
    process.exit(1);
  }
  return totals;
}

if (mode === "--init") {
  writeBaseline(current);
  console.log(`wrote ${BASELINE}: ${Object.keys(current).length} kinds`);
  const missing = unexplained(current);
  if (missing.length > 0) {
    console.error(missing.join("\n"));
    process.exit(1);
  }
  process.exit(0);
}

const grown = [];
const grownKinds = new Set();
let lower = 0;
for (const [kind, keys] of Object.entries(current)) {
  const allowed = storedKinds[kind]?.counts ?? {};
  for (const [key, count] of Object.entries(keys)) {
    if (allowed[key] === undefined) {
      grown.push(
        `${kind}: a new key "${key}" (${count}). First site: ${found.get(kind).get(key).sites[0]}`,
      );
      grownKinds.add(kind);
    } else if (count > allowed[key]) {
      grown.push(
        `${kind}: "${key}" is ${count}, the baseline allows ${allowed[key]}. Run node ${SCRIPT} --report ${kind} to see each one.`,
      );
      grownKinds.add(kind);
    } else if (count < allowed[key]) lower += 1;
  }
}
for (const [kind, { counts }] of Object.entries(storedKinds)) {
  for (const key of Object.keys(counts ?? {})) {
    if (current[kind]?.[key] === undefined) lower += 1;
  }
}

if (grown.length > 0) {
  console.error(grown.join("\n"));
  for (const kind of grownKinds) {
    const fix = storedKinds[kind]?.fix;
    if (typeof fix === "string" && fix !== "") {
      console.error(`The fix for ${kind}: ${fix}`);
    }
  }
  console.error(
    `A kind of layer crossing that the layer check does not count grew. ${BASELINE} gives the reason and the fix of each kind. A count goes up only by hand in that file, with a decision of the owner.`,
  );
  if (mode === "--update") {
    console.error("A count grew, so the baseline is not changed.");
  }
  process.exit(1);
}

if (mode === "--update") {
  writeBaseline(current);
  console.log(`wrote ${BASELINE}: ${Object.keys(current).length} kinds`);
}

const missing = unexplained(current);
if (missing.length > 0) {
  console.error(missing.join("\n"));
  process.exit(1);
}
if (mode === "check") {
  if (lower > 0) {
    console.log(
      `${lower} counts are below their baseline. Run node ${SCRIPT} --update.`,
    );
  }
  const accepted = acceptedCounts();
  console.log(
    `layer debts, none grew: ${Object.entries(totalsOf(current))
      .map(
        ([kind, units]) =>
          `${kind} ${summary(units)}${accepted[kind] === undefined ? "" : ` (${accepted[kind]} accepted by design)`}`,
      )
      .join("; ")}`,
  );
}
