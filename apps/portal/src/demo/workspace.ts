import { defineMessages } from "@kiji-kinetics/std/language";

import { demoOrganisation } from "@kiji-kinetics/surface-portal/ui/demo-organisation";

import { isRead, ok, type DemoArea } from "./answers";
import { DEMO_LANGUAGE, demoText } from "./language";
import { DEMO_PERSON } from "./shop";

/*
 * The session, the Organisation and the shell of the demo. The real
 * Organisations page lists the same Organisation (`demoOrganisation`).
 */
const ORGANISATION = demoOrganisation(DEMO_LANGUAGE);
export const ORGANISATION_ID = ORGANISATION.organisationId;
/** A brand name: it stays the same in each language. */
export const ORGANISATION_NAME = ORGANISATION.name;
/** The one workspace of the demo is the shop. */
const [WORKSPACE] = ORGANISATION.workspaces;
if (WORKSPACE === undefined) throw new Error("The demo has no workspace");
const WORKSPACE_NAME = WORKSPACE.name;

const TEXT = demoText(
  defineMessages({
    en: {
      shopNumber: "Shop number",
      onboarded: "Onboarding complete",
      payment: {
        title: "A payment of ¥7,200 has no order",
        reason: "The checkout ended before the payment arrived.",
        resource: "Online payment",
        review: "Review",
      },
    },
    ja: {
      shopNumber: "店舗の番号",
      onboarded: "初期設定が完了しました",
      payment: {
        title: "¥7,200の決済に注文がありません",
        reason: "決済が届く前に、チェックアウトが終わりました。",
        resource: "オンライン決済",
        review: "確認",
      },
    },
  }),
);
const OPENED_AT = WORKSPACE.createdAt;

export function session(): object {
  return {
    identity: DEMO_PERSON,
    supportRole: null,
    membershipAvailability: "complete",
    memberships: [
      {
        organisationId: ORGANISATION.organisationId,
        organisationHandle: ORGANISATION.organisationHandle,
        organisationLogo: ORGANISATION.organisationLogo,
        role: ORGANISATION.role,
        workspaces: ORGANISATION.workspaces,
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
    displayName: `${ORGANISATION_NAME} Slack`,
    kind: "workspace",
  },
  { provider: "gmail", displayName: "hello@demo.example", kind: "mailbox" },
  { provider: "square", displayName: ORGANISATION_NAME, kind: "merchant" },
  { provider: "stripe", displayName: ORGANISATION_NAME, kind: "merchant" },
  {
    provider: "whatsapp",
    displayName: TEXT.shopNumber,
    kind: "phone_number",
  },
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
      plan: ORGANISATION.plan,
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
      label: TEXT.onboarded,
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
          title: TEXT.payment.title,
          reason: TEXT.payment.reason,
          resource: { kind: "customer_order", label: TEXT.payment.resource },
          observedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
          assignee: { kind: "unassigned" },
          nextAction: {
            kind: "review_operations",
            label: TEXT.payment.review,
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
