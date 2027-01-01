import type { DatabaseSync } from "node:sqlite";

import type {
  AccessGrantTarget,
  GrantSubject,
  RequestAuthority,
} from "@kiji-kinetics/contracts";
import { canonicalJson } from "@kiji-kinetics/std";

import type { Row } from "../support";

export type Grant = Readonly<{
  grantId: string;
  subject: GrantSubject;
  target: AccessGrantTarget;
  isActive: boolean;
  revision: number;
  source: string;
  receipt: string;
  key: string;
  fixed: string;
}>;

type Rule = Readonly<{
  mode: string;
  revision: number;
  source: string;
  receipt: string;
}>;

export type Policy = Readonly<{
  version: number;
  body: string;
  modes: ReadonlyMap<string, string>;
  credentials: readonly string[];
}>;

type Member = Readonly<{
  userId: string;
  personId: string;
  role: string;
  isActive: boolean;
}>;

export type Session = Readonly<{
  sessionId: string;
  userId: string;
  expiresAt: number;
  isRevoked: boolean;
}>;

export type ShopRows = Readonly<{
  status: string;
  lifecycle: string;
  configurationVersion: number;
  projectionRevision: number;
  fence: string | null;
  members: readonly Member[];
  grants: readonly Grant[];
  rules: ReadonlyMap<string, Rule>;
  policy: Policy | null;
  copy: string | null;
  accounts: ReadonlyMap<
    string,
    Readonly<{ provider: string; isActive: boolean; isConnected: boolean }>
  >;
  workflows: ReadonlyMap<
    string,
    Readonly<{ version: number; isEnabled: boolean }>
  >;
  approvers: readonly string[];
  approverAudits: readonly string[];
  budgetRevision: number;
  isBudgetApplied: boolean;
  copyWrittenAtMs: number;
  receipts: number;
  lastReceipt: string;
  audits: number;
}>;

export type Snapshot = Readonly<{
  shops: ReadonlyMap<string, ShopRows>;
  sessions: ReadonlyMap<string, Session>;
}>;

const SHOP_ROWS = `
  SELECT organisation.organisation_id AS id, organisation.status, onboarding.lifecycle,
         onboarding.configuration_version AS configurationVersion,
         onboarding.projection_revision AS projectionRevision,
         (SELECT fence_token FROM organisation_placement AS placement
           WHERE placement.organisation_id = organisation.organisation_id AND placement.status = 'active') AS fence,
         (SELECT COUNT(*) || '/' || SUM(revision) FROM access_grant AS held
           WHERE held.organisation_id = organisation.organisation_id) AS grantMark,
         (SELECT COUNT(*) || '/' || SUM(revision) FROM organisation_capability_policy AS rule
           WHERE rule.organisation_id = organisation.organisation_id) AS ruleMark,
         (SELECT MAX(version) FROM policy_snapshot AS policy
           WHERE policy.organisation_id = organisation.organisation_id) AS policyVersion,
         (SELECT value FROM simulated_key_value
           WHERE key = 'policy:' || organisation.organisation_id || ':latest') AS copy,
         (SELECT written_at FROM simulated_key_value
           WHERE key = 'policy:' || organisation.organisation_id || ':latest') AS copyWrittenAtMs,
         (SELECT applied_revision = revision FROM workspace_ai_budget AS budget
           WHERE budget.organisation_id = organisation.organisation_id) AS isBudgetApplied,
         (SELECT revision FROM workspace_ai_budget AS budget
           WHERE budget.organisation_id = organisation.organisation_id) AS budgetRevision,
         (SELECT COUNT(*) FROM control_mutation_receipt AS receipt
           WHERE receipt.organisation_scope = organisation.organisation_id) AS receipts,
         (SELECT receipt_id FROM control_mutation_receipt AS receipt
           WHERE receipt.organisation_scope = organisation.organisation_id
           ORDER BY receipt.rowid DESC LIMIT 1) AS lastReceipt,
         (SELECT COUNT(*) FROM onboarding_audit_event AS audit
           WHERE audit.organisation_id = organisation.organisation_id) AS audits
    FROM organisation
    JOIN organisation_onboarding AS onboarding
      ON onboarding.organisation_id = organisation.organisation_id`;

