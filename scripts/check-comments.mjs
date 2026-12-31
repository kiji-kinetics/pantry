#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { findCssComments } from "./lib/comments/css.mjs";
import { isGenerated, lineOf, removeUnits } from "./lib/comments/remove.mjs";
import { findRustComments } from "./lib/comments/rust.mjs";
import { findTypeScriptComments } from "./lib/comments/typescript.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LANGUAGES = [
  { files: /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/, find: findTypeScriptComments },
  { files: /\.rs$/, find: findRustComments },
  { files: /\.css$/, find: findCssComments },
];
const PINNED = [/\.d\.[cm]?ts$/, /^crates\/bakery-native\//];
const SHOWN_MAX = 40;

const args = process.argv.slice(2);
const fix = args.includes("--fix");
const named = args.filter((arg) => arg !== "--fix");
const unknown = named.find((arg) => arg.startsWith("--"));
if (unknown !== undefined) {
  console.error(`unknown argument ${unknown}`);
  process.exit(2);
}

const listed =
  named.length > 0
    ? named.map((file) => relative(root, resolve(file)))
    : execFileSync(
        "git",
        ["ls-files", "--cached", "--others", "--exclude-standard"],
        { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      ).split("\n");
const files = [...new Set(listed)].filter(
  (file) => !PINNED.some((pattern) => pattern.test(file)),
);

function mayHoldComment(text) {
  return text.includes("/*") || /(^|[^:])\/\//.test(text);
}

const found = [];
const unsafe = [];
let removed = 0;
for (const file of files) {
  const language = LANGUAGES.find(({ files: pattern }) => pattern.test(file));
  if (language === undefined) continue;
  let text;
  try {
    text = readFileSync(join(root, file), "utf8");
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "EISDIR") continue;
    throw error;
  }
  if (!mayHoldComment(text) || isGenerated(text)) continue;
  const { units, code } = language.find(file, text);
  if (units.length === 0) continue;
  const first = lineOf(text, Math.min(...units.map((unit) => unit.pos)));
  if (!fix) {
    found.push(`${file}:${first}: ${units.length}`);
    continue;
  }
  const next = removeUnits(text, units);
  if (language.find(file, next).code !== code) {
    unsafe.push(`${file}:${first}`);
    continue;
  }
  writeFileSync(join(root, file), next);
  found.push(file);
  removed += units.length;
}

if (fix) {
  for (const file of unsafe)
    console.error(
      `${file}: the code changes when the comment goes. Remove the comment by hand.`,
    );
  console.log(
    `comment check: removed ${removed} comments from ${found.length} files`,
  );
  process.exit(unsafe.length > 0 ? 1 : 0);
}
for (const line of found.slice(0, SHOWN_MAX))
  console.error(`${line} explanatory comments`);
if (found.length > SHOWN_MAX)
  console.error(`and ${found.length - SHOWN_MAX} more files`);
if (found.length > 0) {
  console.error(
    "A comment is only a tool directive (AGENTS.md, Code rules). Put a reason in the spec or in the commit message. Remove the comments: node scripts/check-comments.mjs --fix <file>",
  );
  process.exit(1);
}
console.log("comment check: no explanatory comment");
