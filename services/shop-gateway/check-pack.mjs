// Checks that a Portal build holds each shop gateway build with its digest in the install script,
// and that the builds come from the gateway source of this checkout. A production upload without
// them serves an installer that fails on every shop computer, or a gateway older than the release.
// Usage: node services/shop-gateway/check-pack.mjs <Portal dist>/shop-gateway
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  GATEWAY_TARGETS,
  buildRecordProblem,
  gatewaySourceDigest,
  sha256,
} from "./builds.mjs";

/** The targets that the packed install script cannot install. */
function missingGatewayBuilds(directory) {
  const script = join(directory, "install.sh");
  if (!existsSync(script)) return [...GATEWAY_TARGETS];
  const text = readFileSync(script, "utf8");
  return GATEWAY_TARGETS.filter((target) => {
    const binary = join(directory, target, "shop-gateway");
    if (!existsSync(binary)) return true;
    return !text.includes(
      `TARGET=${target}; WANT='${sha256(readFileSync(binary))}'`,
    );
  });
}

export function requireGatewayBuilds(directory) {
  const missing = missingGatewayBuilds(directory);
  if (missing.length > 0)
    throw new Error(
      `The Portal build has no shop gateway build for ${missing.join(", ")}, so the installer would fail on those computers. Run \`bash services/shop-gateway/build.sh\`, then \`pnpm portal:build\`, and deploy again.`,
    );
  const problem = buildRecordProblem(directory, gatewaySourceDigest());
  if (problem !== null)
    throw new Error(
      `The Portal build does not prove that its shop gateway builds come from the gateway source of this checkout: ${problem}. Run \`bash services/shop-gateway/build.sh\`, then \`pnpm portal:build\`, and deploy again.`,
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (process.argv.length !== 3)
    throw new Error("Provide the packed shop-gateway directory to check.");
  requireGatewayBuilds(resolve(process.argv[2]));
  console.log(
    "ok      shop gateway builds, their digests and their source match this checkout",
  );
}
