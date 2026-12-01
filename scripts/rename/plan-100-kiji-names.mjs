#!/usr/bin/env node
// Plan 100: the name Purin becomes Kiji (the company: Kiji Kinetics).
//
//   node scripts/rename/plan-100-kiji-names.mjs           # dry run: report only
//   node scripts/rename/plan-100-kiji-names.mjs --write   # change the tree
//
// Run it from the repository root, after plan-99-kiji-hosts.mjs and again after
// each rebase on dev. A second run changes nothing. After --write, run
// `pnpm install --prefer-offline` (the package scope is in the lock file).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { dirname, parse } from "node:path";

const WRITE = process.argv.includes("--write");

/** Records keep the names of their time. */
const EXCLUDED_PATHS = [
  /^docs\/(?:history|handoffs|evidence|brand)\//,
  /^docs\/(?:plan|refactor)-[^/]*\.md$/,
  /^docs\/specs\/engineering\/(?:01-decision-log|03-names)\.md$/,
  /^scripts\/rename\//,
  // The tools that draw the marks of docs/brand read and write its file names.
  /^scripts\/brand\/(?:(?:trace|brush)-purin-[\w-]+|build-purin-crow|eyes)\.(?:py|mjs)$/,
  /^workers\/platform\/scripts\/.*-d1-patch\.sql$/,
  /^pnpm-lock\.yaml$/,
];

