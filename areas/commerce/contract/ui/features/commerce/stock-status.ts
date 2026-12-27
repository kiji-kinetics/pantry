import type { StockStatus } from "@kiji-kinetics/commerce-contracts";

/**
 * The address of a stock page can name the filter that opens with it:
 * `?filter=reorder` shows only the rows that `needsReorder` keeps. A row of
 * Today opens the page so.
 */
export const STOCK_FILTER = "filter";
export const REORDER_FILTER = "reorder";

/** One rule for a stock shortage, on the stock pages and on Home. */
export function needsReorder(row: Readonly<{ status: StockStatus }>): boolean {
  return row.status === "low" || row.status === "out";
}

/**
 * The number in a stock quantity such as "8,000 ml" or "24 each", and its
 * unit. The stock read writes each quantity as text with its unit; a text
 * with no number, or no text, is 0.
 */
export function stockQuantity(
  text: string | null,
): Readonly<{ value: number; unit: string }> {
  const [, digits = "", unit = ""] =
    /^\s*(-?[\d,]*\.?\d+)\s*(.*?)\s*$/u.exec(text ?? "") ?? [];
  const value = Number(digits.replaceAll(",", ""));
  return { value: Number.isFinite(value) ? value : 0, unit };
}
