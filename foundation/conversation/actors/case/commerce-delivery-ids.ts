const NOTICE_DELIVERY_PREFIX = "delivery_commerce_notice_";
const PORTAL_NOTICE_DELIVERY_PREFIX = "delivery_commerce_portal_";
const OUTCOME_DELIVERY_PREFIX = "delivery_commerce_";

export function commerceApprovalNoticeDeliveryId(actionNonce: string): string {
  return `${NOTICE_DELIVERY_PREFIX}${actionNonce}`;
}

export function commerceApprovalNoticeNonce(deliveryId: string): string | null {
  return deliveryId.startsWith(NOTICE_DELIVERY_PREFIX)
    ? deliveryId.slice(NOTICE_DELIVERY_PREFIX.length)
    : null;
}

export function commerceOutcomeNonce(deliveryId: string): string | null {
  return deliveryId.startsWith(OUTCOME_DELIVERY_PREFIX) &&
    !deliveryId.startsWith(NOTICE_DELIVERY_PREFIX) &&
    !deliveryId.startsWith(PORTAL_NOTICE_DELIVERY_PREFIX)
    ? deliveryId.slice(OUTCOME_DELIVERY_PREFIX.length)
    : null;
}

export function commercePortalNoticeDeliveryId(
  actionNonce: string,
  attempt: number,
): string {
  return `${PORTAL_NOTICE_DELIVERY_PREFIX}${attempt}_${actionNonce}`;
}

export function commercePortalNoticeNonce(deliveryId: string): string | null {
  if (!deliveryId.startsWith(PORTAL_NOTICE_DELIVERY_PREFIX)) return null;
  const match = /^\d+_(.+)$/u.exec(
    deliveryId.slice(PORTAL_NOTICE_DELIVERY_PREFIX.length),
  );
  return match?.[1] ?? null;
}

export function commerceOutcomeDeliveryId(actionNonce: string): string {
  return `${OUTCOME_DELIVERY_PREFIX}${actionNonce}`;
}
