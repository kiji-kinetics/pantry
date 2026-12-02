import { isRead, ok, type DemoArea } from "./answers";
import { DEMO_ORGANISATION_HANDLE, DEMO_WORKSPACE_HANDLE } from "./entry";
import { DEMO_PERSON } from "./shop";

/* The session, the Organisation and the shell of the demo. */
export const ORGANISATION_ID = "organisation_demo";
const ORGANISATION_NAME = "Demo Pâtisserie";
const WORKSPACE_NAME = "Shop";
const OPENED_AT = Date.parse("2026-04-01T00:00:00.000Z");

export function session(): object {
  return {
    identity: DEMO_PERSON,
    supportRole: null,
    membershipAvailability: "complete",
    memberships: [
      {
        organisationId: ORGANISATION_ID,
        organisationHandle: DEMO_ORGANISATION_HANDLE,
        organisationLogo: null,
        role: "owner",
        workspaces: [
          {
            workspaceId: "workspace_demo",
            workspaceHandle: DEMO_WORKSPACE_HANDLE,
            name: WORKSPACE_NAME,
            createdAt: OPENED_AT,
            logo: null,
          },
        ],
      },
    ],
  };
}

const STEPS = [
  "workspace",
  "commerce",
  "conversations",
  "operating_profile",
  "review_activation",
] as const;

/** The services that the demo shop connected. */
export const ACCOUNTS = [
  {
    provider: "slack",
    displayName: "Demo Pâtisserie Slack",
    kind: "workspace",
  },
  { provider: "gmail", displayName: "hello@demo.example", kind: "mailbox" },
  { provider: "square", displayName: "Demo Pâtisserie", kind: "merchant" },
  { provider: "stripe", displayName: "Demo Pâtisserie", kind: "merchant" },
  { provider: "whatsapp", displayName: "Shop number", kind: "phone_number" },
] as const;

function account({
  provider,
  displayName,
  kind,
}: (typeof ACCOUNTS)[number]): object {
  return {
    integration_account_id: `account_demo_${provider}`,
    provider,
    provider_account_id: `demo_${provider}`,
    environment: "development",
    account_kind: kind,
    display_name: displayName,
    lifecycle: { kind: "active" },
    is_default_for_provider: true,
    capabilities: [],
    scopes: [],
    selected_resources: [],
    credential_health: { kind: "healthy" },
    webhook_health: { kind: "healthy" },
    event_recency: { kind: "available", at: Date.now() - 180_000 },
  };
}

function organisationRecord(): object {
  return {
    schema_version: 1,
    projection_revision: 1,
    configuration_version: 1,
    organisation: {
      organisation_id: ORGANISATION_ID,
      name: ORGANISATION_NAME,
      plan: "beta",
      lifecycle: {
        kind: "active",
        organisation_id: ORGANISATION_ID,
        activation_receipt_id: "receipt_demo",
        activated_at: OPENED_AT,
        environment: "development",
      },
      capability_profile: "read_and_propose",
      created_at: OPENED_AT,
    },
    steps: STEPS.map((step) => ({
      kind: "complete",
      step,
      completed_at: OPENED_AT,
      receipt_id: `receipt_demo_${step}`,
    })),
    provider_accounts: ACCOUNTS.map(account),
    operating_profile: { kind: "unconfigured" },
    readiness: {
      kind: "ready",
      readiness_version: 1,
      readiness_hash: "readiness_demo",
    },
    activation: {
      kind: "succeeded",
      activation_attempt_id: "activation_attempt_demo",
      activation_receipt_id: "activation_receipt_demo",
      activated_at: OPENED_AT,
    },
    next_action: {
      kind: "done",
      action_code: "onboarding_complete",
      label: "Onboarding complete",
    },
    first_task: null,
    support_reference: { kind: "none" },
    updated_at: OPENED_AT,
  };
}

function home(): object {
  const observedAt = new Date().toISOString();
  return {
    schemaVersion: "pantry.home.v1",
    generatedAt: Date.now(),
    home: {
      workspace: {
        organisationId: ORGANISATION_ID,
        name: WORKSPACE_NAME,
        lifecycle: "active",
        environment: "development",
      },
      attention: [
        {
          kind: "governed_action",
          urgency: "high",
          status: "awaiting_review",
          title: "A payment of ¥7,200 has no order",
          reason: "The checkout ended before the payment arrived.",
          resource: { kind: "customer_order", label: "Online payment" },
          observedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
          assignee: { kind: "unassigned" },
          nextAction: {
            kind: "review_operations",
            label: "Review",
            destination: { kind: "orders" },
          },
        },
      ],
      today: [],
      blockers: [],
      permissions: {
        role: "owner",
        canApproveCommerceActions: true,
        canConfigureIntegrations: true,
        canManageWorkspace: true,
      },
      availableActions: [],
      sourceObservations: [
        { kind: "commerce", status: "current", observedAt },
        { kind: "governed_work", status: "current", observedAt: null },
        { kind: "workspace_readiness", status: "current", observedAt },
      ],
    },
  };
}

export const workspaceArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case "":
      return { status: 200, body: organisationRecord() };
    case "/home":
      return ok(home());
    case "/commerce-system":
      return ok({
        commerceSystem: {
          kind: "builtin_commerce",
          bindingId: "binding_demo",
          merchantId: "merchant_demo",
          revision: 1,
        },
        sync: {
          kind: "ready",
          acceptedResourceCount: 64,
          lastSyncedAt: Date.now() - 40_000,
        },
      });
    case "/inference":
      return ok({ selection: { kind: "pantry_platform" } });
    case "/inference/codex":
      return ok({ connection: { kind: "disconnected", revision: 0 } });
    case "/brain/summary":
      return ok({ summary: { memoriesToReview: 3, evalsToReview: 1 } });
    default:
      return null;
  }
};
