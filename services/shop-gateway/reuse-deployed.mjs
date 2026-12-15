// Fills services/shop-gateway/dist for a Portal-only deploy without Docker, so that the
// deploy can pack apps/portal/dist/shop-gateway and pass requireGatewayBuilds. It takes
// a set only when the set comes from the gateway source of this checkout: first the
// local builds, then the builds that production serves. Else the person must build.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  GATEWAY_TARGETS,
  gatewayBinary,
  installSource,
  readGatewaySet,
  removeGatewayStamp,
  sha256,
  shortSource,
  writeGatewayStamp,
} from "./gateway-set.mjs";

const BUILD = "Run `bash services/shop-gateway/build.sh`, then deploy again.";

/**
 * Extracts the expected SHA-256 digest of each gateway target from a deployed
 * shop-gateway install.sh script.
 */
export function parseGatewayDigests(installScript) {
  const digests = {};
  for (const target of GATEWAY_TARGETS) {
    const pattern = new RegExp(
      `TARGET=${escapeRegex(target)};\\s*WANT='([0-9a-f]{64})'`,
      "u",
    );
    const match = installScript.match(pattern);
    if (match === null) {
      throw new Error(
        `The live shop-gateway install script lacks a valid SHA-256 digest for ${target}. ${BUILD}`,
      );
    }
    digests[target] = match[1];
  }
  return digests;
}

/**
 * Ensures that `distDirectory` holds the three gateway builds of `source`.
 * Reuses the local set when its stamp names `source`. Else it downloads the
 * set that `origin` serves, when that install script names `source`, checks
 * each SHA-256 digest and replaces the local set. Else it refuses.
 * `local` says why the local set was not used, or is null.
 */
export async function ensureShopGatewayBinaries({
  distDirectory,
  origin,
  source,
  fetchImpl = fetch,
}) {
  const local = readGatewaySet(distDirectory);
  if (local.source === source) return { from: "local", local: null };
  const localProblem =
    local.problem ??
    `the local builds come from gateway source ${shortSource(local.source)}`;

  const base = requireHttpsOrigin(origin);
  const installUrl = `${base}/shop-gateway/install.sh`;
  const installResponse = await fetchImpl(installUrl);
  if (!installResponse.ok) {
    throw new Error(
      `Failed to fetch ${installUrl} (HTTP ${installResponse.status}). ${BUILD}`,
    );
  }
  const script = await installResponse.text();
  const digests = parseGatewayDigests(script);
  const live = installSource(script);
  if (live !== source) {
    throw new Error(
      `No shop-gateway builds come from this gateway source (${shortSource(source)}): ${localProblem}, and ${base} serves builds of gateway source ${shortSource(live)}. ${BUILD}`,
    );
  }

  const downloads = [];
  for (const target of GATEWAY_TARGETS) {
    const binaryUrl = `${base}/shop-gateway/${target}/shop-gateway`;
    const response = await fetchImpl(binaryUrl);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch ${binaryUrl} (HTTP ${response.status}). ${BUILD}`,
      );
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = sha256(bytes);
    if (actual !== digests[target]) {
      throw new Error(
        `SHA-256 mismatch for ${binaryUrl}: expected ${digests[target]}, got ${actual}. ${BUILD}`,
      );
    }
    downloads.push([target, bytes]);
  }
  removeGatewayStamp(distDirectory);
  for (const [target, bytes] of downloads) {
    const targetDirectory = join(distDirectory, target);
    mkdirSync(targetDirectory, { recursive: true });
    const staged = join(targetDirectory, `.shop-gateway.${process.pid}.tmp`);
    writeFileSync(staged, bytes, { mode: 0o755 });
    renameSync(staged, gatewayBinary(distDirectory, target));
  }
  writeGatewayStamp(distDirectory, source);
  return { from: "production", origin: base, local: localProblem };
}

function requireHttpsOrigin(origin) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(`Invalid shop-gateway reuse origin: ${origin}`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`shop-gateway reuse requires an HTTPS origin: ${origin}`);
  }
  return url.origin;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
