// Fills services/shop-gateway/dist without Docker when the gateway source did not change, so a
// Portal-only deploy can pack apps/portal/dist/shop-gateway and pass requireGatewayBuilds.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GATEWAY_TARGETS,
  RECORD_FILE,
  buildRecordProblem,
  gatewaySourceDigest,
  parseBuildRecord,
  sha256,
  writeBuildRecord,
} from "./builds.mjs";

const BUILD_FIRST =
  "Run `bash services/shop-gateway/build.sh` (it needs Docker), then deploy again.";

/**
 * Ensures that `distDirectory` holds the three shop gateway builds of the gateway source of
 * this checkout. It keeps a local set whose record names this source. Otherwise it downloads
 * the live set when the live record names this source, and checks each SHA-256 digest.
 * Otherwise it refuses: only build.sh makes builds of a new source.
 */
export async function ensureShopGatewayBinaries({
  distDirectory,
  origin,
  fetchImpl = fetch,
  sourceDigest = gatewaySourceDigest(),
}) {
  const localProblem = buildRecordProblem(distDirectory, sourceDigest);
  if (localProblem === null)
    return { source: "local", sourceDigest, targets: [...GATEWAY_TARGETS] };

  const base = requireHttpsOrigin(origin);
  const recordUrl = `${base}/shop-gateway/${RECORD_FILE}`;
  const recordResponse = await fetchImpl(recordUrl);
  const live = recordResponse.ok
    ? parseBuildRecord(await recordResponse.text())
    : null;
  if (live?.source !== sourceDigest)
    throw new Error(
      `No shop gateway builds of this gateway source (${sourceDigest.slice(0, 12)}) exist. Local: ${localProblem}. Live: ${live === null ? `${recordUrl} is not a build record` : `the builds come from gateway source ${live.source.slice(0, 12)}`}. ${BUILD_FIRST}`,
    );

  // If a download fails, no record may stay next to a mix of old and new builds.
  rmSync(join(distDirectory, RECORD_FILE), { force: true });
  for (const target of GATEWAY_TARGETS) {
    const binaryUrl = `${base}/shop-gateway/${target}/shop-gateway`;
    const response = await fetchImpl(binaryUrl);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch ${binaryUrl} (HTTP ${response.status}). ${BUILD_FIRST}`,
      );
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = sha256(bytes);
    if (actual !== live.builds[target]) {
      throw new Error(
        `SHA-256 mismatch for ${binaryUrl}: expected ${live.builds[target]}, got ${actual}. ${BUILD_FIRST}`,
      );
    }
    const targetDirectory = join(distDirectory, target);
    mkdirSync(targetDirectory, { recursive: true });
    const staged = join(targetDirectory, `.shop-gateway.${process.pid}.tmp`);
    writeFileSync(staged, bytes, { mode: 0o755 });
    renameSync(staged, join(targetDirectory, "shop-gateway"));
  }
  writeBuildRecord(distDirectory, sourceDigest);
  return {
    source: "production",
    origin: base,
    sourceDigest,
    targets: [...GATEWAY_TARGETS],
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
