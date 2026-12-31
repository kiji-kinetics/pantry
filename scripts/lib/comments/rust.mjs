const READS_DOCS =
  /\b(clap|schemars|JsonSchema|utoipa)\b|derive\([^)]*\b(Parser|Args|Subcommand|ValueEnum)\b/;
const KEEP =
  /^\/\/\s*(SAFETY\b|Safety:|spell-checker:|cspell:|Copyright\b|SPDX-)/;
const DOC = /^\/\/[/!](?!\/)|^\/\*[*!](?!\*)/;

function blockEnd(text, from) {
  let depth = 1;
  let at = from + 2;
  while (at < text.length && depth > 0) {
    if (text.startsWith("/*", at)) ((depth += 1), (at += 2));
    else if (text.startsWith("*/", at)) ((depth -= 1), (at += 2));
    else at += 1;
  }
  return at;
}

function quotedEnd(text, from, quote) {
  let at = from + 1;
  while (at < text.length && text[at] !== quote)
    at += text[at] === "\\" ? 2 : 1;
  return at + 1;
}

function rawStringEnd(text, from) {
  let at = from + (text[from] === "b" ? 2 : 1);
  let hashes = 0;
  while (text[at] === "#") ((hashes += 1), (at += 1));
  if (text[at] !== '"') return null;
  const close = `"${"#".repeat(hashes)}`;
  const end = text.indexOf(close, at + 1);
  return end === -1 ? text.length : end + close.length;
}

function charEnd(text, from) {
  if (text[from + 1] === "\\") return quotedEnd(text, from + 1, "'");
  const point = text.codePointAt(from + 1);
  const width = point !== undefined && point > 0xffff ? 2 : 1;
  return text[from + 1 + width] === "'" ? from + 2 + width : null;
}

function lex(text) {
  const comments = [];
  let code = "";
  let at = 0;
  const literal = (end) => {
    code += text.slice(at, end);
    at = end;
  };
  while (at < text.length) {
    const here = text[at];
    const next = text[at + 1];
    if (here === "/" && next === "/") {
      const found = text.indexOf("\n", at);
      const end = found === -1 ? text.length : found;
      comments.push({ pos: at, end });
      at = end;
    } else if (here === "/" && next === "*") {
      const end = blockEnd(text, at);
      comments.push({ pos: at, end });
      at = end;
    } else if (here === '"') literal(quotedEnd(text, at, '"'));
    else {
      const startsRaw =
        (here === "r" || (here === "b" && next === "r")) &&
        !/[A-Za-z0-9_]/.test(text[at - 1] ?? "");
      const end = startsRaw
        ? rawStringEnd(text, at)
        : here === "'"
          ? charEnd(text, at)
          : null;
      literal(end ?? at + 1);
    }
  }
  return { comments, code: code.replace(/\s+/g, "") };
}

export function findRustComments(_file, text) {
  const { comments, code } = lex(text);
  const readsDocs = READS_DOCS.test(text);
  const units = comments.filter((comment) => {
    const body = text.slice(comment.pos, comment.end);
    if (KEEP.test(body)) return false;
    return !(DOC.test(body) && (readsDocs || body.includes("```")));
  });
  return { units, code };
}
