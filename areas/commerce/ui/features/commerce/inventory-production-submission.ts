import type {
  ProductionRequestAdvanceInput,
  ProductionRequestCreateInput,
} from "@kiji-kinetics/kitchen-control-api";
import { isNormalizedText, isRecord } from "@kiji-kinetics/std";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

type ProductionInput =
  ProductionRequestCreateInput | ProductionRequestAdvanceInput;

/** A request or a step that this tab sent, with the key of its operation. */
export type ProductionSubmission<T extends ProductionInput = ProductionInput> =
  Readonly<{
    idempotencyKey: string;
    input: T;
  }>;
export type ProductionSubmissionScope = Readonly<{
  userId: string;
  organisationId: string;
  kind: "create" | "transition";
  /** The stock position of a new request, or the request of a step. */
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
  const text = (value: unknown) => value === null || typeof value === "string";
  if (
    scope.kind === "create"
      ? !isNormalizedText(input.inventoryItemId) ||
        !text(input.locationId) ||
        typeof input.quantity !== "string" ||
        typeof input.neededBy !== "string" ||
        !text(input.recipeId)
      : (input.status !== "accepted" && input.status !== "scheduled") ||
        !(
          input.expectedRevision === null ||
          typeof input.expectedRevision === "number"
        )
  )
    throw new Error(productionText().notRestored);
  if (scope.kind === "transition" && input.requestId !== scope.targetId)
    throw new Error(productionText().mismatch);
  // The tab wrote this record itself, and the operation checks it again.
  return {
    idempotencyKey: raw.idempotencyKey,
    input: input as ProductionInput,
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

// The name differs from the one of the route that these changes used before:
// a record of that time has another shape, and this tab does not read it.
function storageKey(scope: ProductionSubmissionScope): string {
  return `pantry:production-request:${JSON.stringify([scope.userId, scope.organisationId, scope.kind, scope.targetId])}`;
}
