#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const COMMERCE_DIRECTORIES = [
  "services/commerce",
  "apps/storefront",
  "packages/commerce-contracts",
  "packages/commerce-client",
  "packages/commerce-query-sqlite",
  "packages/checkout",
];
const COMMERCE_RUNTIME_DIRECTORIES = ["services/commerce", "apps/storefront"];
const ENGINES = [
  { label: "Commerce", directories: COMMERCE_DIRECTORIES, runtime: COMMERCE_RUNTIME_DIRECTORIES, client: "@kiji-kinetics/commerce-client" },
  {
    label: "the ledger engine",
    directories: ["services/ledger", "packages/ledger-contracts", "packages/ledger-client"],
    runtime: ["services/ledger"],
    client: "@kiji-kinetics/ledger-client",
  },
];
const NEUTRAL_DIRECTORIES = ["packages/std", "packages/type-utils", "packages/contract-schema"];

const ALLOWED = new Map();

const COMMERCE_CORE = "services/commerce/src";
const CLOUDFLARE_ADAPTERS = new Set([
  "services/commerce/src/worker.ts",
  "services/commerce/src/durable-object-database.ts",
  "services/commerce/src/catalog-snapshots.ts",
]);
const CLOUDFLARE_NAMES = new Set([
  "DurableObject", "DurableObjectState", "DurableObjectStorage", "DurableObjectNamespace",
  "DurableObjectStub", "DurableObjectId", "DurableObjectTransaction", "R2Bucket", "R2Object",
  "R2ObjectBody", "KVNamespace", "D1Database", "Queue", "MessageBatch", "ExecutionContext",
  "ScheduledController", "Hyperdrive", "Fetcher", "HTMLRewriter", "WebSocketPair", "caches",
]);
const COMMERCE_PLUGINS = "services/commerce/src/plugins";
const pluginDirectory = (path) => {
  const match = path.match(/^services\/commerce\/src\/plugins\/([^/]+)\//);
  return match === null ? null : `${COMMERCE_PLUGINS}/${match[1]}`;
};

const PLATFORM_ROUTES = /^(?:services\/platform\/src|foundation\/[^/]+|(?:areas|surfaces)\/[^/]+\/server)\/control\/routes\/|^foundation\/control\/worker\/routes\//;
const PLATFORM_ROUTE_FREE = /^(?:services\/platform\/src|foundation\/[^/]+|(?:areas|surfaces)\/[^/]+\/server)\/(?:actors|slack|chat)\/|^surfaces\/slack\/server\/[^/]+$/;

const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIPPED = /(^|\/)(node_modules|dist|public|wasm-pkg|generated|output|\.artifacts)\//;

const within = (path, directories) => directories.some((directory) => path === directory || path.startsWith(`${directory}/`));
const isCommerce = (path) => within(path, COMMERCE_DIRECTORIES);
const engineOf = (path) => ENGINES.find((engine) => within(path, engine.directories)) ?? null;
const isNeutral = (path) => within(path, NEUTRAL_DIRECTORIES);

const packages = workspacePackages();
const exportMaps = new Map();
const enginePackages = new Map([...packages].flatMap(([name, directory]) => (engineOf(directory) === null ? [] : [[name, engineOf(directory)]])));
const neutralPackages = new Set([...packages].filter(([, directory]) => isNeutral(directory)).map(([name]) => name));
const runtimePackages = new Set([...packages].filter(([, directory]) => within(directory, engineOf(directory)?.runtime ?? [])).map(([name]) => name));

const crossings = new Map();
const report = (file, line, _target, message) => {
  const list = crossings.get(file) ?? [];
  list.push(`${file}:${line} ${message}`);
  crossings.set(file, list);
};

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  .split("\n")
  .filter((file) => file && !SKIPPED.test(file) && !file.startsWith("docs/") && existsSync(join(root, file)));

const pluginTables = new Map();
for (const file of files) {
  const plugin = pluginDirectory(file);
  if (plugin === null || file !== `${plugin}/schema.ts`) continue;
  for (const [, table] of readFileSync(join(root, file), "utf8").matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/g))
    pluginTables.set(table, plugin);
}
const pluginTableReference =
  pluginTables.size === 0
    ? null
    : new RegExp(`\\b(?:FROM|JOIN|INTO|UPDATE|EXISTS)\\s+(${[...pluginTables.keys()].sort((a, b) => b.length - a.length).join("|")})\\b`, "g");

