#!/usr/bin/env node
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
