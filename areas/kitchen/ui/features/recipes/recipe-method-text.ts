export type StepPart =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "item"; itemId: string }>;

export type StepIngredient = Readonly<{ id: string; name: string }>;

const MENTION = /@\{([A-Za-z0-9_:-]{1,128})\}/gu;

export function stepMention(itemId: string): string {
  return `@{${itemId}}`;
}

export function stepParts(text: string): readonly StepPart[] {
  const parts: StepPart[] = [];
  let from = 0;
  for (const match of text.matchAll(MENTION)) {
    const itemId = match[1];
    if (itemId === undefined) continue;
    if (match.index > from)
      parts.push({ kind: "text", text: text.slice(from, match.index) });
    parts.push({ kind: "item", itemId });
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({ kind: "text", text: text.slice(from) });
  return parts;
}

export function stepEditText(
  text: string,
  nameOf: (itemId: string) => string | undefined,
): string {
  return stepParts(text)
    .map((part) => {
      if (part.kind === "text") return part.text;
      const name = nameOf(part.itemId);
      return name === undefined ? stepMention(part.itemId) : `@${name}`;
    })
    .join("");
}

export function stepSavedText(
  typed: string,
  ingredients: readonly StepIngredient[],
): string {
  const byLength = [...ingredients]
    .filter((ingredient) => ingredient.name !== "")
    .sort((left, right) => right.name.length - left.name.length);
  let saved = "";
  let index = 0;
  while (index < typed.length) {
    const rest = typed.slice(index + 1).toLocaleLowerCase();
    const named =
      typed[index] === "@"
        ? byLength.find((ingredient) =>
            rest.startsWith(ingredient.name.toLocaleLowerCase()),
          )
        : undefined;
    if (named === undefined) {
      saved += typed[index];
      index += 1;
    } else {
      saved += stepMention(named.id);
      index += 1 + named.name.length;
    }
  }
  return saved;
}
