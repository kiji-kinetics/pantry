import { isNormalizedText, isRecord } from "@kiji-kinetics/std";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { StockReconciliation } from "./requests";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

export type ReconciliationScope = Readonly<{
  userId: string;
  organisationId: string;
  positionId: string;
  kind: "count" | "adjustment";
}>;

/** A count or an adjustment that this tab sent, with the key of its request. */
export type ReconciliationSubmission = Readonly<{
  idempotencyKey: string;
  change: StockReconciliation;
}>;

const OPERATIONS = {
  count: "stock.count",
  adjustment: "stock.adjust",
} as const;

export function readReconciliationSubmission(
  scope: ReconciliationScope,
): ReconciliationSubmission | null {
  const stored = sessionStorage.getItem(storageKey(scope));
  if (stored === null) return null;
  const raw: unknown = JSON.parse(stored);
  if (
    !isRecord(raw) ||
    !isNormalizedText(raw.idempotencyKey) ||
    !isRecord(raw.change)
  )
    throw new Error(reconciliationText().notRestored);
  const { operation, input } = raw.change;
  if (operation !== OPERATIONS[scope.kind])
    throw new Error(reconciliationText().mismatch);
  if (
    !isRecord(input) ||
    !isNormalizedText(input.inventoryItemId) ||
    typeof input.quantity !== "string" ||
    !(input.locationId === null || typeof input.locationId === "string") ||
    !(input.lotCode === null || typeof input.lotCode === "string") ||
    !(input.note === null || typeof input.note === "string")
  )
    throw new Error(reconciliationText().invalid);
  // The tab wrote this record itself, and the operation checks it again.
  return {
    idempotencyKey: raw.idempotencyKey,
    change: raw.change as StockReconciliation,
  };
}

export function storeReconciliationSubmission(
  scope: ReconciliationScope,
  submission: ReconciliationSubmission,
): void {
  const key = storageKey(scope);
  const encoded = JSON.stringify(submission);
  sessionStorage.setItem(key, encoded);
  if (sessionStorage.getItem(key) !== encoded)
    throw new Error(reconciliationText().notStored);
}

export function clearReconciliationSubmission(
  scope: ReconciliationScope,
): void {
  sessionStorage.removeItem(storageKey(scope));
}

function reconciliationText(): StockText["reconciliation"] {
  return STOCK_MESSAGES[portalLanguage()].reconciliation;
}

function storageKey(scope: ReconciliationScope): string {
  return `pantry:stock-reconciliation:${JSON.stringify([scope.userId, scope.organisationId, scope.positionId, scope.kind])}`;
}