export function snapshotReader(database: DatabaseSync): () => Snapshot {
  const statement = (query: string) => {
    const prepared = database.prepare(query);
    return (...values: string[]) => prepared.all(...values) as Row[];
  };
  const shops = statement(SHOP_ROWS);
  const members = statement(
    "SELECT * FROM service_role_grant WHERE organisation_id = ? ORDER BY person_id",
  );
  const grants = statement(
    "SELECT * FROM access_grant WHERE organisation_id = ? ORDER BY grant_id",
  );
  const rules = statement(
    "SELECT * FROM organisation_capability_policy WHERE organisation_id = ?",
  );
  const policy = statement(
    "SELECT * FROM policy_snapshot WHERE organisation_id = ? ORDER BY version DESC LIMIT 1",
  );
  const accounts = statement(
    `SELECT account.integration_account_id AS id, account.provider,
            account.lifecycle = 'active' AS isActive,
            account.lifecycle = 'active' AND connection.lifecycle = 'active' AND
              generation.lifecycle = 'active' AS isConnected
       FROM integration_account AS account
       JOIN provider_connection AS connection USING (provider_connection_id)
       JOIN provider_credential_generation AS generation
         ON generation.provider_connection_id = connection.provider_connection_id
        AND generation.credential_generation = connection.credential_generation
      WHERE account.organisation_id = ?`,
  );
  const workflows = statement(
    "SELECT subscription_id AS id, version, enabled FROM cue_subscription WHERE organisation_id = ?",
  );
  const approvers = statement(
    "SELECT person_id AS id FROM person_authz_role WHERE organisation_id = ? ORDER BY person_id",
  );
  const approverAudits = statement(
    "SELECT audit_id AS id FROM person_authz_audit WHERE organisation_id = ?",
  );
  const sessions = statement("SELECT * FROM control_session");
  const known = new Map<string, unknown>();
  const unchanged = <Value>(key: string, take: () => Value): Value => {
    if (!known.has(key)) known.set(key, take());
    return known.get(key) as Value;
  };
  return () => ({
    shops: new Map(
      shops().map((row) => {
        const id = String(row.id);
        return [
          id,
          {
            status: String(row.status),
            lifecycle: String(row.lifecycle),
            configurationVersion: Number(row.configurationVersion),
            projectionRevision: Number(row.projectionRevision),
            fence: row.fence === null ? null : String(row.fence),
            members: members(id).map(memberOf),
            grants: unchanged(`${id} grants ${row.grantMark}`, () =>
              grants(id).map(grantOf),
            ),
            rules: unchanged(
              `${id} rules ${row.ruleMark}`,
              () => new Map(rules(id).map(ruleOf)),
            ),
            policy: unchanged(
              `${id} policy ${row.policyVersion}`,
              () => policy(id).map(policyOf)[0] ?? null,
            ),
            copy: row.copy === null ? null : String(row.copy),
            accounts: new Map(
              accounts(id).map((account) => [
                String(account.id),
                {
                  provider: String(account.provider),
                  isActive: account.isActive === 1,
                  isConnected: account.isConnected === 1,
                },
              ]),
            ),
            workflows: new Map(
              workflows(id).map((workflow) => [
                String(workflow.id),
                {
                  version: Number(workflow.version),
                  isEnabled: workflow.enabled === 1,
                },
              ]),
            ),
            approvers: approvers(id).map((person) => String(person.id)),
            approverAudits: approverAudits(id).map((audit) => String(audit.id)),
            budgetRevision: Number(row.budgetRevision),
            isBudgetApplied: row.isBudgetApplied === 1,
            copyWrittenAtMs: Number(row.copyWrittenAtMs),
            receipts: Number(row.receipts),
            lastReceipt: String(row.lastReceipt),
            audits: Number(row.audits),
          },
        ];
      }),
    ),
    sessions: new Map(
      sessions().map((row) => [String(row.control_session_id), sessionOf(row)]),
    ),
  });
}

function memberOf(row: Row): Member {
  return {
    userId: String(row.user_id),
    personId: String(row.person_id),
    role: String(row.role),
    isActive: row.status === "active",
  };
}

function sessionOf(row: Row): Session {
  return {
    sessionId: String(row.control_session_id),
    userId: String(row.user_id),
    expiresAt: Number(row.expires_at),
    isRevoked: row.revoked_at !== null,
  };
}

function sourceOf(provenance: unknown): Pick<Rule, "source" | "receipt"> {
  const { kind, mutationReceiptId, materializationReceiptId } = JSON.parse(
    String(provenance),
  ) as Record<string, string | undefined>;
  return {
    source: String(kind),
    receipt: String(mutationReceiptId ?? materializationReceiptId),
  };
}

function grantOf(row: Row): Grant {
  const subject = JSON.parse(String(row.subject_json)) as GrantSubject;
  const target = JSON.parse(String(row.target_json)) as AccessGrantTarget;
  return {
    grantId: String(row.grant_id),
    subject,
    target,
    isActive: row.lifecycle === "active",
    revision: Number(row.revision),
    ...sourceOf(row.provenance_json),
    key: canonicalJson({ subject, target }),
    fixed: `${row.subject_json} ${row.target_json}`,
  };
}

function ruleOf(row: Row): readonly [string, Rule] {
  return [
    String(row.capability_id),
    {
      mode: String(row.mode),
      revision: Number(row.revision),
      ...sourceOf(row.provenance_json),
    },
  ];
}

function policyOf(row: Row): Policy {
  const body = JSON.parse(String(row.body)) as {
    authz: Record<
      "allowedTools" | "deniedTools" | "approvalRequired",
      string[]
    >;
    egress: { injections: { credentialRef: string }[] };
  };
  const { allowedTools, deniedTools, approvalRequired } = body.authz;
  return {
    version: Number(row.version),
    body: String(row.body),
    modes: new Map([
      ...deniedTools.map((id) => [id, "disabled"] as const),
      ...allowedTools.map((id) => [id, "enabled"] as const),
      ...approvalRequired.map((id) => [id, "approval_required"] as const),
    ]),
    credentials: body.egress.injections.map(
      ({ credentialRef }) => credentialRef,
    ),
  };
}

