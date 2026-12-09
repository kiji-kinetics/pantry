/*
 * The text of one step of a recipe method. The saved text names an
 * ingredient as `@{inventoryItemId}`, so that the page can show the quantity
 * from the recipe lines. A person types and reads `@` and the name of the
 * ingredient.
 */

/** One piece of a step: plain text, or the mention of an ingredient. */
export type StepPart =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "item"; itemId: string }>;

/** An ingredient that a step can name. */
export type StepIngredient = Readonly<{ id: string; name: string }>;

const MENTION = /@\{([A-Za-z0-9_:-]{1,128})\}/gu;

/** The saved mention of an ingredient. */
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

/**
 * The text that a person edits: `@` and the name for each mention. A mention
 * of an item with no name stays as it is saved.
 */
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

/**
 * The saved text of what a person typed: `@` and the name of an ingredient
 * becomes its mention. The longest name wins, so "@Black sesame paste" is
 * not "@Black sesame" and the word "paste".
 */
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
