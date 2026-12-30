import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const GATEWAY_TARGETS = [
  "aarch64-apple-darwin",
  "aarch64-unknown-linux-musl",
  "x86_64-unknown-linux-musl",
];

export const RECORD_FILE = "source.json";

const root = resolve(import.meta.dirname, "../..");
const DIGEST = /^[0-9a-f]{64}$/u;
const WORKSPACE_FILES = ["Cargo.toml", "rust-toolchain.toml"];

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function gatewaySourceDigest() {
  const hash = createHash("sha256");
  const files = [
    ...WORKSPACE_FILES.filter((file) => existsSync(join(root, file))),
    ...sourceFiles(crateFolders("crates/shop-gateway")),
  ];
  for (const file of files)
    hash.update(`${file}\0${sha256(readFileSync(join(root, file)))}\n`);
  for (const entry of lockedPackages(
    readFileSync(join(root, "Cargo.lock"), "utf8"),
  ))
    hash.update(`Cargo.lock\0${entry}\n`);
  return hash.digest("hex");
}

function crateFolders(start) {
  const folders = [start];
  for (const folder of folders) {
    const manifest = readFileSync(join(root, folder, "Cargo.toml"), "utf8");
    for (const [, path] of manifest.matchAll(
      /\{[^}]*\bpath\s*=\s*"([^"]+)"/gu,
    )) {
      const dependency = posix.normalize(posix.join(folder, path));
      if (!folders.includes(dependency)) folders.push(dependency);
    }
  }
  return folders;
}

function sourceFiles(folders) {
  const listed = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ...folders,
    ],
    { cwd: root, encoding: "utf8" },
  );
  const files = new Set(
    listed
      .split("\0")
      .filter((file) => file !== "" && existsSync(join(root, file))),
  );
  return [...files].sort();
}

function lockedPackages(lock) {
  const packages = lock
    .split(/^\[\[package\]\]$/mu)
    .slice(1)
    .map((text) => {
      const entry = text.trim();
      const list = entry.match(/^dependencies = \[([^\]]*)\]/mu)?.[1] ?? "";
      return {
        entry,
        name: entry.match(/^name = "([^"]+)"/mu)?.[1],
        version: entry.match(/^version = "([^"]+)"/mu)?.[1],
        dependencies: [...list.matchAll(/"([^"]+)"/gu)].map(([, name]) => name),
      };
    });
  const needed = new Set();
  const visit = (reference) => {
    const [name, version] = reference.split(" ");
    const matches = packages.filter(
      (item) =>
        item.name === name &&
        (version === undefined || item.version === version),
    );
    if (matches.length === 0)
      throw new Error(`Cargo.lock has no entry for ${reference}.`);
    for (const item of matches) {
      if (needed.has(item)) continue;
      needed.add(item);
      item.dependencies.forEach(visit);
    }
  };
  visit("shop-gateway");
  return [...needed].map((item) => item.entry).sort();
}

export function writeBuildRecord(directory, source) {
  const builds = Object.fromEntries(
    GATEWAY_TARGETS.map((target) => [
      target,
      sha256(readFileSync(join(directory, target, "shop-gateway"))),
    ]),
  );
  writeFileSync(
    join(directory, RECORD_FILE),
    `${JSON.stringify({ source, builds }, null, 2)}\n`,
  );
}

export function parseBuildRecord(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const isDigest = (item) => typeof item === "string" && DIGEST.test(item);
  if (
    !isDigest(value?.source) ||
    !GATEWAY_TARGETS.every((target) => isDigest(value.builds?.[target]))
  )
    return null;
  return {
    source: value.source,
    builds: Object.fromEntries(
      GATEWAY_TARGETS.map((target) => [target, value.builds[target]]),
    ),
  };
}

export function buildRecordProblem(directory, source) {
  const file = join(directory, RECORD_FILE);
  const record = existsSync(file)
    ? parseBuildRecord(readFileSync(file, "utf8"))
    : null;
  if (record === null)
    return `the builds have no ${RECORD_FILE}, so nothing names their source`;
  if (record.source !== source)
    return `the builds come from gateway source ${record.source.slice(0, 12)}, and this checkout has ${source.slice(0, 12)}`;
  const changed = GATEWAY_TARGETS.filter((target) => {
    const binary = join(directory, target, "shop-gateway");
    return (
      !existsSync(binary) ||
      sha256(readFileSync(binary)) !== record.builds[target]
    );
  });
  if (changed.length > 0)
    return `the build for ${changed.join(", ")} is not the build that ${RECORD_FILE} names`;
  return null;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [command, directory, started, ...rest] = process.argv.slice(2);
  if (command === "source" && directory === undefined) {
    console.log(gatewaySourceDigest());
  } else if (command === "record" && started && rest.length === 0) {
    if (gatewaySourceDigest() !== started)
      throw new Error(
        "The gateway source changed during the build, so the builds may mix two versions. Run build.sh again.",
      );
    writeBuildRecord(resolve(directory), started);
  } else {
    throw new Error(
      "Usage: builds.mjs source, or builds.mjs record <builds folder> <source digest at the start of the build>",
    );
  }
}
