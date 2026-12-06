// Pantry as an installed app of a merchant: the names that the engine and the
// Platform share. They are stored values, so they keep these values.

/** The app id of Pantry's installation on every merchant. */
export const PANTRY_COMMERCE_APP_ID = "pantry";

/** Pantry's own webhook subscription on every merchant. */
export const PANTRY_WEBHOOK_SUBSCRIPTION_ID = "pantry";

/** Pantry's place in each merchant's event feed. */
export const PANTRY_FEED_CONSUMER_ID = "pantry";

/**
 * Whether a subscription is Pantry's own. The engine takes its changes only
 * from Pantry's installation and the operator; the Portal and Sous Chef neither
 * list nor change it.
 */
export function isPantryWebhookSubscription(subscriptionId: unknown): boolean {
  return subscriptionId === PANTRY_WEBHOOK_SUBSCRIPTION_ID;
}
