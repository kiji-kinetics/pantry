#!/usr/bin/env node
import { runCountRatchet } from "./lib/count-ratchet.mjs";

const CORE =
  /^(services\/commerce\/src|packages\/commerce-(client|contracts|query-sqlite)\/src|packages\/std\/src\/simulation|areas\/commerce\/server\/payouts)\/.*(?<!\.type-fixtures)\.ts$|^foundation\/agent\/(actors\/(agent-session|code-mode)-budget|typesafe\/(evaluation-ledger|usage-store))\.ts$/u;

const SOURCES = "services/commerce/src/system-sources.ts";
const SOURCES_OF_A_SIMULATION = "packages/std/src/simulation/globals.ts";

const COMMENTS_AND_IMPORTS =
  /\/\*[\s\S]*?\*\/|(?<![:"'`\w])\/\/.*$|^import\s[^;]*;/gmu;

const DIRECT_READS = [
  /\bDate\.now\b/gu,
  /\bnew Date\(\s*\)/gu,
  /\bMath\.random\b/gu,
  /\bperformance\.now\b/gu,
  /(?<!sources\(\)\.)\b(randomUUID|randomBytes|randomInt|getRandomValues)\b/gu,
  /\b(setTimeout|setInterval|setImmediate|queueMicrotask)\b/gu,
  /\bAbortSignal\.timeout\b/gu,
  /\bcrypto\.subtle\b/gu,
  /(?<![.#\w]|\basync )fetch\((?![^)]*\)\s*:)|\bglobalThis\.fetch\b/gu,
];

runCountRatchet({
  name: "simulated core",
  script: "scripts/check-simulated-core.mjs",
  baseline: "scripts/simulated-core-ratchet.json",
  count: (file, read) => {
    if (file === SOURCES || file === SOURCES_OF_A_SIMULATION) return 0;
    if (!CORE.test(file)) return 0;
    const code = read().replace(COMMENTS_AND_IMPORTS, "");
    return DIRECT_READS.reduce(
      (total, pattern) => total + [...code.matchAll(pattern)].length,
      0,
    );
  },
  refusal: (file, reads, allowed) =>
    `${file} has ${reads} direct reads of the clock, of random data, of a timer or of the network, ${allowed} allowed. A deterministic simulation runs this code. Take the value as a parameter, from SystemSources in ${SOURCES}.`,
});