export const allows = (policy: Policy | null, capabilityId: string): boolean =>
  (policy?.modes.get(capabilityId) ?? "disabled") !== "disabled";

function isCurrentWorkflow(
  { workflows }: ShopRows,
  {
    workflowId,
    workflowRevision,
  }: Readonly<{ workflowId: string; workflowRevision: number }>,
): boolean {
  const workflow = workflows.get(workflowId);
  return workflow?.isEnabled === true && workflow.version === workflowRevision;
}

export function isLive(rows: ShopRows, authority: RequestAuthority): boolean {
  if (rows.status !== "active") return false;
  switch (authority.kind) {
    case "control":
      return (
        rows.lifecycle === "active" &&
        rows.configurationVersion === authority.membershipRevision &&
        rows.members.some(
          ({ userId, personId, role, isActive }) =>
            isActive &&
            userId === authority.userId &&
            personId === authority.requesterPersonId &&
            role === authority.role,
        )
      );
    case "direct_conversation":
    case "shared_conversation": {
      const account = rows.accounts.get(authority.integrationAccountId);
      return (
        account?.provider === "slack" &&
        account.isConnected &&
        rows.configurationVersion === authority.membershipRevision &&
        rows.members.some(
          ({ personId, role, isActive }) =>
            isActive &&
            personId === authority.requesterPersonId &&
            role === authority.role,
        )
      );
    }
    case "workflow":
      return isCurrentWorkflow(rows, authority);
    default:
      throw new Error(`No simulated ${authority.kind}`);
  }
}

export function isAdmitted(
  rows: ShopRows,
  authority: RequestAuthority,
  action: string,
): boolean {
  if (!["active", "deleted"].includes(rows.status)) return false;
  if (authority.kind === "workflow")
    return isLive({ ...rows, status: "active" }, authority);
  if (!("requesterPersonId" in authority)) return false;
  return rows.members.some(
    ({ personId, role, isActive }) =>
      isActive &&
      personId === authority.requesterPersonId &&
      (role !== "viewer" || action === "disclose" || action === "replay"),
  );
}

function isForAuthority(
  subject: GrantSubject,
  authority: RequestAuthority,
): boolean {
  switch (subject.kind) {
    case "organisation_role":
      return "role" in authority && authority.role === subject.role;
    case "person":
      return (
        authority.kind !== "shared_conversation" &&
        "requesterPersonId" in authority &&
        authority.requesterPersonId === subject.personId
      );
    case "conversation":
      return (
        authority.kind === "shared_conversation" &&
        authority.integrationAccountId === subject.integrationAccountId &&
        authority.conversationId === subject.conversationId
      );
    case "workflow":
      return (
        authority.kind === "workflow" &&
        authority.workflowId === subject.workflowId &&
        authority.workflowRevision === subject.workflowRevision
      );
    default:
      return false;
  }
}

export const grantsOf = (
  rows: ShopRows,
  authority: RequestAuthority,
): readonly Grant[] =>
  rows.grants.filter(
    ({ isActive, subject }) => isActive && isForAuthority(subject, authority),
  );

export const marksOf = (
  grants: readonly Readonly<{ grantId: string; revision: number }>[],
): string =>
  grants
    .map(({ grantId, revision }) => `${grantId}@${revision}`)
    .sort()
    .join(" ");

function rightOf(target: AccessGrantTarget): string {
  switch (target.kind) {
    case "provider_resource":
      return `${target.capabilityId} ${target.integrationAccountId} ${target.resourceScope}`;
    case "file_resource":
      return `${target.capabilityId} ${target.integrationAccountId} ${target.scope.providerFileId}`;
    default:
      return target.capabilityId;
  }
}

export function rightsOf(
  grants: readonly Readonly<{ target: AccessGrantTarget }>[],
  policy: Policy | null,
): string {
  return [
    ...new Set(
      grants
        .filter(({ target }) => allows(policy, target.capabilityId))
        .map(({ target }) => rightOf(target)),
    ),
  ]
    .sort()
    .join("\n");
}

export const isOneOf = (rights: string, target: AccessGrantTarget): boolean => {
  const held = rights.split("\n");
  return (
    held.includes(rightOf(target)) ||
    (target.kind === "provider_resource" &&
      held.includes(rightOf({ ...target, resourceScope: "*" })))
  );
};

export function isCurrentSubject(
  rows: ShopRows,
  subject: GrantSubject,
): boolean {
  switch (subject.kind) {
    case "organisation_role":
      return rows.status === "active";
    case "person":
      return rows.members.some(
        ({ personId, isActive }) => isActive && personId === subject.personId,
      );
    case "conversation": {
      const account = rows.accounts.get(subject.integrationAccountId);
      return account?.provider === "slack" && account.isActive;
    }
    case "workflow":
      return isCurrentWorkflow(rows, subject);
    default:
      return false;
  }
}
