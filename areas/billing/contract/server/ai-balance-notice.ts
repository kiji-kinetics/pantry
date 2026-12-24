/**
 * The delivery ids of the Slack cards about the balance of Kiji AI: one for
 * the operations channel, and one for a thread that gets no answer. The card
 * gets a button to Settings › Billing.
 */

const PREFIX = "ai_balance_notice_";

/** `told` names the state and the amounts that the card speaks of. */
export function aiBalanceNoticeDeliveryId(told: string): string {
  return `${PREFIX}${told}`;
}

export function isAiBalanceNotice(deliveryId: string): boolean {
  return deliveryId.startsWith(PREFIX);
}
