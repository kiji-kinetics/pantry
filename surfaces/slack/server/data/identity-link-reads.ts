import { parseUserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { parsePersonId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import type {
  SlackIdentityLinks,
  SlackLinkedMember,
} from "@kiji-kinetics/conversation/actors/action-mutation-execution";

// The reads of the Slack identity links that the conversation module makes
// (Refactor 17). The Worker registers them (`worker-ports.ts`). Each one is
// one D1 read and writes nothing.

/**
 * The member behind a Slack user, right now: a verified link to their Pantry
 * user in the Slack workspace of an active Slack account, and an active
 * membership. Null when there is none. Each caller checks the role that its
 * action needs.
 */
export const resolveSlackLinkedMember: SlackIdentityLinks["resolveLinkedMember"] =
  async (db, input): Promise<SlackLinkedMember | null> => {
    const row = await db
      .prepare(
        `SELECT identity_link.user_id AS userId, membership.person_id AS personId,
              membership.role AS role
       FROM integration_account AS account
       JOIN external_identity_link AS identity_link
         ON identity_link.organisation_id = account.organisation_id
        AND identity_link.workspace_connection_id = account.provider_connection_id
        AND identity_link.workspace_id = ? AND identity_link.external_user_id = ?
       JOIN service_role_grant AS membership
         ON membership.organisation_id = identity_link.organisation_id
        AND membership.user_id = identity_link.user_id AND membership.status = 'active'
       WHERE account.organisation_id = ? AND account.integration_account_id = ?
         AND account.provider = 'slack' AND account.lifecycle = 'active'`,
      )
      .bind(
        input.workspaceId,
        input.slackUserId,
        input.organisationId,
        input.integrationAccountId,
      )
      .first<{
        readonly userId: unknown;
        readonly personId: unknown;
        readonly role: unknown;
      }>();
    if (
      row === null ||
      typeof row.personId !== "string" ||
      typeof row.userId !== "string" ||
      (row.role !== "owner" &&
        row.role !== "admin" &&
        row.role !== "operator" &&
        row.role !== "viewer")
    )
      return null;
    const userId = parseUserId(row.userId);
    const personId = parsePersonId(row.personId);
    return userId.ok && personId.ok
      ? { userId: userId.value, personId: personId.value, role: row.role }
      : null;
  };

export const SLACK_IDENTITY_LINKS: SlackIdentityLinks = {
  resolveLinkedMember: resolveSlackLinkedMember,
  async linkedSlackUserIds(db, organisationId, userId) {
    const links = await db
      .prepare(
        `SELECT external_user_id FROM external_identity_link
       WHERE organisation_id = ? AND user_id = ?`,
      )
      .bind(organisationId, userId)
      .all<{ external_user_id: string }>();
    return links.results.map((link) => link.external_user_id);
  },
};

/** The Slack user of a member, in a workspace of an active Slack account. */
export type MemberSlackLink = Readonly<{
  userId: string;
  slackUserId: string;
  workspaceId: string;
  integrationAccountId: string;
}>;

/**
 * The verified Slack links of members in the active Slack accounts of the
 * Organisation, the newest first. One D1 read; it writes nothing.
 */
export async function readMemberSlackLinks(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  userIds: readonly string[],
): Promise<readonly MemberSlackLink[]> {
  if (userIds.length === 0) return [];
  const links = await db
    .prepare(
      `SELECT identity_link.user_id AS userId,
              identity_link.external_user_id AS slackUserId,
              identity_link.workspace_id AS workspaceId,
              account.integration_account_id AS integrationAccountId
       FROM external_identity_link AS identity_link
       JOIN integration_account AS account
         ON account.organisation_id = identity_link.organisation_id
        AND account.provider_connection_id = identity_link.workspace_connection_id
        AND account.provider = 'slack' AND account.lifecycle = 'active'
       WHERE identity_link.organisation_id = ?
         AND identity_link.user_id IN (SELECT value FROM json_each(?))
       ORDER BY identity_link.verified_at DESC`,
    )
    .bind(organisationId, JSON.stringify(userIds))
    .all<MemberSlackLink>();
  return links.results;
}
