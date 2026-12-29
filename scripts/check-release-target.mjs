#!/usr/bin/env node
// The release guard (Plan 93) for a Worker that deploys with plain
// `deploy-site-worker.mjs`: the docs site and the shop. It refuses a Wrangler
// profile whose Worker is not a Pantry Worker, or that has a workers.dev
// address, a preview address or a route other than its custom domain. It also
// reads the release source, so a refused release stops before the build; the
// upload (`deploy-site-worker.mjs`) reads the source again.
//
//   node scripts/check-release-target.mjs <wrangler file> [environment]
import { resolve } from "node:path";
import {
  readWranglerProfile,
  requireReleaseTarget,
} from "./worker-environment.mjs";
import { checkReleaseSource } from "./release-stamp.mjs";

const [file, environment] = process.argv.slice(2);
if (file === undefined)
  throw new Error("Name the Wrangler file of the Worker to deploy");
const config = readWranglerProfile(resolve(process.cwd(), file), environment);
requireReleaseTarget(config);
checkReleaseSource({ label: config.name, refuse: true });
console.log(`release guard: ${config.name} may deploy`);
