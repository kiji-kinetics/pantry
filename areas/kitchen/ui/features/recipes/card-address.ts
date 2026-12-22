/*
 * The address of the card of a recipe: `?card=<recipe>&pieces=<n>` on the
 * Recipes page. `pieces` is the size of the card, in what the card counts:
 * the pieces of a recipe that makes stock, or the servings of a recipe that
 * is made to order. The Bakes page links to the card of a bake, and a bench
 * timer links back to the card that started it.
 */

/** What an address asks of the card. */
export type CardAsk = Readonly<{
  recipeId: string;
  /** Null for no size, or for a size that is no whole number above 0. */
  pieces: number | null;
}>;

/** The most that an address asks for; a larger number is a mistake. */
const MOST_PIECES = 1_000_000;

export function recipeCardHref(
  recipesHref: string,
  recipeId: string,
  pieces: number | null,
): string {
  const query = new URLSearchParams({ card: recipeId });
  if (pieces !== null) query.set("pieces", String(pieces));
  return `${recipesHref}?${query.toString()}`;
}

/** The card that the query of an address names, or null. */
export function cardAsk(search: string): CardAsk | null {
  const query = new URLSearchParams(search);
  const recipeId = query.get("card");
  if (recipeId === null || recipeId === "") return null;
  const pieces = Number(query.get("pieces") ?? "");
  return {
    recipeId,
    pieces:
      Number.isInteger(pieces) && pieces > 0 && pieces <= MOST_PIECES
        ? pieces
        : null,
  };
}