let checkedSources = 0;
for (const file of files) {
  if (SOURCE.test(file)) {
    checkedSources += 1;
    checkSource(file);
  } else if (file.endsWith("package.json")) {
    checkManifest(file);
  } else if (file.endsWith("Cargo.toml") && isCommerce(file)) {
    checkCargoManifest(file);
  }
}

const failures = [];
for (const [file, list] of crossings) {
  const allowed = ALLOWED.get(file)?.count ?? 0;
  if (list.length > allowed) failures.push(...list);
  else if (list.length < allowed)
    failures.push(`${file} has ${list.length} crossings; lower its count in scripts/check-runtime-boundary.mjs from ${allowed}`);
}
for (const file of ALLOWED.keys())
  if (!crossings.has(file)) failures.push(`${file} no longer crosses; remove its entry from scripts/check-runtime-boundary.mjs`);
for (const failure of failures) console.error(failure);
if (failures.length) process.exit(1);
const allowedCount = [...ALLOWED.values()].reduce((sum, entry) => sum + entry.count, 0);
console.log(
  `runtime boundary: ${checkedSources} source files checked; ${enginePackages.size} engine packages depend on no Pantry package; ${allowedCount} existing crossings in ${ALLOWED.size} files, no new one`,
);

function checkSource(file) {
  const text = readFileSync(join(root, file), "utf8");
  const lineOf = (position) => text.slice(0, position).split("\n").length;
  const { importedFiles } = ts.preProcessFile(text, true, true);
  const engine = engineOf(file);
  const commerceEngine = engine !== null;
  const neutral = isNeutral(file);
  for (const { fileName: specifier, pos } of importedFiles) {
    const line = lineOf(pos);
    if (specifier.startsWith(".")) {
      const target = repositoryPath(file, specifier);
      if (target === null) continue;
      const plugin = pluginDirectory(target);
      if (PLATFORM_ROUTE_FREE.test(file) && PLATFORM_ROUTES.test(target))
        report(file, line, specifier, `imports the route file ${target}; move the shared code out of control/routes/`);
      if (plugin !== null && !within(file, [plugin]) && target !== `${plugin}/index.ts`)
        report(file, line, specifier, `imports ${target}; take the plugin through ${plugin}/index.ts`);
      if (commerceEngine || neutral) {
        if (!allowedFromEngine(target, neutral, engine))
          report(file, line, specifier, `imports ${target}, outside ${engine?.label ?? "the neutral packages"}`);
      } else if (within(target, engineOf(target)?.runtime ?? [])) {
        const owner = engineOf(target);
        report(file, line, specifier, `imports ${owner.label} source ${target}; use ${owner.client} or the built Worker`);
      }
      continue;
    }
    const name = packageName(specifier);
    if (!packages.has(name)) continue;
    if (PLATFORM_ROUTE_FREE.test(file)) {
      const target = packageFile(specifier);
      if (target !== null && PLATFORM_ROUTES.test(target))
        report(file, line, specifier, `imports the route file ${target}; move the shared code out of control/routes/`);
    }
    if (commerceEngine && enginePackages.get(name) !== engine && !neutralPackages.has(name))
      report(file, line, specifier, `imports ${name}, a package outside ${engine.label}`);
    else if (neutral && !neutralPackages.has(name)) report(file, line, specifier, `imports ${name} from a neutral package`);
    else if (!commerceEngine && runtimePackages.has(name))
      report(file, line, specifier, `imports ${name}, the runtime source of ${enginePackages.get(name).label}; use ${enginePackages.get(name).client} or the built Worker`);
  }
  if (PLATFORM_ROUTES.test(file))
    for (const match of text.matchAll(/\.prepare\(/g))
      report(file, lineOf(match.index), "prepare", "runs a D1 query in a route file; move the query to a data/ module");
  if (within(file, [COMMERCE_CORE]) && !CLOUDFLARE_ADAPTERS.has(file)) checkCloudflareNames(file, text, lineOf, importedFiles);
  if (within(file, [COMMERCE_CORE]) && pluginTableReference !== null)
    for (const match of text.matchAll(pluginTableReference)) {
      const owner = pluginTables.get(match[1]);
      if (owner !== undefined && !within(file, [owner]))
        report(file, lineOf(match.index), match[1], `names ${match[1]}, a table of ${owner}; read it through ${owner}/index.ts`);
    }
  if (!commerceEngine && !neutral) return;
  for (const match of text.matchAll(/["'`](\.\.\/[^"'`\s$]+)["'`]/g)) {
    const target = repositoryPath(file, match[1]);
    if (target !== null && !allowedFromEngine(target, neutral, engine))
      report(file, lineOf(match.index), match[1], `refers to ${target}, outside ${engine?.label ?? "the neutral packages"}`);
  }
}

function checkCloudflareNames(file, text, lineOf, importedFiles) {
  for (const { fileName: specifier, pos } of importedFiles)
    if (specifier.startsWith("cloudflare:"))
      report(file, lineOf(pos), specifier, `imports ${specifier}; only a Cloudflare adapter may (CLOUDFLARE_ADAPTERS)`);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node) => {
    if (ts.isIdentifier(node) && CLOUDFLARE_NAMES.has(node.text) && !isMemberName(node))
      report(file, lineOf(node.getStart(source)), node.text, `names ${node.text}, a Cloudflare runtime API; only a Cloudflare adapter may (CLOUDFLARE_ADAPTERS)`);
    node.forEachChild(visit);
  };
  visit(source);
}

function isMemberName(node) {
  const parent = node.parent;
  return (
    ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) && parent.name === node) ||
    ((ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node)
  );
}

function checkManifest(file) {
  const directory = dirname(file);
  const manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
  const engine = engineOf(directory);
  const commerceEngine = engine !== null;
  const neutral = isNeutral(directory);
  const line = (name) => readFileSync(join(root, file), "utf8").split("\n").findIndex((text) => text.includes(`"${name}"`)) + 1;
  for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (!packages.has(name)) continue;
      if (commerceEngine && enginePackages.get(name) !== engine && !neutralPackages.has(name))
        report(file, line(name), name, `depends on ${name}, a package outside ${engine.label}`);
      else if (neutral && !neutralPackages.has(name)) report(file, line(name), name, `depends on ${name} from a neutral package`);
      else if (!commerceEngine && !neutral && runtimePackages.has(name))
        report(file, line(name), name, `depends on ${name}, the runtime source of ${enginePackages.get(name).label}; use the built Worker`);
    }
  }
}

function checkCargoManifest(file) {
  const text = readFileSync(join(root, file), "utf8");
  for (const match of text.matchAll(/path\s*=\s*"([^"]+)"/g)) {
    const target = normalize(join(dirname(file), match[1]));
    if (!isCommerce(target))
      report(file, text.slice(0, match.index).split("\n").length, match[1], `depends on the crate at ${target}, outside Commerce`);
  }
}

function allowedFromEngine(target, fromNeutral, engine) {
  if (!target.includes("/")) return true;
  if (target.startsWith("node_modules/")) return true;
  return fromNeutral || engine === null ? isNeutral(target) : within(target, engine.directories) || isNeutral(target);
}

function repositoryPath(file, specifier) {
  const absolute = resolve(root, dirname(file), specifier.replace(/[?#].*$/, ""));
  const path = relative(root, absolute);
  return path.startsWith("..") ? null : path;
}

function packageName(specifier) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function packageFile(specifier) {
  const name = packageName(specifier);
  const directory = packages.get(name);
  if (!exportMaps.has(name)) exportMaps.set(name, JSON.parse(readFileSync(join(root, directory, "package.json"), "utf8")).exports ?? {});
  const subpath = `.${specifier.slice(name.length)}`;
  for (const [key, value] of Object.entries(exportMaps.get(name))) {
    const target = typeof value === "string" ? value : value?.default;
    if (typeof target !== "string") continue;
    const [head, tail] = key.split("*");
    if (tail === undefined) {
      if (key === subpath) return normalize(join(directory, target));
    } else if (subpath.startsWith(head) && subpath.endsWith(tail) && subpath.length >= key.length - 1) {
      return normalize(join(directory, target.replace("*", subpath.slice(head.length, subpath.length - tail.length))));
    }
  }
  return null;
}

function workspacePackages() {
  const globs = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")
    .split("\n")
    .map((line) => line.match(/^\s+-\s+(\S+)\s*$/)?.[1])
    .filter((glob) => glob !== undefined && !glob.includes("@"));
  const directories = globs.flatMap((glob) =>
    glob.endsWith("/*")
      ? readdirSync(join(root, glob.slice(0, -2)), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => `${glob.slice(0, -2)}/${entry.name}`)
      : [glob],
  );
  const result = new Map();
  for (const directory of directories) {
    const manifest = join(root, directory, "package.json");
    if (existsSync(manifest)) result.set(JSON.parse(readFileSync(manifest, "utf8")).name, directory);
  }
  return result;
}
