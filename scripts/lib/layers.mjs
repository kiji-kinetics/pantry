import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const TARGETS = "scripts/layers.json";
export const targets = JSON.parse(readFileSync(join(root, TARGETS), "utf8"));

const rules = Object.entries(targets.rules).sort(
  ([a], [b]) => b.length - a.length,
);

export function isContractModule(module) {
  return /^areas\/[^/]+\/contract$/.test(module ?? "");
}

export function areaOf(module) {
  return isContractModule(module)
    ? module.slice(0, -"/contract".length)
    : module;
}

export function moduleOf(path) {
  const exact = targets.files[path];
  if (exact !== undefined) return exact;
  for (const [prefix, module] of rules) {
    if (path.startsWith(prefix)) return module;
  }
  return null;
}

const packageFolders = Object.entries(targets.packages).sort(
  ([a], [b]) => b.length - a.length,
);

export function moduleOrPackageOf(path) {
  return (
    moduleOf(path) ??
    packageFolders.find(([folder]) => path.startsWith(`${folder}/`))?.[1] ??
    null
  );
}

const workspacePackages = new Map();
const packagesByFolderName = new Map();
for (const [folder, module] of Object.entries(targets.packages)) {
  const manifestPath = join(root, folder, "package.json");
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const entry = {
    folder,
    module,
    name: manifest.name ?? folder,
    exports: manifest.exports ?? null,
    contract:
      (targets.contracts ?? []).includes(folder) || isContractModule(module),
  };
  workspacePackages.set(entry.name, entry);
  packagesByFolderName.set(posix.basename(folder), entry);
}

const WORKSPACE = /^(@[a-z0-9-]+\/([a-z0-9-]+))(\/.*)?$/;

export function workspaceImport(specifier) {
  const match = WORKSPACE.exec(specifier);
  if (match === null) return null;
  const entry =
    workspacePackages.get(match[1]) ?? packagesByFolderName.get(match[2]);
  if (entry === undefined) return null;
  return { entry, subpath: `.${match[3] ?? ""}` };
}

export function packageFile(entry, subpath, known) {
  const candidates = [];
  const exportsMap =
    entry.exports !== null && typeof entry.exports === "object"
      ? entry.exports
      : typeof entry.exports === "string"
        ? { ".": entry.exports }
        : {};
  for (const [key, value] of Object.entries(exportsMap)) {
    const target =
      typeof value === "string"
        ? value
        : (value?.default ?? value?.import ?? value?.types);
    if (typeof target !== "string") continue;
    if (key === subpath) candidates.push(target);
    else if (key.includes("*")) {
      const [head, tail] = key.split("*");
      if (
        subpath.startsWith(head) &&
        subpath.endsWith(tail) &&
        subpath.length >= head.length + tail.length
      ) {
        const middle = subpath.slice(head.length, subpath.length - tail.length);
        candidates.push(target.replace("*", middle));
      }
    }
  }
  candidates.push(subpath, `./src/${subpath.slice(2)}`);
  for (const candidate of candidates) {
    const base = posix.normalize(posix.join(entry.folder, candidate));
    for (const path of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ]) {
      if (known.has(path)) return path;
    }
  }
  return null;
}

const layerRank = new Map(targets.layers.map((layer, index) => [layer, index]));
const orderRank = new Map(
  targets.foundationOrder.map((name, index) => [`foundation/${name}`, index]),
);

export function layerOf(module) {
  return module.slice(0, module.indexOf("/"));
}

export function hasLayer(module) {
  return layerRank.has(layerOf(module));
}

export function compareModules(a, b) {
  return (
    layerRank.get(layerOf(a)) - layerRank.get(layerOf(b)) ||
    (orderRank.get(a) ?? 0) - (orderRank.get(b) ?? 0) ||
    (a < b ? -1 : 1)
  );
}

export function crossingKind(from, to, missingOrder = () => {}) {
  if (from === to) return null;
  const fromLayer = layerOf(from);
  const toLayer = layerOf(to);
  if (layerRank.get(fromLayer) < layerRank.get(toLayer)) return "upward";
  if (fromLayer === "areas" && toLayer === "areas") {
    return isContractModule(to) ? null : "areas";
  }
  if (fromLayer === "foundation" && toLayer === "foundation") {
    const a = orderRank.get(from);
    const b = orderRank.get(to);
    if (a === undefined || b === undefined) {
      missingOrder(a === undefined ? from : to);
      return null;
    }
    return a < b ? "order" : null;
  }
  return null;
}

export const publicPaths = (targets.contracts ?? []).filter(
  (path) => targets.packages[path] === undefined,
);
export function isPublic(path) {
  return (
    isContractModule(moduleOf(path)) ||
    publicPaths.some((entry) =>
      entry.endsWith("/") ? path.startsWith(entry) : path === entry,
    )
  );
}

export function linkCounter() {
  const links = new Map();
  return {
    links,
    link(path, module) {
      const entry = links.get(path) ?? {};
      entry[module] = (entry[module] ?? 0) + 1;
      links.set(path, entry);
    },
  };
}

export function keysWithoutReason(keys, reasons) {
  return keys.filter(
    (key) =>
      typeof reasons[key]?.reason !== "string" ||
      reasons[key].reason.trim() === "" ||
      typeof reasons[key]?.fix !== "string" ||
      reasons[key].fix.trim() === "",
  );
}

export function trackedFiles(...paths) {
  return execFileSync("git", ["ls-files", "--", ...paths], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .filter((path) => path !== "");
}

export function coveredSourceFiles() {
  return trackedFiles(...targets.covers).filter(
    (path) =>
      /\.(ts|tsx)$/.test(path) &&
      !path.endsWith(".d.ts") &&
      !/\/generated\//.test(path) &&
      existsSync(join(root, path)),
  );
}

const IMPORT =
  /(?:import|export)(\s+type)?\s[^'";]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|(?<![\w$.])import\s*["']([^"']+)["']/g;

export function importStatementsOf(text) {
  return [...text.matchAll(IMPORT)].map((match) => ({
    specifier: match[2] ?? match[3] ?? match[4],
    typeOnly: match[1] !== undefined,
    dynamic: match[3] !== undefined,
  }));
}

export function importsOf(text) {
  return importStatementsOf(text).map(({ specifier }) => specifier);
}

export function relativeResolver(known) {
  return (from, specifier) => {
    const base = posix.normalize(posix.join(posix.dirname(from), specifier));
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ]) {
      if (known.has(candidate)) return candidate;
    }
    return null;
  };
}
