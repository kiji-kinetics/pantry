import type { CapabilityDefinition } from "@kiji-kinetics/contracts";
import type {
  AccessControlCapabilityView,
  AccessControlGrantView,
  AccessControlSourcePolicyView,
  AccessControlSubjectView,
  AccessControlView,
} from "@kiji-kinetics/control-api/portal/access-models";

import { isRead, ok, type DemoArea } from "./answers";
import { DAY, HOUR } from "./clock";
import { ORGANISATION_ID } from "./workspace";

/*
 * The Access page of the demo shop: what the agents can do, who gave each
 * permission, and who can read each source. The texts of the capabilities
 * are those of the capability catalogue.
 */
const NONE = { kind: "none" } as const;
const COMMERCE = {
  kind: "commerce_system",
  systems: ["builtin_commerce", "shopify"],
} as const satisfies CapabilityDefinition["providerDependency"];
const GMAIL = {
  kind: "provider",
  providers: ["gmail"],
} as const satisfies CapabilityDefinition["providerDependency"];
const FILES = {
  kind: "provider",
  providers: ["dropbox", "google_drive"],
} as const satisfies CapabilityDefinition["providerDependency"];

type Mode = AccessControlCapabilityView["mode"];

function capability(
  capabilityId: string,
  label: string,
  description: string,
  category: CapabilityDefinition["category"],
  risk: CapabilityDefinition["risk"],
  target: CapabilityDefinition["target"],
  providerDependency: CapabilityDefinition["providerDependency"],
  policyModes: CapabilityDefinition["policyModes"],
  mode: Mode,
): Readonly<{ definition: CapabilityDefinition; mode: Mode }> {
  return {
    definition: {
      capabilityId,
      capabilityVersion: 1,
      label,
      description,
      category,
      risk,
      target,
      providerDependency,
      policyModes,
    },
    mode,
  };
}

