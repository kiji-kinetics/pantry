export function clonePairKey(first, second) {
  return [first, second].sort().join(" = ");
}

export function clonesBaselineText(total, pairs) {
  const lines = Object.entries(pairs)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(
      ([pair, entry]) =>
        `    ${JSON.stringify(pair)}: ${JSON.stringify(entry)}`,
    );
  return `{\n  "total": ${JSON.stringify(total)},\n  "pairs": {\n${lines.join(",\n")}\n  }\n}\n`;
}
