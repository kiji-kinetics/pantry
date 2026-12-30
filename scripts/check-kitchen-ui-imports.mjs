#!/usr/bin/env node
import { posix } from "node:path";
import { runCountRatchet } from "./lib/count-ratchet.mjs";

const FEATURES = "areas/kitchen/ui/features/";
const SOURCE = /\.(ts|tsx)$/;
const IMPORT =
  /(?:import|export)\s+(?:type\s+)?[^"']*?from\s+["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/gu;

function feature(path) {
  if (!path.startsWith(FEATURES)) return null;
  return path.slice(FEATURES.length).split("/")[0] ?? null;
}

const REFUSED = {
  "production-run": ["workflow-simulator"],
  scene: ["workflow-simulator", "production-run"],
  shared: ["workflow-simulator", "production-run"],
};

runCountRatchet({
  name: "kitchen UI imports",
  script: "scripts/check-kitchen-ui-imports.mjs",
  baseline: "scripts/kitchen-ui-imports-ratchet.json",
  count: (file, read) => {
    const refused = REFUSED[feature(file)];
    if (refused === undefined || !SOURCE.test(file)) return 0;
    let crossings = 0;
    for (const match of read().matchAll(IMPORT)) {
      const target = posix.join(posix.dirname(file), match[1] ?? match[2]);
      if (refused.includes(feature(target))) crossings += 1;
    }
    return crossings;
  },
  refusal: (file, crossings, allowed) =>
    `${file} has ${crossings} imports of a Kitchen UI feature that it may not import, ${allowed} allowed. Put the code that both features need in areas/kitchen/ui/features/scene/ or in a module of its own; the Simulator page may import the run feature, not the reverse.`,
});
