const KEEP =
  /^\/\*[!*]?\s*(stylelint-|prettier-ignore|csslint|@license|@preserve|Copyright\b|SPDX-|!)/;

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
    if (text.startsWith("/*", at)) {
      const found = text.indexOf("*/", at + 2);
      const end = found === -1 ? text.length : found + 2;
      comments.push({ pos: at, end });
      at = end;
    } else if (here === '"' || here === "'") {
      let end = at + 1;
      while (end < text.length && text[end] !== here && text[end] !== "\n")
        end += text[end] === "\\" ? 2 : 1;
      literal(end + 1);
    } else if (
      text.startsWith("url(", at) &&
      !/^url\(\s*["']/.test(text.slice(at, at + 40))
    ) {
      const found = text.indexOf(")", at);
      literal(found === -1 ? text.length : found + 1);
    } else literal(at + 1);
  }
  return { comments, code: code.replace(/\s+/g, "") };
}

export function findCssComments(_file, text) {
  const { comments, code } = lex(text);
  const units = comments.filter(
    (comment) => !KEEP.test(text.slice(comment.pos, comment.end)),
  );
  return { units, code };
}
