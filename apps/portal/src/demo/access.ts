import type { CapabilityDefinition } from "@kiji-kinetics/contracts";
import type {
  AccessControlCapabilityView,
  AccessControlGrantView,
  AccessControlSourcePolicyView,
  AccessControlSubjectView,
  AccessControlView,
} from "@kiji-kinetics/control-api/portal/access-models";

import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, type DemoArea } from "./answers";
import { DAY, HOUR } from "./clock";
import { demoText } from "./language";
import { DEMO_BAKER, DEMO_PERSON } from "./shop";
import { ACCOUNTS, ORGANISATION_ID, ORGANISATION_NAME } from "./workspace";

/*
 * The Access page of the demo shop: what the agents can do, who gave each
 * permission, and who can read each source. The texts of the capabilities
 * are those of the capability catalogue.
 */
const TEXT = demoText(
  defineMessages({
    en: {
      capabilities: {
        caseRead: {
          label: "Read Case context",
          description:
            "View accepted Case context available to the current authority.",
        },
        discovery: {
          label: "Discover connected integrations",
          description:
            "View bounded connection metadata and the data classes readable by the current authority.",
        },
        workspace: {
          label: "Read the agent workspace",
          description:
            "Query the workspace revision assigned to the agent turn.",
        },
        commerceRead: {
          label: "Read commerce records",
          description:
            "Read commerce records within an exact commerce-read scope.",
        },
        mailRead: {
          label: "Read a connected mailbox",
          description:
            "Search and read a bounded page of messages from an exact connected Gmail mailbox.",
        },
        mailReply: {
          label: "Propose an email reply",
          description:
            "Create a visible Gmail reply draft for an exact message and queue it for human approval.",
        },
        bake: {
          label: "Propose a bake or a stock level",
          description:
            "Propose a bake run of a fresh product, which an operator, an admin or the owner approves or rejects, or propose a stock level, which an admin confirms. The agent cannot approve a bake.",
        },
        commercePropose: {
          label: "Propose governed commerce actions",
          description:
            "Prepare a governed commerce action without executing its effect.",
        },
        recordPatch: {
          label: "Update a commerce record",
          description: "Update approved fields on an exact commerce record.",
        },
        payout: {
          label: "Submit an approved supplier payout",
          description:
            "Send an approved supplier payout to its certified provider rail.",
        },
        files: {
          label: "Read connected files",
          description:
            "Read approved files from an exact connected account and file or folder scope.",
        },
      },
      owners: "Owners",
      admins: "Admins",
      shopFloor: (slack: string) => `#shop-floor (${slack})`,
      whatsapp: (number: string) => `${number} (WhatsApp)`,
      stockCheck: "Morning stock check",
      workspace: "This workspace",
      records: (shop: string) => `${shop} commerce records`,
      menuList: "Menu availability list",
      baseline: "Recommended default",
      addedBy: (person: string) => `Added by ${person}`,
      setup: "Added with the Gmail connection",
      revoked: "Revoked after operator review.",
      mail: "Supplier and customer mail",
    },
    ja: {
      capabilities: {
        caseRead: {
          label: "Caseの文脈を読む",
          description:
            "現在の権限で読める、受け付け済みのCaseの文脈を表示します。",
        },
        discovery: {
          label: "接続済みの連携を調べる",
          description:
            "接続の基本情報と、現在の権限で読めるデータの種類を表示します。",
        },
        workspace: {
          label: "エージェントのワークスペースを読む",
          description:
            "エージェントのターンに割り当てられたワークスペースの版を照会します。",
        },
        commerceRead: {
          label: "販売の記録を読む",
          description: "指定された読み取り範囲の中で、販売の記録を読みます。",
        },
        mailRead: {
          label: "接続済みのメールボックスを読む",
          description:
            "指定された接続済みのGmailメールボックスから、限られた件数のメッセージを検索して読みます。",
        },
        mailReply: {
          label: "メールの返信を提案する",
          description:
            "指定されたメッセージに、見える形でGmailの返信の下書きを作り、担当者の承認待ちに入れます。",
        },
        bake: {
          label: "焼成または在庫の目安を提案する",
          description:
            "日持ちしない商品の焼成を提案します。承認または却下は、担当者、管理者、またはオーナーが行います。在庫の目安も提案でき、確定は管理者が行います。エージェントは焼成を承認できません。",
        },
        commercePropose: {
          label: "管理された販売の操作を提案する",
          description:
            "管理された販売の操作を準備します。その操作は実行しません。",
        },
        recordPatch: {
          label: "販売の記録を更新する",
          description: "指定された販売の記録で、承認された項目を更新します。",
        },
        payout: {
          label: "承認済みの仕入れ先への支払いを送る",
          description:
            "承認済みの仕入れ先への支払いを、認定された送金経路に送ります。",
        },
        files: {
          label: "接続済みのファイルを読む",
          description:
            "指定された接続済みのアカウントとファイルまたはフォルダの範囲から、承認されたファイルを読みます。",
        },
      },
      owners: "オーナー",
      admins: "管理者",
      shopFloor: (slack) => `#shop-floor（${slack}）`,
      whatsapp: (number) => `${number}（WhatsApp）`,
      stockCheck: "朝の在庫チェック",
      workspace: "このワークスペース",
      records: (shop) => `${shop}の販売の記録`,
      menuList: "メニューの販売状況リスト",
      baseline: "推奨の初期設定",
      addedBy: (person) => `${person}が追加`,
      setup: "Gmailの連携で追加",
      revoked: "担当者の確認後に取り消しました。",
      mail: "仕入れ先とお客様のメール",
    },
  }),
);

