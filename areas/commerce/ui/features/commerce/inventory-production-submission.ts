import type {
  ProductionRequestAdvanceInput,
  ProductionRequestCreateInput,
} from "@kiji-kinetics/kitchen-control-api";
import { isProductionRequestStatus } from "@kiji-kinetics/commerce-contracts/records/lifecycle-states";
import {
  isNormalizedText,
  isPositiveInteger,
  isRecord,
} from "@kiji-kinetics/std";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

type ProductionInput =
  ProductionRequestCreateInput | ProductionRequestAdvanceInput;

export type ProductionSubmission<T extends ProductionInput = ProductionInput> =
  Readonly<{
    idempotencyKey: string;
    input: T;
  }>;
export type ProductionSubmissionScope = Readonly<{
  userId: string;
  organisationId: string;
  kind: "create" | "transition";
  targetId: string;
}>;

export function readProductionSubmission(
  scope: ProductionSubmissionScope & { kind: "create" },
): ProductionSubmission<ProductionRequestCreateInput> | null;
export function readProductionSubmission(
  scope: ProductionSubmissionScope & { kind: "transition" },
): ProductionSubmission<ProductionRequestAdvanceInput> | null;
export function readProductionSubmission(
  scope: ProductionSubmissionScope,
): ProductionSubmission | null {
  const stored = sessionStorage.getItem(storageKey(scope));
  if (stored === null) return null;
  const raw: unknown = JSON.parse(stored);
  if (
    !isRecord(raw) ||
    !isNormalizedText(raw.idempotencyKey) ||
    !isRecord(raw.input)
  )
    throw new Error(productionText().notRestored);
  const { input } = raw;
  if (scope.kind === "create") {
    if (
      !isNormalizedText(input.inventoryItemId) ||
      (input.locationId !== null && typeof input.locationId !== "string") ||
      typeof input.quantity !== "string" ||
      typeof input.neededBy !== "string" ||
      (input.recipeId !== null && typeof input.recipeId !== "string")
    )
      throw new Error(productionText().notRestored);
    return {
      idempotencyKey: raw.idempotencyKey,
      input: {
        inventoryItemId: input.inventoryItemId,
        locationId: input.locationId,
        quantity: input.quantity,
        neededBy: input.neededBy,
        recipeId: input.recipeId,
      },
    };
  }
  if (input.requestId !== scope.targetId)
    throw new Error(productionText().mismatch);
  if (
    !isProductionRequestStatus(input.status) ||
    input.status === "requested" ||
    (input.expectedRevision !== null &&
      !isPositiveInteger(input.expectedRevision))
  )
    throw new Error(productionText().notRestored);
  return {
    idempotencyKey: raw.idempotencyKey,
    input: {
      requestId: scope.targetId,
      status: input.status,
      expectedRevision: input.expectedRevision,
    },
  };
}

export function storeProductionSubmission(
  scope: ProductionSubmissionScope & { kind: "create" },
  submission: ProductionSubmission<ProductionRequestCreateInput>,
): void;
export function storeProductionSubmission(
  scope: ProductionSubmissionScope & { kind: "transition" },
  submission: ProductionSubmission<ProductionRequestAdvanceInput>,
): void;
export function storeProductionSubmission(
  scope: ProductionSubmissionScope,
  submission: ProductionSubmission,
): void {
  const encoded = JSON.stringify(submission);
  const key = storageKey(scope);
  sessionStorage.setItem(key, encoded);
  if (sessionStorage.getItem(key) !== encoded)
    throw new Error(productionText().notStored);
}

export function clearProductionSubmission(
  scope: ProductionSubmissionScope,
): void {
  sessionStorage.removeItem(storageKey(scope));
}

function productionText(): StockText["production"] {
  return STOCK_MESSAGES[portalLanguage()].production;
}

function storageKey(scope: ProductionSubmissionScope): string {
  return `pantry:production-request:${JSON.stringify([scope.userId, scope.organisationId, scope.kind, scope.targetId])}`;
}
