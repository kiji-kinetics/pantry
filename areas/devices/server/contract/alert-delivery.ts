const NOTICE_PREFIX = "device_alert_notice_";
const UPDATE_PREFIX = "device_alert_update_";
const PAST_PREFIX = "device_alert_past_";

export function deviceAlertNoticeDeliveryId(alertId: string): string {
  return `${NOTICE_PREFIX}${alertId}`;
}

export function deviceAlertUpdateDeliveryId(alertId: string): string {
  return `${UPDATE_PREFIX}${alertId}`;
}

export function deviceAlertPastDeliveryId(alertId: string): string {
  return `${PAST_PREFIX}${alertId}`;
}

export function isDeviceAlertDelivery(deliveryId: string): boolean {
  return [NOTICE_PREFIX, UPDATE_PREFIX, PAST_PREFIX].some((prefix) =>
    deliveryId.startsWith(prefix),
  );
}

export function deviceAlertNoticeOfUpdate(deliveryId: string): string | null {
  return deliveryId.startsWith(UPDATE_PREFIX)
    ? `${NOTICE_PREFIX}${deliveryId.slice(UPDATE_PREFIX.length)}`
    : null;
}
