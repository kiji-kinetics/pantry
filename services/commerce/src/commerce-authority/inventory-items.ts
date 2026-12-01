import type { CommerceInventoryItemV1 } from "@kiji-kinetics/commerce-client";

export function inventoryItemWithId(
  id: string,
  item: CommerceInventoryItemV1,
): boolean {
  return item.id === id;
}
