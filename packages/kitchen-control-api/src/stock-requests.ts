import type { ProductionRequestStep } from "@kiji-kinetics/commerce-contracts/records/lifecycle-states";

export type ProductionRequestCreateInput = Readonly<{
  inventoryItemId: string;
  locationId: string | null;
  quantity: string;
  neededBy: string;
  recipeId: string | null;
}>;

export type ProductionRequestAdvanceInput = Readonly<{
  requestId: string;
  status: ProductionRequestStep;
  expectedRevision: number | null;
}>;

export type PurchaseRequestUpdateInput = Readonly<{
  requestId: string;
  owner: string;
  expectedDeliveryAt: string | null;
  notes: string | null;
  expectedRevision: number | null;
}>;
