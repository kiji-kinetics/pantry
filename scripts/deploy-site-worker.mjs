#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import {
  readWranglerProfile,
  requireReleaseTarget,
} from "./worker-environment.mjs";
import { uploadProductionWorker } from "./release-stamp.mjs";

const [file, ...options] = process.argv.slice(2);
if (file === undefined || file.startsWith("--"))
  throw new Error("Name the Wrangler file of the Worker to deploy");
let wranglerFrom;
let dryRun = false;
for (let index = 0; index < options.length; index += 1) {
  if (options[index] === "--dry-run") dryRun = true;
  else if (options[index] === "--wrangler-from" && options[index + 1])
    wranglerFrom = options[(index += 1)];
  else
    throw new Error(
      `Unsupported option: ${options[index]}. Only --wrangler-from <folder> and --dry-run are accepted.`,
    );
}

const profile = resolve(process.cwd(), file);
const config = readWranglerProfile(profile);
requireReleaseTarget(config);
console.log(`deploy: ${config.name}${dryRun ? " [dry-run]" : ""}`);
process.exitCode = uploadProductionWorker({
  label: config.name,
  directory:
    wranglerFrom === undefined
      ? dirname(profile)
      : resolve(process.cwd(), wranglerFrom),
  args: ["deploy", "--config", profile, ...(dryRun ? ["--dry-run"] : [])],
});