const CAPABILITIES = {
  caseRead: capability(
    "context.case.read",
    "Read Case context",
    "View accepted Case context available to the current authority.",
    "context",
    "read",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  discovery: capability(
    "integration.discovery.read",
    "Discover connected integrations",
    "View bounded connection metadata and the data classes readable by the current authority.",
    "context",
    "read",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  workspace: capability(
    "workspace.query",
    "Read the agent workspace",
    "Query the workspace revision assigned to the agent turn.",
    "agent_operations",
    "read",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  commerceRead: capability(
    "commerce.entity.read",
    "Read commerce records",
    "Read commerce records within an exact commerce-read scope.",
    "commerce",
    "read",
    "commerce_read",
    COMMERCE,
    "enabled_disabled",
    "enabled",
  ),
  mailRead: capability(
    "email.mailbox.read",
    "Read a connected mailbox",
    "Search and read a bounded page of messages from an exact connected Gmail mailbox.",
    "customer_data",
    "read",
    "provider_resource",
    GMAIL,
    "enabled_disabled",
    "enabled",
  ),
  mailReply: capability(
    "email.reply.propose",
    "Propose an email reply",
    "Create a visible Gmail reply draft for an exact message and queue it for human approval.",
    "customer_data",
    "propose",
    "provider_resource",
    GMAIL,
    "enabled_disabled",
    "enabled",
  ),
  bake: capability(
    "kitchen.bake.propose",
    "Propose a bake or a stock level",
    "Propose a bake run of a fresh product, which an operator, an admin or the owner approves or rejects, or propose a stock level, which an admin confirms. The agent cannot approve a bake.",
    "commerce",
    "propose",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  commercePropose: capability(
    "commerce.action.propose",
    "Propose governed commerce actions",
    "Prepare a governed commerce action without executing its effect.",
    "commerce",
    "propose",
    "provider_resource",
    COMMERCE,
    "enabled_disabled",
    "enabled",
  ),
  recordPatch: capability(
    "commerce.entity.patch",
    "Update a commerce record",
    "Update approved fields on an exact commerce record.",
    "commerce",
    "external_effect",
    "commerce_command",
    COMMERCE,
    "enabled_approval_required_disabled",
    "approval_required",
  ),
  payout: capability(
    "commerce.supplier_payout.submit",
    "Submit an approved supplier payout",
    "Send an approved supplier payout to its certified provider rail.",
    "payments",
    "external_effect",
    "commerce_command",
    COMMERCE,
    "approval_required_disabled",
    "approval_required",
  ),
  // The shop connected no file store, so this one shows as not available.
  files: capability(
    "file.read",
    "Read connected files",
    "Read approved files from an exact connected account and file or folder scope.",
    "customer_data",
    "read",
    "file_resource",
    FILES,
    "enabled_disabled",
    "disabled",
  ),
} as const;

type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES];

/**
 * The reference of a subject, a source or a target. The page accepts only
 * the form of the server: the kind and 32 hex characters.
 */
function reference(
  kind: "subject" | "source" | "target",
  index: number,
): string {
  return `${kind}_${index.toString(16).padStart(32, "0")}`;
}

function subject(
  kind: AccessControlSubjectView["kind"],
  index: number,
  label: string,
): AccessControlSubjectView {
  return {
    subjectRefId: reference("subject", index),
    kind,
    label,
    availability: "available",
  };
}

const SUBJECTS = {
  owners: subject("organisation_role", 1, "Owners"),
  admins: subject("organisation_role", 2, "Admins"),
  shopFloor: subject("conversation", 3, "#shop-floor (Demo Pâtisserie Slack)"),
  baker: subject("person", 4, "Demo baker"),
  mailbox: subject("agent_mailbox", 5, "hello@demo.example"),
  whatsapp: subject("whatsapp_support", 6, "Shop number (WhatsApp)"),
  stockCheck: subject("workflow", 7, "Morning stock check"),
} as const;

type Resource = AccessControlGrantView["resource"];

const THIS_WORKSPACE: Resource = {
  targetRefId: reference("target", 1),
  kind: "platform",
  label: "This workspace",
  integrationAccountId: null,
  revision: 1,
};
const SHOP_RECORDS: Resource = {
  targetRefId: reference("target", 2),
  kind: "commerce_scope",
  label: "Demo Pâtisserie commerce records",
  integrationAccountId: null,
  revision: 2,
};
const MENU_LIST: Resource = {
  targetRefId: reference("target", 3),
  kind: "commerce_scope",
  label: "Menu availability list",
  integrationAccountId: null,
  revision: 4,
};
const MAILBOX: Resource = {
  targetRefId: reference("target", 4),
  kind: "integration_resource",
  label: "Gmail · hello@demo.example",
  integrationAccountId: "account_demo_gmail",
  revision: 1,
};

const BASELINE = { kind: "baseline", label: "Recommended default" } as const;
const OPERATOR = { kind: "operator", label: "Added by Demo owner" } as const;
const SETUP = {
  kind: "integration_setup",
  label: "Added with the Gmail connection",
} as const;

function grants(): readonly AccessControlGrantView[] {
  const now = Date.now();
  const grant = (
    id: string,
    to: AccessControlSubjectView,
    { definition }: Capability,
    resource: Resource,
    provenance: AccessControlGrantView["provenance"],
    daysAgo: number,
    revokedHoursAgo: number | null = null,
  ): AccessControlGrantView => ({
    grantId: `grant_demo_${id}`,
    revision: revokedHoursAgo === null ? 1 : 2,
    subject: to,
    capability: {
      capabilityId: definition.capabilityId,
      capabilityVersion: definition.capabilityVersion,
      label: definition.label,
      risk: definition.risk,
    },
    resource,
    provenance,
    lifecycle:
      revokedHoursAgo === null
        ? { kind: "active", revision: 1, activatedAt: now - daysAgo * DAY }
        : {
            kind: "revoked",
            revision: 2,
            revokedAt: now - revokedHoursAgo * HOUR,
            reason: "Revoked after operator review.",
          },
    actions: {
      kind: revokedHoursAgo === null ? "revoke_grant" : "read_only",
    },
  });
  const { caseRead, discovery, commerceRead, mailRead, mailReply } =
    CAPABILITIES;
  return [
    grant(
      "floor_records",
      SUBJECTS.shopFloor,
      commerceRead,
      SHOP_RECORDS,
      OPERATOR,
      21,
    ),
    grant(
      "baker_menu",
      SUBJECTS.baker,
      CAPABILITIES.recordPatch,
      MENU_LIST,
      OPERATOR,
      12,
    ),
    grant("mailbox_read", SUBJECTS.mailbox, mailRead, MAILBOX, SETUP, 44),
    grant("mailbox_reply", SUBJECTS.mailbox, mailReply, MAILBOX, SETUP, 44),
    grant(
      "whatsapp_records",
      SUBJECTS.whatsapp,
      commerceRead,
      SHOP_RECORDS,
      OPERATOR,
      9,
    ),
    grant(
      "floor_bake",
      SUBJECTS.shopFloor,
      CAPABILITIES.bake,
      THIS_WORKSPACE,
      OPERATOR,
      21,
    ),
    grant(
      "stock_check",
      SUBJECTS.stockCheck,
      CAPABILITIES.commercePropose,
      SHOP_RECORDS,
      OPERATOR,
      30,
      26,
    ),
    grant(
      "owner_case",
      SUBJECTS.owners,
      caseRead,
      THIS_WORKSPACE,
      BASELINE,
      60,
    ),
    grant(
      "admin_case",
      SUBJECTS.admins,
      caseRead,
      THIS_WORKSPACE,
      BASELINE,
      60,
    ),
    grant(
      "owner_discovery",
      SUBJECTS.owners,
      discovery,
      THIS_WORKSPACE,
      BASELINE,
      60,
    ),
    grant(
      "floor_case",
      SUBJECTS.shopFloor,
      caseRead,
      THIS_WORKSPACE,
      BASELINE,
      60,
    ),
  ];
}

function sourcePolicies(): readonly AccessControlSourcePolicyView[] {
  const policy = (
    index: number,
    { definition }: Capability,
    owner: AccessControlSourcePolicyView["owner"],
    resourceLabel: string,
    readers: readonly AccessControlSubjectView[],
  ): AccessControlSourcePolicyView => ({
    sourceRefId: reference("source", index),
    revision: 2,
    capability: {
      capabilityId: definition.capabilityId,
      capabilityVersion: definition.capabilityVersion,
      label: definition.label,
    },
    owner,
    resourceLabel,
    readers,
    availability: { kind: "available" },
    actions: { kind: "check_destination" },
  });
  return [
    policy(
      1,
      CAPABILITIES.commerceRead,
      { integrationAccountId: "intacc_commerce", label: "Kiji Checkout" },
      SHOP_RECORDS.label,
      [SUBJECTS.shopFloor, SUBJECTS.whatsapp, SUBJECTS.owners],
    ),
    policy(
      2,
      CAPABILITIES.mailRead,
      { integrationAccountId: "account_demo_gmail", label: MAILBOX.label },
      "Supplier and customer mail",
      [SUBJECTS.mailbox, SUBJECTS.owners, SUBJECTS.admins],
    ),
  ];
}

function accessControl(): AccessControlView {
  const granted = grants();
  const sources = sourcePolicies();
  const active = granted.filter((grant) => grant.lifecycle.kind === "active");
  const capabilities = Object.values(CAPABILITIES).map(
    ({ definition, mode }): AccessControlCapabilityView => ({
      definition,
      mode,
      provenance: {
        kind: "baseline",
        profile: "read_and_propose",
        profileVersion: 3,
        materializationReceiptId: "receipt_demo_baseline",
      },
      revision: 1,
      changedAt: Date.now() - 60 * DAY,
      availability:
        definition.capabilityId === "file.read" ? "unavailable" : "available",
      activeGrantCount: active.filter(
        (grant) => grant.capability.capabilityId === definition.capabilityId,
      ).length,
      actions: { kind: "change_capability_mode" },
    }),
  );
  const modes = (mode: Mode): number =>
    capabilities.filter((entry) => entry.mode === mode).length;
  return {
    organisation: {
      organisationId: ORGANISATION_ID,
      name: "Demo Pâtisserie",
      lifecycle: "active",
      configurationVersion: 1,
      requesterRole: "owner",
      actions: { kind: "manage", createGrant: true, applyDefaults: true },
    },
    revision: 7,
    summary: {
      capabilities: capabilities.length,
      enabledCapabilities: modes("enabled"),
      approvalRequiredCapabilities: modes("approval_required"),
      integrations: 2,
      activeGrants: active.length,
      sourcePolicies: sources.length,
    },
    capabilities,
    integrationResources: [
      {
        integrationAccountId: "account_demo_slack",
        provider: "slack",
        displayName: "Demo Pâtisserie Slack",
        availability: "available",
        updatedAt: Date.now() - 3 * DAY,
        actions: { kind: "none" },
      },
      {
        integrationAccountId: "account_demo_gmail",
        provider: "gmail",
        displayName: "hello@demo.example",
        availability: "available",
        updatedAt: Date.now() - 44 * DAY,
        actions: { kind: "none" },
      },
    ],
    grants: { items: [...granted], nextCursor: null },
    sourceFlowPolicies: { items: [...sources], nextCursor: null },
  };
}

export const accessArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  switch (request.path) {
    case "/access-control":
      return ok({ accessControl: accessControl() });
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
    default:
      return null;
  }
};
