const PREFIX = "mail_model_notice_";
const UPDATE_PREFIX = "mail_model_update_";
const WAIT_KEY_LENGTH = 16;

export function mailModelNoticeDeliveryId(
  integrationAccountId: string,
  waitKey: string,
): string {
  if (waitKey.length !== WAIT_KEY_LENGTH)
    throw new TypeError("A mail model wait key has 16 characters.");
  return `${PREFIX}${waitKey}_${integrationAccountId}`;
}

export function mailModelNoticeUpdateDeliveryId(
  noticeDeliveryId: string,
): string {
  return `${UPDATE_PREFIX}${noticeDeliveryId.slice(PREFIX.length)}`;
}

export function mailModelNoticeMailbox(deliveryId: string): string | null {
  if (!deliveryId.startsWith(PREFIX)) return null;
  const mailbox = deliveryId.slice(PREFIX.length + WAIT_KEY_LENGTH + 1);
  return mailbox === "" ? null : mailbox;
}

export function mailModelNoticeOfUpdate(deliveryId: string): string | null {
  return deliveryId.startsWith(UPDATE_PREFIX)
    ? `${PREFIX}${deliveryId.slice(UPDATE_PREFIX.length)}`
    : null;
}