/** The name that the shop gave each connected service. */
function accountName(provider: (typeof ACCOUNTS)[number]["provider"]): string {
  return (
    ACCOUNTS.find((account) => account.provider === provider)?.displayName ??
    provider
  );
}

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
    TEXT.capabilities.caseRead.label,
    TEXT.capabilities.caseRead.description,
    "context",
    "read",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  discovery: capability(
    "integration.discovery.read",
    TEXT.capabilities.discovery.label,
    TEXT.capabilities.discovery.description,
    "context",
    "read",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  workspace: capability(
    "workspace.query",
    TEXT.capabilities.workspace.label,
    TEXT.capabilities.workspace.description,
    "agent_operations",
    "read",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  commerceRead: capability(
    "commerce.entity.read",
    TEXT.capabilities.commerceRead.label,
    TEXT.capabilities.commerceRead.description,
    "commerce",
    "read",
    "commerce_read",
    COMMERCE,
    "enabled_disabled",
    "enabled",
  ),
  mailRead: capability(
    "email.mailbox.read",
    TEXT.capabilities.mailRead.label,
    TEXT.capabilities.mailRead.description,
    "customer_data",
    "read",
    "provider_resource",
    GMAIL,
    "enabled_disabled",
    "enabled",
  ),
  mailReply: capability(
    "email.reply.propose",
    TEXT.capabilities.mailReply.label,
    TEXT.capabilities.mailReply.description,
    "customer_data",
    "propose",
    "provider_resource",
    GMAIL,
    "enabled_disabled",
    "enabled",
  ),
  bake: capability(
    "kitchen.bake.propose",
    TEXT.capabilities.bake.label,
    TEXT.capabilities.bake.description,
    "commerce",
    "propose",
    "platform",
    NONE,
    "enabled_disabled",
    "enabled",
  ),
  commercePropose: capability(
    "commerce.action.propose",
    TEXT.capabilities.commercePropose.label,
    TEXT.capabilities.commercePropose.description,
    "commerce",
    "propose",
    "provider_resource",
    COMMERCE,
    "enabled_disabled",
    "enabled",
  ),
  recordPatch: capability(
    "commerce.entity.patch",
    TEXT.capabilities.recordPatch.label,
    TEXT.capabilities.recordPatch.description,
    "commerce",
    "external_effect",
    "commerce_command",
    COMMERCE,
    "enabled_approval_required_disabled",
    "approval_required",
  ),
  payout: capability(
    "commerce.supplier_payout.submit",
    TEXT.capabilities.payout.label,
    TEXT.capabilities.payout.description,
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
    TEXT.capabilities.files.label,
    TEXT.capabilities.files.description,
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
  owners: subject("organisation_role", 1, TEXT.owners),
  admins: subject("organisation_role", 2, TEXT.admins),
  shopFloor: subject("conversation", 3, TEXT.shopFloor(accountName("slack"))),
  baker: subject("person", 4, DEMO_BAKER.displayName),
  mailbox: subject("agent_mailbox", 5, accountName("gmail")),
  whatsapp: subject(
    "whatsapp_support",
    6,
    TEXT.whatsapp(accountName("whatsapp")),
  ),
  stockCheck: subject("workflow", 7, TEXT.stockCheck),
} as const;

type Resource = AccessControlGrantView["resource"];

const THIS_WORKSPACE: Resource = {
  targetRefId: reference("target", 1),
  kind: "platform",
  label: TEXT.workspace,
  integrationAccountId: null,
  revision: 1,
};
const SHOP_RECORDS: Resource = {
  targetRefId: reference("target", 2),
  kind: "commerce_scope",
  label: TEXT.records(ORGANISATION_NAME),
  integrationAccountId: null,
  revision: 2,
};
const MENU_LIST: Resource = {
  targetRefId: reference("target", 3),
  kind: "commerce_scope",
  label: TEXT.menuList,
  integrationAccountId: null,
  revision: 4,
};
const MAILBOX: Resource = {
  targetRefId: reference("target", 4),
  kind: "integration_resource",
  label: `Gmail · ${accountName("gmail")}`,
  integrationAccountId: "account_demo_gmail",
  revision: 1,
};

const BASELINE = { kind: "baseline", label: TEXT.baseline } as const;
const OPERATOR = {
  kind: "operator",
  label: TEXT.addedBy(DEMO_PERSON.displayName),
} as const;
const SETUP = { kind: "integration_setup", label: TEXT.setup } as const;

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
            reason: TEXT.revoked,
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
      TEXT.mail,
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
      name: ORGANISATION_NAME,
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
        displayName: accountName("slack"),
        availability: "available",
        updatedAt: Date.now() - 3 * DAY,
        actions: { kind: "none" },
      },
      {
        integrationAccountId: "account_demo_gmail",
        provider: "gmail",
        displayName: accountName("gmail"),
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
