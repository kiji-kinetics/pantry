import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  collectMarkdownFiles,
  docsRoot,
  headingAnchors,
  linkTargets,
  pageName,
  pictureTargets,
  reportFailures,
} from "./markdown-pages.mjs";

/*
 * Each page for a shop is in English and in Japanese. A script cannot compare
 * the sentences, so it compares what a translation keeps: the headings, the
 * links, the pictures, the rows of the tables and the points of the lists. A
 * change of one language alone then stops here, unless it is only a change of
 * words.
 */
const JAPANESE_FOLDER = "ja/";
const ENGLISH_ONLY = /^(?:concepts|operate|reference)\//;

const pages = new Set(collectMarkdownFiles().map(pageName));

function read(page) {
  return readFileSync(join(docsRoot, page), "utf8");
}

/** The address of the English page, or of the English picture, of a target. */
function englishTarget(target) {
  return target
    .replace(/^\/ja(?=\/)/, "")
    .replace(/^https:\/\/kiji\.sh\/ja\//, "https://kiji.sh/")
    .replace(/^\/screens\/ja\//, "/screens/");
}

function countLines(source, pattern) {
  return String(source.split("\n").filter((line) => pattern.test(line)).length);
}

const PARTS = {
  headings: (source) =>
    headingAnchors(source)
      .filter(({ level }) => level > 1)
      .map(({ level, anchor }) => `${"#".repeat(level)} ${anchor}`)
      .join("\n"),
  links: (source) => linkTargets(source).map(englishTarget).sort().join("\n"),
  pictures: (source) => pictureTargets(source).map(englishTarget).join("\n"),
  "table rows": (source) => countLines(source, /^\s*\|/),
  "list points": (source) => countLines(source, /^\s*(?:-|\d+\.)\s/),
};

function comparePages(english) {
  const japanese = `${JAPANESE_FOLDER}${english}`;
  if (!pages.has(japanese)) return [`${english}: no page ${japanese}`];
  const [source, translation] = [read(english), read(japanese)];
  return Object.entries(PARTS)
    .filter(([, part]) => part(source) !== part(translation))
    .map(([name]) => `${japanese}: the ${name} differ from ${english}`);
}

const failures = [...pages].flatMap((page) => {
  if (page.startsWith(JAPANESE_FOLDER))
    return pages.has(page.slice(JAPANESE_FOLDER.length))
      ? []
      : [`${page}: no English page`];
  return ENGLISH_ONLY.test(page) ? [] : comparePages(page);
});

reportFailures(failures, {
  failed: "The English and the Japanese pages differ",
  passed: "Each shop page has the same parts in English and in Japanese.",
});
