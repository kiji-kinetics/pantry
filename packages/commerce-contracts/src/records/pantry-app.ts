export const PANTRY_COMMERCE_APP_ID = "pantry";

export const PANTRY_WEBHOOK_SUBSCRIPTION_ID = "pantry";

export const PANTRY_FEED_CONSUMER_ID = "pantry";

export function isPantryWebhookSubscription(subscriptionId: unknown): boolean {
  return subscriptionId === PANTRY_WEBHOOK_SUBSCRIPTION_ID;
}
