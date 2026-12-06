// Compares the output folders of two journey runs with the engine identity
// removed (Refactor 18, steps 11 to 13: a Rust change keeps the samples).
// Every SHA-256 digest becomes "<sha>": the controller hashes, the bundle and
// run identities, the checkpoint digests and the digest file names. JSON in a
// string is opened, a recording pack is inflated and its records compared,
// and compressed sizes (`byteLength`) are left out. Each remaining difference
// is reported by its path pattern, with array indices as [].
//
//   node scripts/production-simulation/compare-journey-outputs.mjs \
//     <before folder> <after folder> <report.json>
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { inflateRawSync } from "node:zlib";

const [before, after, reportPath] = process.argv.slice(2);
const SHA = /[0-9a-f]{64}/g;
const DROP = new Set(["byteLength"]);

function files(root) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(root, path));
    }
  };
  walk(root);
  return out.sort();
}

function text(value) {
  if (value.startsWith('{"kind":"recording-pack"')) {
    const boundary = value.indexOf("\n");
    const header = normalize(JSON.parse(value.slice(0, boundary)));
    const decoded = inflateRawSync(
      Buffer.from(value.slice(boundary + 1), "base64"),
    ).toString("utf8");
    return { header, records: decoded.split("\n").map(text) };
  }
  if (value.startsWith("{") || value.startsWith("[")) {
    try {
      return normalize(JSON.parse(value));
    } catch {
      // not JSON
    }
  }
  return value.replace(SHA, "<sha>");
}

function normalize(value) {
  if (typeof value === "string") return text(value);
  if (Array.isArray(value)) return value.map(normalize);
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [key, inner] of Object.entries(value))
      if (!DROP.has(key)) out[key.replace(SHA, "<sha>")] = normalize(inner);
    return out;
  }
  return value;
}

function diff(a, b, path, out) {
  if (Object.is(a, b)) return;
  if (
    typeof a !== typeof b ||
    a === null ||
    b === null ||
    typeof a !== "object"
  ) {
    out.push({ path, a, b });
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push({ path, a: "<shape>", b: "<shape>" });
    return;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length)
      out.push({ path: `${path}.length`, a: a.length, b: b.length });
    for (let i = 0; i < Math.min(a.length, b.length); i += 1)
      diff(a[i], b[i], `${path}[]`, out);
    return;
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(key in a))
      out.push({ path: `${path}.${key}`, a: "<absent>", b: "<present>" });
    else if (!(key in b))
      out.push({ path: `${path}.${key}`, a: "<present>", b: "<absent>" });
    else diff(a[key], b[key], `${path}.${key}`, out);
  }
}

function load(path) {
  const raw = readFileSync(path, "utf8");
  if (raw.startsWith('{"kind":"recording-pack"')) return text(raw);
  if (!path.endsWith(".json")) return raw.replace(SHA, "<sha>");
  try {
    return normalize(JSON.parse(raw));
  } catch {
    return raw
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          return normalize(JSON.parse(line));
        } catch {
          return line.replace(SHA, "<sha>");
        }
      });
  }
}

// Files whose names hold a digest are grouped by the name without it, and
// each group is compared as a sorted list of contents.
function groups(root) {
  const map = new Map();
  for (const file of files(root)) {
    if (
      file.endsWith(".log") ||
      file.endsWith(".pack") ||
      file.endsWith(".index")
    )
      continue;
    const key = file.replace(SHA, "<sha>");
    (map.get(key) ?? map.set(key, []).get(key)).push(load(join(root, file)));
  }
  for (const [key, list] of map)
    map.set(
      key,
      list.length === 1
        ? list[0]
        : list
            .map((v) => JSON.stringify(v))
            .sort()
            .map((v) => JSON.parse(v)),
    );
  return map;
}

const a = groups(before);
const b = groups(after);
const report = { onlyBefore: [], onlyAfter: [], equal: 0, differ: {} };
for (const key of a.keys()) if (!b.has(key)) report.onlyBefore.push(key);
for (const key of b.keys()) if (!a.has(key)) report.onlyAfter.push(key);
for (const key of [...a.keys()].filter((k) => b.has(k))) {
  const out = [];
  diff(a.get(key), b.get(key), "$", out);
  if (out.length === 0) {
    report.equal += 1;
    continue;
  }
  const patterns = {};
  for (const { path, a: va, b: vb } of out) {
    const entry = (patterns[path] ??= { count: 0, example: [va, vb] });
    entry.count += 1;
  }
  for (const entry of Object.values(patterns))
    entry.example = entry.example.map((v) => {
      const t = typeof v === "string" ? v : JSON.stringify(v);
      return t !== undefined && t.length > 160
        ? `${t.slice(0, 80)}…(${t.length})`
        : v;
    });
  report.differ[key] = patterns;
}
writeFileSync(reportPath, `${JSON.stringify(report, null, 1)}\n`);
console.log(
  JSON.stringify({
    equal: report.equal,
    differ: Object.keys(report.differ),
    onlyBefore: report.onlyBefore,
    onlyAfter: report.onlyAfter,
  }),
);
