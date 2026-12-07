// The counter stock that commerce gives the areas that follow it (Plan 24 S1:
// the bake stock levels of Kitchen). The feed drain reads it from the engine
// delivery; the Organisation Actor passes it on.

export type InventoryQuantity = Readonly<{
  amount: number;
  scale: number;
  unit: string;
}>;

/**
 * The available stock of one inventory position after one engine delivery.
 * A café sale lowers `available` when its checkout is made; its hand-over
 * later changes `onHand` and leaves `available` as it is. The ids are
 * Pantry's canonical ids (`commerce:<merchant>:<id>`).
 */
export type InventoryPositionStock = Readonly<{
  inventoryItemId: string;
  locationId: string;
  /** The engine revision of the position; a later delivery has a higher one. */
  revision: number;
  available: InventoryQuantity;
}>;
