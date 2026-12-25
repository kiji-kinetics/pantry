import { isNormalizedText, isRecord } from "@kiji-kinetics/std";
import { neededByDateInput } from "./needed-by";

/**
 * What makes a delivery one delivery for the engine, which refuses a second
 * record of the same pair.
 */
export type DeliveryIdentity = Readonly<{
  receiptId: string;
  receiptLineId: string;
}>;

export type DeliveryScope = Readonly<{
  userId: string;
  organisationId: string;
  positionId: string;
}>;

/** The number that Pantry gives a delivery: its day and six random signs. */
export function newDeliveryNumber(now: Date): string {
  const day = neededByDateInput(now).replaceAll("-", "");
  return `${day}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
}

/**
 * The identity of a delivery. The line is the stock item, and its lot when
 * the person typed one: one slip can bring many items, and two lots of one.
 */
export function deliveryIdentity(
  positionId: string,
  number: string,
  lotCode: string,
): DeliveryIdentity {
  return {
    receiptId: number,
    receiptLineId: lotCode === "" ? positionId : `${positionId}:${lotCode}`,
  };
}

/**
 * The delivery that this tab sent and that has no answer yet. A form that
 * opens again sends the same identity, so the engine records it one time.
 */
export function unansweredDelivery(
  scope: DeliveryScope,
): DeliveryIdentity | null {
  const stored = sessionStorage.getItem(storageKey(scope));
  if (stored === null) return null;
  const raw: unknown = JSON.parse(stored);
  return isRecord(raw) &&
    isNormalizedText(raw.receiptId) &&
    isNormalizedText(raw.receiptLineId)
    ? { receiptId: raw.receiptId, receiptLineId: raw.receiptLineId }
    : null;
}

export function keepDelivery(
  scope: DeliveryScope,
  delivery: DeliveryIdentity,
): void {
  sessionStorage.setItem(storageKey(scope), JSON.stringify(delivery));
}

export function forgetDelivery(scope: DeliveryScope): void {
  sessionStorage.removeItem(storageKey(scope));
}

function storageKey(scope: DeliveryScope): string {
  return `pantry:inventory-delivery:${JSON.stringify([scope.userId, scope.organisationId, scope.positionId])}`;
}
