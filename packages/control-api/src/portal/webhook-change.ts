import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { PositiveInteger, textLimit } from "@kiji-kinetics/contract-schema";

/**
 * A change of one webhook subscription of the shop (Plan 98): what a proposal
 * freezes, what the approval signs and what its card shows. It never holds a
 * secret: an admin reads a new secret one time on the Webhooks page.
 */

const strict = { additionalProperties: false } as const;

/** The longest time that the secret before a rotation still signs posts. */
export const WEBHOOK_PREVIOUS_SECRET_HOURS = 24;

const subscriptionId = Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,160}$" });

/** An https address with no credentials in it; the engine checks that it is public. */
const webhookUrlSchema = Type.Refine(
  textLimit(Type.String({ minLength: 1, maxLength: 2_000 })),
  isWebhookUrl,
  () => "must be an https address",
);

/** The event names of a subscription: `*`, `order.*` or an exact name. */
export const webhookTopicsSchema = Type.Array(
  textLimit(
    Type.String({
      maxLength: 80,
      pattern: "^(?:\\*|[a-z_]+\\.(?:\\*|[a-z_]+))$",
    }),
  ),
  { minItems: 1, maxItems: 50, uniqueItems: true },
);

const existing = {
  subscriptionId,
  /** The revision that the change was read at; a later one is refused. */
  expectedRevision: PositiveInteger,
  url: textLimit(Type.String({ minLength: 1, maxLength: 2_000 })),
  topics: webhookTopicsSchema,
};

export const webhookSubscriptionChangeSchema = Type.Union([
  Type.Object(
    {
      operation: Type.Literal("add"),
      subscriptionId,
      url: webhookUrlSchema,
      topics: webhookTopicsSchema,
    },
    strict,
  ),
  Type.Object({ operation: Type.Literal("restart"), ...existing }, strict),
  Type.Object(
    {
      operation: Type.Literal("rotate_secret"),
      ...existing,
      keepPreviousSecretHours: Type.Integer({
        minimum: 0,
        maximum: WEBHOOK_PREVIOUS_SECRET_HOURS,
      }),
    },
    strict,
  ),
  Type.Object({ operation: Type.Literal("delete"), ...existing }, strict),
]);
export type WebhookSubscriptionChange = Static<
  typeof webhookSubscriptionChangeSchema
>;

const webhookChangeDetailsSchema = Type.Object(
  {
    kind: Type.Literal("change_webhook_subscription"),
    change: webhookSubscriptionChangeSchema,
  },
  strict,
);
export type WebhookChangeDetails = Readonly<
  Static<typeof webhookChangeDetailsSchema>
>;

export function parseWebhookChangeDetails(raw: unknown): WebhookChangeDetails {
  if (!Value.Check(webhookChangeDetailsSchema, raw))
    throw new Error("Webhook change details are invalid.");
  return raw;
}

/** Whether the text is an address that a webhook can have. */
export function isWebhookUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      !/\s/u.test(value)
    );
  } catch {
    return false;
  }
}

/** Whether the change makes a new secret, which an admin then reads one time. */
function webhookChangeMakesSecret(
  change: Pick<WebhookSubscriptionChange, "operation">,
): boolean {
  return change.operation === "add" || change.operation === "rotate_secret";
}

/** The change in words, such as "Add a webhook". */
export function webhookChangeTitle(
  operation: WebhookSubscriptionChange["operation"],
): string {
  switch (operation) {
    case "add":
      return "Add a webhook";
    case "restart":
      return "Restart a webhook";
    case "rotate_secret":
      return "Change a webhook's secret";
    case "delete":
      return "Delete a webhook";
  }
}

/** The events in words, such as "Every event" or "order.*, refund.succeeded". */
export function webhookTopicsText(topics: readonly string[]): string {
  return topics.includes("*") ? "Every event" : topics.join(", ");
}

/** How long the old secret still signs after a rotation. */
export function webhookPreviousSecretText(hours: number): string {
  return hours === 0
    ? "The old secret stops at once"
    : `The old secret still signs for ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** Where an admin reads the new secret, or null for a change with no secret. */
export function webhookSecretNotice(
  change: Pick<WebhookSubscriptionChange, "operation">,
): string | null {
  return webhookChangeMakesSecret(change)
    ? "After the approval, an owner or admin opens Webhooks and shows the new secret one time."
    : null;
}
