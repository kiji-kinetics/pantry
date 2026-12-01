import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import type { JevFeaturesView } from "@kiji-kinetics/control-api/portal/jev-features";

import { isRead, ok, type DemoArea } from "./answers";
import { checkoutProfiles } from "./checkout";
import { DAY, iso } from "./clock";
import { ORGANISATION_ID } from "./workspace";

/* The Settings pages of the demo shop. */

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

const CAPABILITIES = [
  [
    "context.case.read",
    "Read Case context",
    "View accepted Case context available to the current authority.",
    "context",
    "read",
    "enabled_disabled",
    "enabled",
  ],
  [
    "workspace.query",
    "Read the agent workspace",
    "Query the workspace revision assigned to the agent turn.",
    "agent_operations",
    "read",
    "enabled_disabled",
    "enabled",
  ],
] as const;

function accessControl(): object {
  return {
    accessControl: {
      organisation: {
        organisationId: ORGANISATION_ID,
        name: "Demo Pâtisserie",
        lifecycle: "active",
        configurationVersion: 1,
        requesterRole: "owner",
        actions: { kind: "manage", createGrant: true, applyDefaults: true },
      },
      revision: 1,
      summary: {
        capabilities: CAPABILITIES.length,
        enabledCapabilities: CAPABILITIES.length,
        approvalRequiredCapabilities: 0,
        integrations: 1,
        activeGrants: 0,
        sourcePolicies: 0,
      },
      capabilities: CAPABILITIES.map(
        ([id, label, description, category, risk, policyModes, mode]) => ({
          definition: {
            capabilityId: id,
            capabilityVersion: 1,
            label,
            description,
            category,
            risk,
            target: "platform",
            providerDependency: { kind: "none" },
            policyModes,
          },
          mode,
          provenance: {
            kind: "baseline",
            profile: "read_and_propose",
            profileVersion: 3,
            materializationReceiptId: "receipt_demo_baseline",
          },
          revision: 1,
          changedAt: Date.now() - 60 * DAY,
          availability: "available",
          activeGrantCount: 0,
          actions: { kind: "read_only" },
        }),
      ),
      integrationResources: [
        {
          integrationAccountId: "account_demo_slack",
          provider: "slack",
          displayName: "Demo Pâtisserie Slack",
          availability: "available",
          updatedAt: Date.now() - 3 * DAY,
          actions: { kind: "none" },
        },
      ],
      grants: { items: [], nextCursor: null },
      sourceFlowPolicies: { items: [], nextCursor: null },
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
          displayName: "Demo Pâtisserie",
          locations: [
            {
              providerLocationId: "location_demo",
              displayName: "Shop",
              country: "JP",
              currency: "JPY",
            },
          ],
        },
      ],
      testDevices: [
        {
          testDeviceId: "sandbox_success",
          label: "Successful payment",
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
    case "/access-control":
      return ok(accessControl());
    case "/access-control/ai-budget":
      return ok({
        budget: {
          limits: { maxTokens: 500_000, maxWallMs: 900_000, maxToolCalls: 120 },
          revision: 1,
          activation: "active",
        },
        maximum: {
          maxTokens: 2_000_000,
          maxWallMs: 3_600_000,
          maxToolCalls: 400,
        },
        canManage: true,
      });
    case "/access-control/options":
      return ok({ options: { items: [], nextCursor: null } });
    case "/commerce/api-keys":
      return ok({
        apiKeys: [
          apiKey(
            "key_site",
            "Online shop",
            ["catalog:read", "inventory:read", "orders:write"],
            90,
          ),
          apiKey("key_books", "Accounting", ["orders:read"], 34),
        ],
      });
    case "/commerce/webhooks":
      return ok({
        webhooks: {
          schemaVersion: "commerce.webhook-subscriptions.v1",
          subscriptions: [],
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
          revision: 0,
          siteOrigins: [],
          updatedAt: null,
        },
      });
    case "/vault/items":
      return ok({ store: { kind: "pantry" }, items: [] });
    case "/vault/store":
      return ok({ store: { kind: "pantry" } });
    case "/vault/events":
      return ok({ events: [] });
    case "/credentials":
      return {
        status: 200,
        body: {
          kind: "success",
          schema_version: "pantry.credential-inventory.v1",
          inventory: { organisationId: ORGANISATION_ID, accounts: [] },
        },
      };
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
