#!/usr/bin/env node
// Holds one import direction in the Kitchen UI (Refactor 18, step 9).
//
// The Simulator page (`workflow-simulator`) shows runs, so it may import the
// run feature (`production-run`). The run feature may not import the
// Simulator page. The shared 3D code (`scene`: the renderer host, the scene
// life, the station base, the dispose rule and the shared visuals) and the
// other shared code (`shared`: words and the file download) import neither
// feature. The baseline in
// scripts/kitchen-ui-imports-ratchet.json lists each run file that still
// imports a Simulator file, with its count of such imports. A listed file may
// not add one, a new file may not import one, and a scene file may import no
// feature. When a file loses an import, lower its entry with --update.
//
//   node scripts/check-kitchen-ui-imports.mjs            check
//   node scripts/check-kitchen-ui-imports.mjs --update   lower entries
//   node scripts/check-kitchen-ui-imports.mjs --init     write the baseline
import { posix } from "node:path";
import { runCountRatchet } from "./lib/count-ratchet.mjs";

const FEATURES = "areas/kitchen/ui/features/";
const SOURCE = /\.(ts|tsx)$/;
const IMPORT =
  /(?:import|export)\s+(?:type\s+)?[^"']*?from\s+["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/gu;

/** The feature folder of a path, or null outside the Kitchen UI features. */
function feature(path) {
  if (!path.startsWith(FEATURES)) return null;
  return path.slice(FEATURES.length).split("/")[0] ?? null;
}

/** The features that a file of `from` may not import. */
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
