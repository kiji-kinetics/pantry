#!/usr/bin/env node
// Plan 99: the public hosts move from purin.io to kiji.sh, and the GitHub
// links follow the organisation rename to kiji-kinetics.
//
//   node scripts/rename/plan-99-kiji-hosts.mjs           # dry run: report only
//   node scripts/rename/plan-99-kiji-hosts.mjs --write   # change the tree
//
// Run it from the repository root, again after each rebase on dev. A second
// run changes nothing. The npm scope @purin-labs, the Worker and resource
// names and the Purin brand text do not change (Plan 99, "Out of scope").
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const WRITE = process.argv.includes("--write");

const RULES = [
  [/\bpurin\.io\b/g, "kiji.sh"],
  [/(?<![@\w/-])purin-labs\/(?=pantry\b)/g, "kiji-kinetics/"],
  [
    /(?<![@\w-])(?:purin-labs|kiji-kinetics)\/purin-monorepo\b/g,
    "kiji-kinetics/kiji-monorepo",
  ],
  [/github\.com([/:])purin-labs\//g, "github.com$1kiji-kinetics/"],
];

/** Records keep the names of their time; under docs/, only these follow the code. */
const LIVING_DOCUMENTS =
  /^docs\/(?:architecture|deployment|integrations|reference|runbooks|specs|recipes)\//;

const EXCLUDED_PATHS = [
  /^scripts\/rename\//,
  // Applied D1 patches are records.
  /^workers\/platform\/scripts\/.*-d1-patch\.sql$/,
  // Plan 100 wrote these two for the new hosts, with the old hosts in the old column.
  /^docs\/specs\/engineering\/(?:01-decision-log|03-names)\.md$/,
];

/** A line that tells what happened on the old host is a record. */
const RECORD_LINES = [
  [/new-organisation-first-chat\.test\.ts$/, /used 71,114 tokens/],
  [/template-payment-follow-journey\.test\.ts$/, /25 November 2026/],
  [/storefront-journey\.js$/, /had none on 25/],
  [
    /specs\/areas\/cafe\/01-/,
    /since 2026-11-25|on 2026-11-24|after one redirect \(checked in/,
  ],
];

const isBinary = (text) => text.includes("\0");

const tracked = execFileSync("git", ["ls-files", "-z"], {
  encoding: "utf8",
  maxBuffer: 1 << 28,
})
  .split("\0")
  .filter(Boolean)
  .filter((file) => fs.existsSync(file) && fs.lstatSync(file).isFile())
  .filter((file) => !file.startsWith("docs/") || LIVING_DOCUMENTS.test(file))
  .filter((file) => !EXCLUDED_PATHS.some((path) => path.test(file)));

let files = 0;
let lines = 0;
for (const file of tracked) {
  const text = fs.readFileSync(file, "utf8");
  if (!/purin\.io|purin-labs\/|purin-monorepo/.test(text) || isBinary(text))
    continue;
  const kept = RECORD_LINES.filter(([path]) => path.test(file)).map(
    ([, line]) => line,
  );
  let changed = 0;
  const next = text
    .split("\n")
    .map((line) => {
      if (kept.some((pattern) => pattern.test(line))) return line;
      const result = RULES.reduce(
        (value, [from, to]) => value.replace(from, to),
        line,
      );
      if (result !== line) changed += 1;
      return result;
    })
    .join("\n");
  if (changed === 0) continue;
  files += 1;
  lines += changed;
  console.log(`${String(changed).padStart(4)}  ${file}`);
  if (WRITE) fs.writeFileSync(file, next);
}
console.log(
  `${WRITE ? "changed" : "would change"} ${lines} lines in ${files} files`,
);
