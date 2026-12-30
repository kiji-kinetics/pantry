#!/usr/bin/env node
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

const LIVING_DOCUMENTS =
  /^docs\/(?:architecture|deployment|integrations|reference|runbooks|specs|recipes)\//;

const EXCLUDED_PATHS = [
  /^scripts\/rename\//,
  /^workers\/platform\/scripts\/.*-d1-patch\.sql$/,
  /^docs\/specs\/engineering\/(?:01-decision-log|03-names)\.md$/,
];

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