/** A line that tells what happened under the old name is a record. */
const RECORD_LINES = [
  [/new-organisation-first-chat\.test\.ts$/, /used 71,114 tokens/],
  [/template-payment-follow-journey\.test\.ts$/, /25 November 2026/],
  [/storefront-journey\.js$/, /had none on 25/],
  [
    /specs\/areas\/cafe\/01-/,
    /since 2026-11-25|on 2026-11-24|after one redirect \(checked in/,
  ],
  // Plan 94 moved the repository to the organisation of that time.
  [/specs\/engineering\/02-/, /the move to `purin-labs`/],
  // The mark that was traced is the Purin mark.
  [/^AGENTS\.md$/, /as the Purin mark did/],
];

/** Text that no rule may touch. */
const PROTECTED = [
  // A Google Cloud project id cannot change.
  /(?:projects\/|@|project[ =`"']+)purin-pantry\b/g,
  /`purin-pantry`/g,
  // The OAuth client at Google has this name until a person renames it there.
  /Purin Pantry web/g,
  // The brand folder and the plan file are records.
  /docs\/brand\/purin-(?:logo|crow|ram)[\w./-]*/g,
  /brand\/purin-(?:logo|crow|ram)\b[\w./-]*/g,
  /plan-94-purin-labs-organisation/g,
  /plan-98-seams-checkout-joins-purin-checkout/g,
  // Plan 100, decision N2: the owner confirms the legal name first.
  /Purin Heavy Industries/g,
  // The old hosts in records and in the Plan 99 redirect rules.
  /\b(?:[a-z]+\.)*purin\.io\b/g,
];

const PRODUCT = "(?:Pantry|Checkout|Vault|Gantry|AI)\\b";
const LEGAL_PAGE = /^surfaces\/portal\/ui\/public-docs\.tsx$/;
/**
 * Plan 100, decision N6: a page that people outside read names the company in
 * full at its first use. The text of the Portal has no fixed first place, so
 * it uses the short form.
 */
const COMPANY_PAGE =
  /^(?:README\.md|packages\/checkout\/README\.md|apps\/docs\/src\/.*\.md|apps\/storefront\/index\.html)$/;
const COMPANY_NAME = new RegExp(
  `\\bPurin\\b(?![-\\w%]|\\s+${PRODUCT}| Heavy Industries)`,
);

const RULES = [
  ["package scope", /@purin-labs(?=\\?\/)/g, "@kiji-kinetics"],
  ["GitHub organisation", /\bpurin-labs\b/g, "kiji-kinetics"],
  // Plan 100, decision N5.
  ["Pages project", /\bpurin-app(?=(?:-staging)?(?![\w-]))/g, "kiji-site"],
  ["launchd label", /\bio\.purin\.pantry\b/g, "sh.kiji.pantry"],
  ["product name", new RegExp(`\\bPurin (?=${PRODUCT})`, "g"), "Kiji "],
  [
    "company in legal text",
    /\bPurin\b(?![A-Za-z0-9_-])/g,
    "Kiji Kinetics",
    LEGAL_PAGE,
  ],
  ["company", /\bPurin\b(?![A-Za-z0-9_])/g, "Kiji"],
  ["code name", /Purin(?=[A-Z_])/g, "Kiji"],
  ["code name", /(?<=[a-z_])Purin/g, "Kiji"],
  ["code name", /PURIN/g, "KIJI"],
  ["code name", /purin(?=[A-Z])/g, "kiji"],
  ["css, file or value", /purin(?=[-_./"'`])/g, "kiji"],
  ["css, file or value", /(?<=[-_/"'`])purin/g, "kiji"],
  ["word", /\bpurin\b/g, "kiji"],
];

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const keepsNames = (file) => EXCLUDED_PATHS.some((path) => path.test(file));
const allFiles = git("ls-files", "-z")
  .split("\0")
  .filter(Boolean)
  .filter((file) => fs.existsSync(file) && fs.lstatSync(file).isFile());
const tracked = allFiles.filter((file) => !keepsNames(file));

/** A link or a command that names a record keeps the name of that file. */
const RECORD_NAMES = allFiles
  .filter((file) => keepsNames(file) && !file.startsWith("docs/brand/"))
  .map((file) => parse(file).name)
  .filter((name) => /purin/i.test(name))
  .map((name) => new RegExp(`\\b${name}(?![\\w-])`, "g"));

const counts = new Map();
const countChange = (label) => counts.set(label, (counts.get(label) ?? 0) + 1);
const left = new Map();
let files = 0;
for (const file of tracked) {
  const buffer = fs.readFileSync(file);
  if (buffer.includes(0)) continue;
  const text = buffer.toString("utf8");
  if (!/purin/i.test(text)) continue;
  const records = RECORD_LINES.filter(([path]) => path.test(file)).map(
    ([, line]) => line,
  );
  // A product name that a line break splits is a product name, not the company.
  const joined = text
    .replace(new RegExp(`\\bPurin(?=\\s*\\n\\s*${PRODUCT})`, "g"), "Kiji")
    .replace(
      /\bPurin%20/g,
      LEGAL_PAGE.test(file) ? "Kiji%20Kinetics%20" : "Kiji%20",
    );
  const named =
    COMPANY_PAGE.test(file) && !joined.includes("Kiji Kinetics")
      ? joined.replace(COMPANY_NAME, () => {
          countChange("company at its first use");
          return "Kiji Kinetics";
        })
      : joined;
  const next = named
    .split("\n")
    .map((line) => {
      if (!/purin/i.test(line) || records.some((record) => record.test(line)))
        return line;
      const held = [];
      let value = line;
      for (const pattern of [...PROTECTED, ...RECORD_NAMES])
        value = value.replace(
          pattern,
          (match) => `\u0000${held.push(match) - 1}\u0000`,
        );
      for (const [label, from, to, only] of RULES) {
        if (only !== undefined && !only.test(file)) continue;
        value = value.replace(from, () => {
          countChange(label);
          return to;
        });
      }
      for (const form of value.match(/[A-Za-z0-9_-]*purin[A-Za-z0-9_-]*/gi) ??
        [])
        left.set(form, [...(left.get(form) ?? []), file]);
      return value.replace(
        /\u0000(\d+)\u0000/g,
        (_, index) => held[Number(index)],
      );
    })
    .join("\n");
  if (next === text) continue;
  files += 1;
  if (WRITE) fs.writeFileSync(file, next);
}

const moves = tracked
  .filter((file) => /purin/i.test(file))
  .map((file) => [
    file,
    file.replace(/purin/g, "kiji").replace(/Purin/g, "Kiji"),
  ]);
for (const [from, to] of moves) {
  if (fs.existsSync(to)) throw new Error(`${to} exists already`);
  if (WRITE) {
    fs.mkdirSync(dirname(to), { recursive: true });
    git("mv", from, to);
  }
}

for (const [label, count] of counts)
  console.log(`${String(count).padStart(6)}  ${label}`);
console.log(
  `${WRITE ? "changed" : "would change"} ${files} files, and ${moves.length} file names`,
);
for (const [from, to] of moves) console.log(`  ${from} -> ${to}`);
if (left.size > 0) {
  console.log("forms that no rule covers:");
  for (const [form, where] of left)
    console.log(`  ${form} (${where.length}) ${where[0]}`);
}
