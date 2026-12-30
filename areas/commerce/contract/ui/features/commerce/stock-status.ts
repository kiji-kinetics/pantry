import type { StockStatus } from "@kiji-kinetics/commerce-contracts";

export const STOCK_FILTER = "filter";
export const REORDER_FILTER = "reorder";

export function needsReorder(row: Readonly<{ status: StockStatus }>): boolean {
  return row.status === "low" || row.status === "out";
}

export function stockQuantity(
  text: string | null,
): Readonly<{ value: number; unit: string }> {
  const [, digits = "", unit = ""] =
    /^\s*(-?[\d,]*\.?\d+)\s*(.*?)\s*$/u.exec(text ?? "") ?? [];
  const value = Number(digits.replaceAll(",", ""));
  return { value: Number.isFinite(value) ? value : 0, unit };
}
