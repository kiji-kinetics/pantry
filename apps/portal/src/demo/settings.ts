import type { CommerceWebhookSubscriptionV1 } from "@kiji-kinetics/commerce-client";
import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import type { JevFeaturesView } from "@kiji-kinetics/control-api/portal/jev-features";
import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, type DemoArea } from "./answers";
import { LOCATIONS } from "./catalogue";
import { checkoutProfiles } from "./checkout";
import { DAY, HOUR, iso, MINUTE } from "./clock";
import { demoText } from "./language";
import { ORGANISATION_ID, ORGANISATION_NAME } from "./workspace";

/* The Settings pages of the demo shop. */

const TEXT = demoText(
  defineMessages({
    en: {
      onlineShop: "Online shop",
      accounting: "Accounting",
      testPayment: "Successful payment",
    },
    ja: {
      onlineShop: "オンラインショップ",
      accounting: "会計",
      testPayment: "決済の成功",
    },
  }),
);

const MONTH_FREE = 1_000_000;

function nextMonth(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
}

function jevFeatures(): JevFeaturesView {
  return {
    funding: "pantry_platform",
    keyAvailable: true,
    mailClassification: {
      enabled: true,
      mailboxes: [
        {
          integrationAccountId: "account_demo_gmail",
          displayName: "hello@demo.example",
          covered: true,
        },
      ],
    },
    relatedCases: { enabled: true, mode: "metadata_only", sourceCount: 1 },
    screenRelevance: { enabled: false },
    allowance: {
      usedMicrousd: 142_000,
      limitMicrousd: MONTH_FREE,
      resetsAt: nextMonth(),
      reached: false,
    },
    paidUse: {
      enabled: false,
      spendingLimitMinor: 500,
      spentMinor: 0,
      limitReached: false,
      highestSpendingLimitMinor: 1_000,
      priced: true,
    },
  };
}

function billing(): BillingView {
  return {
    plan: {
      id: "beta",
      name: "Beta",
      freeJevUseMicrousd: MONTH_FREE,
      highestSpendingLimitMinor: 1_000,
    },
    open: true,
    paymentState: "none",
    freeUse: {
      usedMicrousd: 142_000,
      limitMicrousd: MONTH_FREE,
      resetsAt: nextMonth(),
    },
    paidUse: {
      enabled: false,
      spentMinor: 0,
      spendingLimitMinor: 500,
      limitReached: false,
    },
  };
}

function apiKey(id: string, label: string, scopes: string[], days: number) {
  return {
    credentialId: id,
    label,
    scopes,
    createdAt: iso(Date.now() - days * DAY),
    revokedAt: null,
  };
}

function webhook(
  id: string,
  url: string,
  topics: readonly string[],
  days: number,
  rest: Partial<CommerceWebhookSubscriptionV1>,
): CommerceWebhookSubscriptionV1 {
  return {
    id,
    revision: 1,
    url,
    topics,
    state: "active",
    failedEvents: 0,
    delivered: 0,
    pending: 0,
    previousSecretExpiresAt: null,
    secretUnshown: false,
    createdAt: iso(Date.now() - days * DAY),
    occurredAt: iso(Date.now() - 4 * MINUTE),
    ...rest,
  };
}

/** One webhook works, one fails, and one has a secret that changes. */
function webhooks(): readonly CommerceWebhookSubscriptionV1[] {
  return [
    webhook(
      "webhook_site",
      "https://demo-patisserie.example/hooks/kiji",
      ["order.*", "inventory.*"],
      90,
      { delivered: 2_184, pending: 2, revision: 3 },
    ),
    webhook(
      "webhook_books",
      "https://books.accountant.example/webhooks/demo-patisserie",
      ["order.*", "refund.*"],
      34,
      {
        state: "failing",
        delivered: 412,
        failedEvents: 12,
        revision: 5,
        occurredAt: iso(Date.now() - 3 * HOUR),
      },
    ),
    webhook(
      "webhook_loyalty",
      "https://loyalty.demo-patisserie.example/events",
      ["order.paid"],
      6,
      {
        delivered: 96,
        revision: 2,
        previousSecretExpiresAt: iso(Date.now() + 20 * HOUR),
      },
    ),
  ];
}

function terminalOperations(): object {
  return {
    terminalOperations: {
      schemaVersion: "pantry.terminal-operations.v2",
      organisationId: ORGANISATION_ID,
      generatedAt: iso(Date.now()),
      counters: [
        {
          pantryLocationId: "main-counter",
          blockedReason: null,
          assignment: {
            assignmentId: "assignment_demo",
            revision: 1,
            merchantId: "merchant_demo",
            integrationAccountId: "account_demo_square",
            capabilityRevision: 1,
            capabilityCurrent: true,
            providerLocationId: "location_demo",
            targetKind: "sandbox_simulated",
            deviceId: "device_terminal",
            adapterVersion: "1",
            environment: "development",
            healthIsObservable: false,
          },
          credentialHealth: "active",
          paymentsLinked: true,
        },
      ],
      unreadableAssignments: 0,
    },
    configuration: {
      kind: "ready",
      merchantId: "merchant_demo",
      environment: "development",
      pantryLocations: [
        {
          pantryLocationId: "main-counter",
          currency: "JPY",
          supportedItems: [],
        },
      ],
      squareAccounts: [
        {
          integrationAccountId: "account_demo_square",
          providerAccountId: "square_demo",
          displayName: ORGANISATION_NAME,
          locations: [
            {
              providerLocationId: "location_demo",
              displayName: LOCATIONS.shop.name,
              country: "JP",
              currency: "JPY",
            },
          ],
        },
      ],
      testDevices: [
        {
          testDeviceId: "sandbox_success",
          label: TEXT.testPayment,
          expectedOutcome: "success",
        },
      ],
    },
  };
}

export const settingsArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case "/jev-features":
      return ok({ value: jevFeatures() });
    case "/billing":
      return ok({ value: billing() });
    case "/commerce/api-keys":
      return ok({
        apiKeys: [
          apiKey(
            "key_site",
            TEXT.onlineShop,
            ["catalog:read", "inventory:read", "orders:write"],
            90,
          ),
          apiKey("key_books", TEXT.accounting, ["orders:read"], 34),
        ],
      });
    case "/commerce/webhooks":
      return ok({
        webhooks: {
          schemaVersion: "commerce.webhook-subscriptions.v1",
          subscriptions: webhooks(),
        },
      });
    case "/commerce/terminal-operations":
      return ok(terminalOperations());
    case "/commerce/checkout-profiles":
      return ok(checkoutProfiles());
    case "/commerce/storefronts/storefront_cafe/site-origins":
      return ok({
        siteOrigins: {
          schemaVersion: "commerce.storefront-site-origins.v1",
          merchantId: "merchant_demo",
          storefrontId: "storefront_cafe",
          revision: 2,
          siteOrigins: [
            "https://demo-patisserie.example",
            "https://gifts.demo-patisserie.example",
          ],
          updatedAt: iso(Date.now() - 16 * DAY),
        },
      });
    case "/custom-connectors":
      return {
        status: 200,
        body: { kind: "custom_connector_catalog", items: [] },
      };
    case "/integrations/typesafe":
      return ok({
        value: {
          connection: { kind: "disconnected", revision: 0 },
          credentialConfigured: false,
        },
      });
    case "/inference/claude":
      return ok({
        connection: { kind: "connected", connectionId: "connection_demo" },
        authorization: { kind: "idle" },
      });
    default:
      return null;
  }
};
