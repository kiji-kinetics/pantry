import { readFileSync } from "node:fs";
import {
  collectMarkdownFiles,
  pageName,
  reportFailures,
} from "./markdown-pages.mjs";

const typedFencePattern =
  /^```(?:ts|tsx|typescript|js|javascript)(?<metadata>.*)$/gm;
const allowedLabels = new Set([
  "Application pseudocode",
  "Generated data",
  "Import example",
  "Partial example",
  "Protocol sketch",
]);

function labelFromMetadata(metadata) {
  const match = metadata.match(/\[([^\]]+)\]/);
  return match?.[1] ?? null;
}

const failures = collectMarkdownFiles().flatMap((sourceFile) => {
  const source = readFileSync(sourceFile, "utf8");
  return [...source.matchAll(typedFencePattern)].flatMap((match) => {
    const label = labelFromMetadata(match.groups?.metadata ?? "");
    if (label && allowedLabels.has(label)) return [];
    const line = source.slice(0, match.index).split("\n").length;
    return [`${pageName(sourceFile)}:${line}: classify this typed code fence`];
  });
});

reportFailures(failures, {
  failed: "Unclassified TypeScript or JavaScript documentation fences",
  passed: "All raw typed documentation fences are explicitly classified.",
});
