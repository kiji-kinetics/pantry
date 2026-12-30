export type CardAsk = Readonly<{
  recipeId: string;
  pieces: number | null;
}>;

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
