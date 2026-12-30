type UntrustedTextSource = "display_name" | "description" | "note" | "message";

const SOURCE_LIMITS: Readonly<Record<UntrustedTextSource, number>> = {
  display_name: 200,
  description: 4_000,
  note: 2_000,
  message: 4_000,
};

type NormalizedUntrustedText = Readonly<{
  text: string;
  truncated: boolean;
  sanitized: boolean;
}>;

function isUnsafeCodePoint(codePoint: number): boolean {
  if (codePoint === 0x09 || codePoint === 0x0a) return false;
  if (codePoint < 0x20) return true;
  if (codePoint >= 0x7f && codePoint <= 0x9f) return true;
  if (codePoint >= 0x200b && codePoint <= 0x200f) return true;
  if (codePoint >= 0x202a && codePoint <= 0x202e) return true;
  return codePoint >= 0x2066 && codePoint <= 0x2069;
}

export function normalizeUntrustedText(
  value: string,
  source: UntrustedTextSource,
): NormalizedUntrustedText {
  const limit = SOURCE_LIMITS[source];
  let sanitized = false;
  let kept = "";
  for (const character of value.normalize("NFKC")) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || isUnsafeCodePoint(codePoint)) {
      sanitized = true;
      continue;
    }
    kept += character;
  }
  const collapsed = kept
    .replace(/[ \t]+/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  const characters = [...collapsed];
  const truncated = characters.length > limit;
  return {
    text: truncated ? characters.slice(0, limit).join("") : collapsed,
    truncated,
    sanitized,
  };
}
