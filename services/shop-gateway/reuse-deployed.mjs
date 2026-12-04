// Populates services/shop-gateway/dist without Docker when the gateway crate is
// unchanged, so a Portal-only deploy can pack apps/portal/dist/shop-gateway and
// pass requireGatewayBuilds.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { GATEWAY_TARGETS } from "./check-pack.mjs";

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
        `The live shop-gateway install script lacks a valid SHA-256 digest for ${target}. Run \`bash services/shop-gateway/build.sh\` instead.`,
      );
    }
    digests[target] = match[1];
  }
  return digests;
}

/**
 * Ensures all three shop-gateway targets exist in `distDirectory`.
 * Reuses a complete local set as-is; if any target is missing, downloads the
 * matching set from the production origin and verifies every SHA-256 digest.
 */
export async function ensureShopGatewayBinaries({
  distDirectory,
  origin,
  fetchImpl = fetch,
}) {
  const hasAllLocal = GATEWAY_TARGETS.every((target) => {
    const file = join(distDirectory, target, "shop-gateway");
    return existsSync(file) && statSync(file).size > 0;
  });
  if (hasAllLocal) {
    return { source: "local", targets: [...GATEWAY_TARGETS], digests: {} };
  }

  const base = requireHttpsOrigin(origin);
  const installUrl = `${base}/shop-gateway/install.sh`;
  const installResponse = await fetchImpl(installUrl);
  if (!installResponse.ok) {
    throw new Error(
      `Failed to fetch ${installUrl} (HTTP ${installResponse.status}). Run \`bash services/shop-gateway/build.sh\` instead.`,
    );
  }
  const digests = parseGatewayDigests(await installResponse.text());

  for (const target of GATEWAY_TARGETS) {
    const binaryUrl = `${base}/shop-gateway/${target}/shop-gateway`;
    const response = await fetchImpl(binaryUrl);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch ${binaryUrl} (HTTP ${response.status}). Run \`bash services/shop-gateway/build.sh\` instead.`,
      );
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== digests[target]) {
      throw new Error(
        `SHA-256 mismatch for ${binaryUrl}: expected ${digests[target]}, got ${actual}. Run \`bash services/shop-gateway/build.sh\` instead.`,
      );
    }
    const targetDirectory = join(distDirectory, target);
    mkdirSync(targetDirectory, { recursive: true });
    const staged = join(targetDirectory, `.shop-gateway.${process.pid}.tmp`);
    writeFileSync(staged, bytes, { mode: 0o755 });
    renameSync(staged, join(targetDirectory, "shop-gateway"));
  }
  return {
    source: "production",
    origin: base,
    targets: [...GATEWAY_TARGETS],
    digests,
  };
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
