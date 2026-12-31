import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");

const KEEP_LINE =
  /^\/\/\/?\s*(eslint-|@ts-|prettier-ignore|biome-ignore|oxlint-|deno-lint|deno-fmt|v8 ignore|c8 ignore|istanbul ignore|@vitest-environment|@jest-environment|jscpd:|knip-|#region|#endregion|[#@]\s*sourceMappingURL|<reference|<amd|cspell:|spell-checker:|noinspection|@flow|@jsx|@refresh|webpack[A-Z]|@vite-|NOSONAR|nosemgrep|@license|@preserve|SPDX-|Copyright\b|©)/;
const KEEP_BLOCK =
  /^\/\*[*!]?\s*(eslint[- ]|globals? |exported |[@#]__PURE__|[@#]__NO_SIDE_EFFECTS__|@__INLINE__|@vite-ignore|webpack[A-Z]|prettier-ignore|biome-ignore|v8 ignore|c8 ignore|istanbul ignore|@ts-|@license|@preserve|@jsx|@vitest-environment|@jest-environment|jscpd:|SPDX-|Copyright\b|©)/;
const LANGUAGE_TAG =
  /^\/\*\s*(html|css|sql|glsl|wgsl|graphql|gql|json|xml|svg)\s*\*\/$/i;
const DOC_TAGS =
  /@(public|internal|alpha|beta|deprecated|lintignore|alias|typedef|template|satisfies|import|callback|enum|overload|license|preserve)\b|@(type|param|arg|returns?|property|prop|throws|this|extends|augments|implements)\s*\{/;

function scriptKind(file) {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function isKept(body) {
  if (body.startsWith("//")) return KEEP_LINE.test(body);
  if (KEEP_BLOCK.test(body) || LANGUAGE_TAG.test(body)) return true;
  return body.startsWith("/**") && DOC_TAGS.test(body);
}

function scan(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  );
  const ranges = new Map();
  const jsxText = [];
  const emptyJsx = [];
  const tokens = [];
  const add = (found) => {
    for (const range of found ?? [])
      if (!ranges.has(range.pos))
        ranges.set(range.pos, { pos: range.pos, end: range.end });
  };
  const visit = (node) => {
    if (
      node.kind >= ts.SyntaxKind.FirstJSDocNode &&
      node.kind <= ts.SyntaxKind.LastJSDocNode
    )
      return;
    if (node.kind === ts.SyntaxKind.JsxText) {
      jsxText.push([node.pos, node.end]);
      tokens.push({ pos: node.pos, text: text.slice(node.pos, node.end) });
      return;
    }
    if (
      node.kind === ts.SyntaxKind.JsxExpression &&
      node.expression === undefined &&
      node.dotDotDotToken === undefined &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    )
      emptyJsx.push({ pos: node.getStart(source), end: node.end });
    const children = node.getChildren(source);
    if (children.length === 0) {
      add(ts.getLeadingCommentRanges(text, node.pos));
      add(ts.getTrailingCommentRanges(text, node.end));
      const start = node.getStart(source);
      if (node.end > start)
        tokens.push({ pos: start, text: text.slice(start, node.end) });
      return;
    }
    for (const child of children) visit(child);
  };
  visit(source);
  const comments = [...ranges.values()].filter(
    (range) =>
      !jsxText.some(([from, to]) => range.pos >= from && range.pos < to),
  );
  return { comments, emptyJsx, tokens };
}

export function findTypeScriptComments(file, text) {
  const { comments, emptyJsx, tokens } = scan(file, text);
  const units = [];
  const owned = new Set();
  for (const expression of emptyJsx) {
    const inside = comments.filter(
      (comment) =>
        comment.pos >= expression.pos && comment.end <= expression.end,
    );
    for (const comment of inside) owned.add(comment);
    const explains =
      inside.length > 0 &&
      inside.every((comment) => !isKept(text.slice(comment.pos, comment.end)));
    if (explains) units.push({ ...expression, jsx: true });
  }
  for (const comment of comments)
    if (!owned.has(comment) && !isKept(text.slice(comment.pos, comment.end)))
      units.push(comment);
  const dropped = units.filter((unit) => unit.jsx);
  const code = tokens
    .filter(
      (token) =>
        !dropped.some((unit) => token.pos >= unit.pos && token.pos < unit.end),
    )
    .map((token) => token.text)
    .join("")
    .replace(/\s+/g, "");
  return { units, code };
}
