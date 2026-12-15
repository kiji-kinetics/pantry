// Checks that a Portal build holds each shop gateway build with its digest in the install
// script, and that the builds come from the gateway source of this checkout. A production
// upload without them serves an installer that fails on every shop computer, or a gateway
// that is older or newer than the Pantry that it talks to.
// Usage: node services/shop-gateway/check-pack.mjs <Portal dist>/shop-gateway
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  GATEWAY_TARGETS,
  gatewayBinary,
  gatewaySourceHash,
  installSource,
  sha256,
  shortSource,
} from "./gateway-set.mjs";

/** The targets that the packed install script cannot install. */
function missingGatewayBuilds(directory, script) {
  if (script === null) return [...GATEWAY_TARGETS];
  return GATEWAY_TARGETS.filter((target) => {
    const binary = gatewayBinary(directory, target);
    if (!existsSync(binary)) return true;
    const digest = sha256(readFileSync(binary));
    return !script.includes(`TARGET=${target}; WANT='${digest}'`);
  });
}

/** Refuses a packed shop-gateway folder that is not complete or not from `source`. */
export function requireGatewayBuilds(directory, source) {
  const path = join(directory, "install.sh");
  const script = existsSync(path) ? readFileSync(path, "utf8") : null;
  const missing = missingGatewayBuilds(directory, script);
  if (missing.length > 0)
    throw new Error(
      `The Portal build has no shop gateway build for ${missing.join(", ")}, so the installer would fail on those computers. Run \`bash services/shop-gateway/build.sh\`, then \`pnpm portal:build\`, and deploy again.`,
    );
  const packed = installSource(script);
  if (packed !== source)
    throw new Error(
      `The Portal build packs shop gateway builds of gateway source ${shortSource(packed)}, but this checkout has gateway source ${shortSource(source)}. Run \`bash services/shop-gateway/build.sh\`, then \`pnpm portal:build\`, and deploy again.`,
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (process.argv.length !== 3)
    throw new Error("Provide the packed shop-gateway directory to check.");
  requireGatewayBuilds(
    resolve(process.argv[2]),
    gatewaySourceHash(resolve(import.meta.dirname, "../..")),
  );
  console.log(
    "ok      shop gateway builds, digests and gateway source match the install script",
  );
}
