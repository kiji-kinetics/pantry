/**
 * The delivery identities of a commerce action's Slack messages: the two Case
 * outputs (the approval notice and the outcome), and the operations-channel
 * notice of a person's proposal in the Portal. The Case and the commerce area
 * make them, and a channel reads them to find the action of a delivery.
 */

const NOTICE_DELIVERY_PREFIX = "delivery_commerce_notice_";
const PORTAL_NOTICE_DELIVERY_PREFIX = "delivery_commerce_portal_";
const OUTCOME_DELIVERY_PREFIX = "delivery_commerce_";

/** The delivery identity of the approval notice of one action. */
export function commerceApprovalNoticeDeliveryId(actionNonce: string): string {
  return `${NOTICE_DELIVERY_PREFIX}${actionNonce}`;
}

/** The action nonce of an approval notice, or null for any other delivery. */
export function commerceApprovalNoticeNonce(deliveryId: string): string | null {
  return deliveryId.startsWith(NOTICE_DELIVERY_PREFIX)
    ? deliveryId.slice(NOTICE_DELIVERY_PREFIX.length)
    : null;
}

/** The action nonce of an outcome, or null for any other delivery. */
export function commerceOutcomeNonce(deliveryId: string): string | null {
  return deliveryId.startsWith(OUTCOME_DELIVERY_PREFIX) &&
    !deliveryId.startsWith(NOTICE_DELIVERY_PREFIX) &&
    !deliveryId.startsWith(PORTAL_NOTICE_DELIVERY_PREFIX)
    ? deliveryId.slice(OUTCOME_DELIVERY_PREFIX.length)
    : null;
}

/**
 * One try of the operations-channel notice of a Portal proposal. A try that
 * Slack refused keeps its refusal in the Connector, so each try has its own
 * identity.
 */
export function commercePortalNoticeDeliveryId(
  actionNonce: string,
  attempt: number,
): string {
  return `${PORTAL_NOTICE_DELIVERY_PREFIX}${attempt}_${actionNonce}`;
}

/** The action nonce of a Portal proposal's notice, or null. */
export function commercePortalNoticeNonce(deliveryId: string): string | null {
  if (!deliveryId.startsWith(PORTAL_NOTICE_DELIVERY_PREFIX)) return null;
  const match = /^\d+_(.+)$/u.exec(
    deliveryId.slice(PORTAL_NOTICE_DELIVERY_PREFIX.length),
  );
  return match?.[1] ?? null;
}

/** The delivery identity of the outcome of one action. */
export function commerceOutcomeDeliveryId(actionNonce: string): string {
  return `${OUTCOME_DELIVERY_PREFIX}${actionNonce}`;
}
