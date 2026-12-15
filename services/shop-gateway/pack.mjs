// Writes the install script and the gateway binaries into the Portal's assets, so that a
// shop computer installs the version that the deployed Worker serves.
// Usage: node services/shop-gateway/pack.mjs <output folder>
// A target with no build gets no binary, and the script says so on that computer. The
// script names the gateway source only when the builds carry a valid stamp (gateway-set.mjs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  GATEWAY_TARGETS,
  gatewayBinary,
  readGatewaySet,
  sha256,
  withInstallSource,
} from "./gateway-set.mjs";

const dist = resolve(import.meta.dirname, "dist");
const output = resolve(process.argv[2]);
let script = readFileSync(resolve(import.meta.dirname, "install.sh"), "utf8");
mkdirSync(output, { recursive: true });
for (const target of GATEWAY_TARGETS) {
  const binary = gatewayBinary(dist, target);
  if (!existsSync(binary)) continue;
  const bytes = readFileSync(binary);
  mkdirSync(join(output, target), { recursive: true });
  writeFileSync(gatewayBinary(output, target), bytes);
  script = script.replace(`__DIGEST_${target}__`, sha256(bytes));
}
const { source } = readGatewaySet(dist);
if (source !== null) script = withInstallSource(script, source);
writeFileSync(join(output, "install.sh"), script, { mode: 0o755 });
