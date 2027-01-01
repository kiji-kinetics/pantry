import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GATEWAY_TARGETS, RECORD_FILE, sha256 } from "./builds.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(process.argv[2]);
let script = readFileSync(resolve(here, "install.sh"), "utf8");
mkdirSync(output, { recursive: true });
for (const target of GATEWAY_TARGETS) {
  const binary = join(here, "dist", target, "shop-gateway");
  if (!existsSync(binary)) continue;
  const bytes = readFileSync(binary);
  mkdirSync(join(output, target), { recursive: true });
  writeFileSync(join(output, target, "shop-gateway"), bytes);
  script = script.replace(`__DIGEST_${target}__`, sha256(bytes));
}
writeFileSync(join(output, "install.sh"), script, { mode: 0o755 });
writeFileSync(
  join(output, "setup-panels.sh"),
  readFileSync(join(here, "setup-panels.sh")),
  { mode: 0o755 },
);
const record = join(here, "dist", RECORD_FILE);
if (existsSync(record))
  writeFileSync(join(output, RECORD_FILE), readFileSync(record));
