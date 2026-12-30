#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { runCountRatchet } from "./lib/count-ratchet.mjs";
import { inFolders, PORTAL_SOURCE } from "./lib/source-roots.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const EXCLUDED = [/^apps\/portal\/src\/dev\//, /\.test\.tsx$/];
const READ_ATTRIBUTES = new Set([
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "alt",
  "label",
  "placeholder",
  "title",
]);
const LATIN_WORD = /[A-Za-z]{2,}/u;
const JAPANESE = /[぀-ヿ㐀-鿿]/u;

function textsOf(file, source) {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found = [];
  const add = (node, text) => {
    const value = text.replaceAll(/\s+/gu, " ").trim();
    const words = value.replaceAll(/&#?\w+;/gu, " ");
    if (!LATIN_WORD.test(words) || JAPANESE.test(value)) return;
    found.push({
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      text: value,
    });
  };
  const literalText = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return node.text;
    if (ts.isTemplateExpression(node))
      return [
        node.head.text,
        ...node.templateSpans.map((span) => span.literal.text),
      ].join(" ");
    return null;
  };
  const addExpression = (expression) => {
    if (expression === undefined) return;
    const text = literalText(expression);
    if (text !== null) add(expression, text);
  };
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "defineMessages"
    )
      return;
    if (ts.isJsxText(node)) add(node, node.text);
    else if (
      ts.isJsxExpression(node) &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    )
      addExpression(node.expression);
    else if (
      ts.isJsxAttribute(node) &&
      READ_ATTRIBUTES.has(node.name.getText(tree)) &&
      node.initializer !== undefined
    ) {
      if (ts.isStringLiteral(node.initializer))
        add(node.initializer, node.initializer.text);
      else if (ts.isJsxExpression(node.initializer))
        addExpression(node.initializer.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function reads(file) {
  return (
    inFolders(file, PORTAL_SOURCE) &&
    file.endsWith(".tsx") &&
    !EXCLUDED.some((pattern) => pattern.test(file))
  );
}

if (process.argv[2] === "--list") {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const file = process.argv[3];
  if (file === undefined) {
    console.error("--list needs a file");
    process.exit(2);
  }
  for (const { line, text } of textsOf(
    file,
    readFileSync(join(root, file), "utf8"),
  ))
    console.log(`${file}:${line}  ${text}`);
  process.exit(0);
}

runCountRatchet({
  name: "portal text ratchet",
  script: "scripts/check-portal-text.mjs",
  baseline: "scripts/portal-text-ratchet.json",
  count: (file, read) => (reads(file) ? textsOf(file, read()).length : 0),
  refusal: (file, texts, allowed) =>
    `${file} has ${texts} English texts outside a catalogue, ${allowed} allowed. Put the text into a catalogue in English and Japanese (defineMessages, useMessages; "Languages" in foundation/ui/README.md). node scripts/check-portal-text.mjs --list ${file} prints them.`,
});
