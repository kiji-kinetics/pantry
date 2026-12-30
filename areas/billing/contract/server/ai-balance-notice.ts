const PREFIX = "ai_balance_notice_";

export function aiBalanceNoticeDeliveryId(told: string): string {
  return `${PREFIX}${told}`;
}

export function isAiBalanceNotice(deliveryId: string): boolean {
  return deliveryId.startsWith(PREFIX);
}
