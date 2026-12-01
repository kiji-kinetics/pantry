// The webhook and site tools (Plan 98 Slice 4): the agent reads the shop's
// webhook subscriptions and the sites of each storefront, and proposes a
// change of either. No tool reads or answers a webhook secret.
import { Type, type Static } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  noArguments,
  stringEnum,
} from "@kiji-kinetics/agent-tools/define-tool";
import {
  WEBHOOK_PREVIOUS_SECRET_HOURS,
  webhookTopicsSchema,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { COMMERCE_SITE_ORIGIN_LIMIT } from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import type { WebhookChangeRequest } from "../../webhook-subscription-action";
import { COMMERCE_PROPOSAL, defineCommerceTool } from "./services";

export const webhooksRead = defineCommerceTool({
  name: "commerce_webhooks_read",
  description:
    "Read the webhook subscriptions of the shop's own systems, as an admin sees them on the Webhooks page: each with its id, revision, address (url), events (topics), state (active, or failing after posts failed for 48 hours), pending and failedEvents posts, and previousSecretExpiresAt while the secret before a rotation still signs. " +
    "secretUnshown says that nobody read the secret yet: an owner or admin shows it one time on the Webhooks page. " +
    "It names no secret, and no tool can read one. It needs a person with the admin role.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "webhooks read is unavailable",
  handler: ({ readWebhooks }) =>
    readWebhooks === undefined ? undefined : () => readWebhooks(),
});

const webhookProposalSchema = Type.Object(
  {
    operation: stringEnum(["add", "restart", "rotate_secret", "delete"]),
    subscriptionId: Type.Union([
      Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,160}$" }),
      Type.Null(),
    ]),
    expectedRevision: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    url: Type.Union([
      textLimit(Type.String({ minLength: 1, maxLength: 2_000 })),
      Type.Null(),
    ]),
    topics: Type.Union([webhookTopicsSchema, Type.Null()]),
    keepPreviousSecretHours: Type.Union([
      Type.Integer({ minimum: 0, maximum: WEBHOOK_PREVIOUS_SECRET_HOURS }),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

export const webhookProposal = defineCommerceTool({
  name: "commerce_propose_webhook",
  description:
    "Propose a change of the shop's webhook subscriptions: add one, restart one that is failing, give one a new secret (rotate_secret), or delete one. " +
    "add takes url (a full public https address) and topics (event names such as order.created, order.* for every order event, or * alone for every event); its subscriptionId and expectedRevision are null. " +
    "The other operations take subscriptionId and expectedRevision from commerce_webhooks_read, with null url and topics. " +
    "rotate_secret also takes keepPreviousSecretHours, 0 to 24: how long the old secret still signs posts, so that the system can change its secret (null means 24). It is null for the other operations. " +
    "This records a proposal for approval and changes nothing. An owner or admin approves it on its card, with a step-up sign-in. " +
    "A new secret is never in a result: after the approval of add or rotate_secret, tell the person to open Settings › Webhooks, where an owner or admin shows the secret one time. " +
    "Never say that the webhook changed before the approval.",
  input: webhookProposalSchema,
  decode: decodeWebhookProposal,
  effect: "proposal",
  ...COMMERCE_PROPOSAL,
  unavailable: "webhook proposal is unavailable",
  handler: ({ proposeWebhook }) =>
    proposeWebhook === undefined
      ? undefined
      : (request, call) => proposeWebhook(request, { toolCallId: call.callId }),
});

function decodeWebhookProposal(
  input: Static<typeof webhookProposalSchema>,
): WebhookChangeRequest {
  const { operation, subscriptionId, expectedRevision, url, topics } = input;
  if (operation === "add") {
    if (
      url === null ||
      topics === null ||
      subscriptionId !== null ||
      expectedRevision !== null
    )
      throw new TypeError(
        "commerce_propose_webhook add takes url and topics, and no subscriptionId or expectedRevision",
      );
    return { operation, url, topics };
  }
  if (
    subscriptionId === null ||
    expectedRevision === null ||
    url !== null ||
    topics !== null
  )
    throw new TypeError(
      `commerce_propose_webhook ${operation} takes subscriptionId and expectedRevision, and no url or topics`,
    );
  return operation === "rotate_secret"
    ? {
        operation,
        subscriptionId,
        expectedRevision,
        keepPreviousSecretHours:
          input.keepPreviousSecretHours ?? WEBHOOK_PREVIOUS_SECRET_HOURS,
      }
    : { operation, subscriptionId, expectedRevision };
}

export const siteOriginsRead = defineCommerceTool({
  name: "commerce_site_origins_read",
  description:
    "Read the sites that may show each storefront's checkout and send its buyers' requests, as an admin sees them on the Checkout page: for each storefront its storefrontId, the revision of the list and siteOrigins, the https origins. " +
    "An empty list means that only Kiji's own pages show the checkout. It needs a person with the admin role.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "site origins read is unavailable",
  handler: ({ readStorefrontSites }) =>
    readStorefrontSites === undefined ? undefined : () => readStorefrontSites(),
});

export const siteOriginsProposal = defineCommerceTool({
  name: "commerce_propose_site_origins",
  description:
    "Propose the sites that may show a storefront's checkout. Read commerce_site_origins_read first: expectedRevision is the revision of that read, and siteOrigins is the whole new list. A site that is not in the list can no longer show the checkout. " +
    "Each site is an exact https origin such as https://shop.example, with a port only when it is not 443: no path, no final slash, no wildcard. storefrontId names the storefront; null when the shop has one. " +
    "This records a proposal for approval and changes nothing. An owner or admin approves it on its card, with a step-up sign-in. A list that another person changed meanwhile is refused. " +
    "Never say that the sites changed before the approval.",
  input: Type.Object(
    {
      storefrontId: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 255 })),
        Type.Null(),
      ]),
      expectedRevision: Type.Integer({ minimum: 0 }),
      siteOrigins: Type.Array(
        textLimit(Type.String({ minLength: 1, maxLength: 255 })),
        { maxItems: COMMERCE_SITE_ORIGIN_LIMIT },
      ),
    },
    { additionalProperties: false },
  ),
  decode: (input) => ({
    storefrontId: input.storefrontId,
    expectedRevision: input.expectedRevision,
    siteOrigins: input.siteOrigins,
  }),
  effect: "proposal",
  ...COMMERCE_PROPOSAL,
  unavailable: "site origins proposal is unavailable",
  handler: ({ proposeSiteOrigins }) =>
    proposeSiteOrigins === undefined
      ? undefined
      : (request, call) =>
          proposeSiteOrigins(request, { toolCallId: call.callId }),
});
