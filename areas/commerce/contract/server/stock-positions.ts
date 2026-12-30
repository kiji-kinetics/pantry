export type InventoryQuantity = Readonly<{
  amount: number;
  scale: number;
  unit: string;
}>;

export type InventoryPositionStock = Readonly<{
  inventoryItemId: string;
  locationId: string;
  revision: number;
  available: InventoryQuantity;
}>;
