import { readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of the pages. */
export const docsRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
);

/** The full path of each Markdown page. */
export function collectMarkdownFiles(directory = docsRoot) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectMarkdownFiles(path);
    return entry.isFile() && entry.name.endsWith(".md") ? [path] : [];
  });
}

/** The path of a page in the folder of the pages, such as `ja/pantry/books.md`. */
export function pageName(file) {
  return relative(docsRoot, file);
}

const linkPatterns = [
  /(?<!!)\[[^\]]*\]\((?<target>[^)\s]+)(?:\s+["'][^"']*["'])?\)/g,
  /\bhref="(?<target>[^"]+)"/g,
];

/** The target of each link of a page: the Markdown links and the HTML links. */
export function linkTargets(source) {
  return linkPatterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match.groups.target),
  );
}

/** The address of each picture of a page. */
export function pictureTargets(source) {
  return [...source.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)|\bsrc="([^"]+)"/g)].map(
    (match) => match[1] ?? match[2],
  );
}

export function isExternalTarget(target) {
  return /^(?:[a-z]+:|\/\/)/i.test(target);
}

const controlCharacterPattern = new RegExp(String.raw`[\u0000-\u001F]`, "g");

function slugifyHeading(heading) {
  return heading
    .normalize("NFKD")
    .replace(/[\u0300-\u036F]/g, "")
    .replace(controlCharacterPattern, "")
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^(\d)/, "_$1")
    .toLowerCase();
}

function headingText(rawHeading) {
  return rawHeading
    .replace(/\s+#+\s*$/, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_~]/g, "")
    .trim();
}

/**
 * The anchor of each heading, in the order of the page. A Japanese heading
 * names its anchor itself: `## 発送 {#shipping}`.
 */
export function headingAnchors(source) {
  const used = new Map();
  const anchors = [];
  let fenceMarker = null;

  for (const line of source.split("\n")) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1][0];
      fenceMarker = fenceMarker === marker ? null : (fenceMarker ?? marker);
      continue;
    }
    if (fenceMarker) continue;

    const match = line.match(
      /^(?<level>#{1,6})\s+(?<text>.+?)(?:\s+\{#(?<anchor>[^}\s]+)\})?\s*$/,
    );
    if (!match) continue;

    const { level, text, anchor } = match.groups;
    if (anchor) {
      anchors.push({ level: level.length, anchor });
      continue;
    }
    const base = slugifyHeading(headingText(text));
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    anchors.push({
      level: level.length,
      anchor: count === 0 ? base : `${base}-${count}`,
    });
  }

  return anchors;
}

/** Writes the result of a check, and fails the process when a page is wrong. */
export function reportFailures(failures, { failed, passed }) {
  if (failures.length > 0) {
    console.error(`${failed}:\n${failures.join("\n")}`);
    process.exitCode = 1;
  } else {
    console.log(passed);
  }
}
