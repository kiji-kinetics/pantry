// The shop-gateway builds of a release and the gateway source that they come from.
// `build.sh` stamps each local build with a hash of the gateway source, and
// `pack.mjs` writes that hash into the packed install script, so that the
// production installer names the source of the builds that it serves. A
// production upload takes a set only when it comes from the source of the
// checkout that it deploys.
// Usage: node services/shop-gateway/gateway-set.mjs source
//        node services/shop-gateway/gateway-set.mjs stamp <source at the start of the build>
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const GATEWAY_TARGETS = [
  "aarch64-apple-darwin",
  "aarch64-unknown-linux-musl",
  "x86_64-unknown-linux-musl",
];

const STAMP_FILE = "source.json";
const SOURCE_LINE = /^# Gateway source: ([0-9a-f]{64})$/mu;
const PATH_ENTRY = /\bpath\s*=\s*"([^"]+)"/gu;

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function gatewayBinary(directory, target) {
  return join(directory, target, "shop-gateway");
}

/** The first 12 characters of a source hash, for a message. */
export function shortSource(source) {
  return source === null ? "none" : source.slice(0, 12);
}

/** The crates that a manifest names by path, relative to the root. */
function pathDependencies(root, folder) {
  const manifest = readFileSync(join(root, folder, "Cargo.toml"), "utf8");
  return [...manifest.matchAll(PATH_ENTRY)]
    .map((match) => posix.normalize(posix.join(folder, match[1])))
    .filter((crate) => existsSync(join(root, crate, "Cargo.toml")));
}

/**
 * A hash of each file that a gateway build reads: the gateway crate, each
 * crate that it or the workspace names by path, the workspace manifest, the
 * lock file and the toolchain file. It reads the working tree, so a change
 * that is not committed changes the hash too.
 */
export function gatewaySourceHash(root) {
  const crates = new Set();
  const queue = ["crates/shop-gateway", ...pathDependencies(root, ".")];
  while (queue.length > 0) {
    const crate = queue.pop();
    if (crates.has(crate)) continue;
    crates.add(crate);
    queue.push(...pathDependencies(root, crate));
  }
  const listed = spawnSync(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      "Cargo.toml",
      "Cargo.lock",
      "rust-toolchain.toml",
      ...crates,
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (listed.status !== 0)
    throw new Error(`git ls-files failed in ${root}: ${listed.stderr}`);
  const files = [...new Set(listed.stdout.split("\0").filter(Boolean))].sort();
  const hash = createHash("sha256");
  for (const file of files) {
    const path = join(root, file);
    if (existsSync(path))
      hash.update(`${file}\0${sha256(readFileSync(path))}\n`);
  }
  return hash.digest("hex");
}

/**
 * The gateway source of the local builds in `directory`, or the reason that
 * they have none. A set counts only when each binary still has the digest
 * that its stamp records.
 */
export function readGatewaySet(directory) {
  const missing = GATEWAY_TARGETS.filter((target) => {
    const binary = gatewayBinary(directory, target);
    return !existsSync(binary) || statSync(binary).size === 0;
  });
  if (missing.length === GATEWAY_TARGETS.length)
    return { source: null, problem: "there are no local builds" };
  if (missing.length > 0)
    return {
      source: null,
      problem: `there is no local build for ${missing.join(", ")}`,
    };
  const stampPath = join(directory, STAMP_FILE);
  let stamp = null;
  try {
    stamp = JSON.parse(readFileSync(stampPath, "utf8"));
  } catch {
    return { source: null, problem: "the local builds have no source stamp" };
  }
  const changed = GATEWAY_TARGETS.filter(
    (target) =>
      sha256(readFileSync(gatewayBinary(directory, target))) !==
      stamp?.digests?.[target],
  );
  if (changed.length > 0)
    return {
      source: null,
      problem: `the local build for ${changed.join(", ")} is not the build that its stamp names`,
    };
  if (!/^[0-9a-f]{64}$/u.test(String(stamp.source)))
    return { source: null, problem: "the source stamp names no source" };
  return { source: stamp.source, problem: null };
}

/** Removes the stamp, so that a set that is half written never counts. */
export function removeGatewayStamp(directory) {
  rmSync(join(directory, STAMP_FILE), { force: true });
}

/** Records that the binaries in `directory` come from `source`. */
export function writeGatewayStamp(directory, source) {
  const digests = Object.fromEntries(
    GATEWAY_TARGETS.map((target) => [
      target,
      sha256(readFileSync(gatewayBinary(directory, target))),
    ]),
  );
  writeFileSync(
    join(directory, STAMP_FILE),
    `${JSON.stringify({ source, digests }, null, 2)}\n`,
  );
}

/** Writes the gateway source into an install script. */
export function withInstallSource(script, source) {
  return script.replace("__GATEWAY_SOURCE__", source);
}

/** The gateway source that an install script names, or null. */
export function installSource(script) {
  return script.match(SOURCE_LINE)?.[1] ?? null;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const root = resolve(import.meta.dirname, "../..");
  const [command, started] = process.argv.slice(2);
  if (command === "source") {
    console.log(gatewaySourceHash(root));
  } else if (command === "stamp" && started !== undefined) {
    if (gatewaySourceHash(root) !== started)
      throw new Error(
        "The gateway source changed during the build. Run `bash services/shop-gateway/build.sh` again.",
      );
    writeGatewayStamp(resolve(import.meta.dirname, "dist"), started);
    console.log(
      `ok      shop-gateway builds of gateway source ${shortSource(started)}`,
    );
  } else {
    throw new Error("Usage: gateway-set.mjs source | stamp <source>");
  }
}
