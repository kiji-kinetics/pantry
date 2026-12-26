/**
 * The inputs of the operations on a production request and a purchase request
 * (FND-12). A caller names a record as a person does. The server reads the
 * position, the recipe, the list and each revision.
 */

/** `production_request.create`: ask the kitchen to make a finished good. */
export type ProductionRequestCreateInput = Readonly<{
  inventoryItemId: string;
  /** Null: the shop keeps the item at one location. */
  locationId: string | null;
  /** A decimal number as text, in the unit of the item. */
  quantity: string;
  /** A time with its offset. */
  neededBy: string;
  /** Null: the item has one active recipe. */
  recipeId: string | null;
}>;

/** `production_request.advance`: accept a request, or schedule an accepted one. */
export type ProductionRequestAdvanceInput = Readonly<{
  requestId: string;
  status: "accepted" | "scheduled";
  /** The revision of the request that a page showed. Null: that of now. */
  expectedRevision: number | null;
}>;

/** `purchase_request.update`: record that the shop ordered from the supplier. */
export type PurchaseRequestUpdateInput = Readonly<{
  requestId: string;
  /** Who placed the order. */
  owner: string;
  /** A time with its offset. Null: the supplier gave no date. */
  expectedDeliveryAt: string | null;
  notes: string | null;
  /** The revision of the request that a page showed. Null: that of now. */
  expectedRevision: number | null;
}>;
