import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import {
  collectMarkdownFiles,
  docsRoot,
  headingAnchors,
  isExternalTarget,
  linkTargets,
  pageName,
  pictureTargets,
  reportFailures,
} from "./markdown-pages.mjs";

function stripSuffix(target) {
  return decodeURIComponent(target.split(/[?#]/, 1)[0] ?? "");
}

function fragmentFromTarget(target) {
  const fragment = target.split("#", 2)[1];
  return fragment ? decodeURIComponent(fragment) : null;
}

function routeCandidates(sourceFile, target) {
  const cleanTarget = stripSuffix(target);
  const basePath = cleanTarget.startsWith("/")
    ? join(docsRoot, cleanTarget.slice(1))
    : resolve(dirname(sourceFile), cleanTarget);

  if (extname(basePath)) {
    const publicPath = cleanTarget.startsWith("/")
      ? join(docsRoot, "public", cleanTarget.slice(1))
      : basePath;
    return [basePath, publicPath];
  }

  return [basePath, `${basePath}.md`, join(basePath, "index.md")];
}

function resolveTargetFile(sourceFile, target) {
  // A fragment-only link addresses the page containing the link.
  if (target.startsWith("#")) return sourceFile;

  return routeCandidates(sourceFile, target).find(existsSync) ?? null;
}

function targetFragmentExists(target, targetFile) {
  const fragment = fragmentFromTarget(target);
  if (!fragment) return true;
  if (!targetFile.endsWith(".md")) return true;
  return headingAnchors(readFileSync(targetFile, "utf8")).some(
    ({ anchor }) => anchor === fragment,
  );
}

function findBrokenLinks(sourceFile) {
  const source = readFileSync(sourceFile, "utf8");
  return [...linkTargets(source), ...pictureTargets(source)].filter(
    (target) => {
      if (isExternalTarget(target)) return false;
      const targetFile = resolveTargetFile(sourceFile, target);
      return targetFile === null || !targetFragmentExists(target, targetFile);
    },
  );
}

reportFailures(
  collectMarkdownFiles().flatMap((sourceFile) =>
    findBrokenLinks(sourceFile).map(
      (target) => `${pageName(sourceFile)}: ${target}`,
    ),
  ),
  {
    failed: "Broken internal documentation links",
    passed: "All internal documentation links resolve.",
  },
);
