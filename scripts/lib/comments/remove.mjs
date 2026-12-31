const GENERATED =
  /(^|\n)\s*(\/\/+!?|\/\*+|\*)\s*(@generated|Generated (by|from)\b|[^\n]*\bDo not edit\b)/i;

export function isGenerated(text) {
  return GENERATED.test(text.slice(0, 600));
}

export function lineOf(text, pos) {
  let line = 1;
  for (let i = 0; i < pos; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

export function removeUnits(text, units) {
  const ordered = [...units].sort((a, b) => b.pos - a.pos);
  for (const unit of ordered) {
    const lineStart = text.lastIndexOf("\n", unit.pos - 1) + 1;
    let lineEnd = text.indexOf("\n", unit.end);
    if (lineEnd === -1) lineEnd = text.length;
    const before = text.slice(lineStart, unit.pos);
    const after = text.slice(unit.end, lineEnd);
    if (before.trim() === "" && after.trim() === "") {
      const cut = lineEnd < text.length ? lineEnd + 1 : lineEnd;
      text = closeGap(text.slice(0, lineStart) + text.slice(cut), lineStart);
    } else if (after.trim() === "")
      text = text.slice(0, lineStart) + before.trimEnd() + text.slice(lineEnd);
    else if (before.trim() === "")
      text = text.slice(0, unit.pos) + after.trimStart() + text.slice(lineEnd);
    else if (unit.jsx) text = text.slice(0, unit.pos) + text.slice(unit.end);
    else {
      const glue = text.slice(unit.pos, unit.end).includes("\n") ? "\n" : " ";
      text =
        text.slice(0, lineStart) +
        before.trimEnd() +
        glue +
        after.trimStart() +
        text.slice(lineEnd);
    }
  }
  return text.replace(/\n{3,}$/, "\n").replace(/^\n+/, "");
}

function closeGap(text, at) {
  for (;;) {
    if (at > text.length) at = text.length;
    const nextEnd = text.indexOf("\n", at);
    if (nextEnd === -1) return text;
    const next = text.slice(at, nextEnd);
    const prevStart = text.lastIndexOf("\n", at - 2) + 1;
    const prev = at === 0 ? null : text.slice(prevStart, at - 1);
    if (next.trim() !== "") {
      const closes = /^[\])}]/.test(next.trimStart());
      if (prev === null || prev.trim() !== "" || !closes) return text;
      text = text.slice(0, prevStart) + text.slice(at);
      at = prevStart;
    } else if (
      prev === null ||
      prev.trim() === "" ||
      /[[({]$/.test(prev.trimEnd())
    )
      text = text.slice(0, at) + text.slice(nextEnd + 1);
    else return text;
  }
}
