import {
  parseMailOrganizationView,
  type MailOrganizationView,
} from "@kiji-kinetics/control-api";
import { gmailConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { authorizeMailSource } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import {
  currentMemberReader,
  memberControlAuthority,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { findInboxConnector } from "./agent-mailbox-connector";

/** `view` null: no Connector ever worked for the mailbox, so it has no rule. */
type MailRulesRead =
  | Readonly<{ kind: "read"; view: MailOrganizationView | null }>
  | Readonly<{ kind: "missing" | "unavailable" }>;

/**
 * The rules of one mailbox for a member who may read its mail. It reserves no
 * Connector, and it asks the right one more time after the Connector answered.
 */
export async function readMailRules(
  env: Env,
  reader: MemberReader,
  integrationAccountId: IntegrationAccountId,
): Promise<MailRulesRead> {
  const authority = await mailReaderAuthority(
    env,
    reader,
    integrationAccountId,
  );
  if (authority === null) return { kind: "missing" };
  const connector = await findInboxConnector(
    env,
    reader.executionScope,
    gmailConnectorIdValue(integrationAccountId),
  );
  if (connector === null) return { kind: "read", view: null };
  const result = await connector.stub.readMailOrganization({
    identity: connector.identity,
    integrationAccountId,
    authority,
    messageIds: [],
  });
  const current = await currentMemberReader(reader);
  if (
    current === null ||
    (await mailReaderAuthority(env, current, integrationAccountId)) === null
  )
    return { kind: "missing" };
  if (!result.ok)
    return {
      kind:
        result.error.code === "mail_inbox_not_found"
          ? "missing"
          : "unavailable",
    };
  const view = parseMailOrganizationView(result.value);
  return view === null ? { kind: "unavailable" } : { kind: "read", view };
}

/** The authority of a member who may read the mail of this mailbox. */
export async function mailReaderAuthority(
  env: Env,
  reader: MemberReader,
  integrationAccountId: IntegrationAccountId,
): Promise<Awaited<ReturnType<typeof memberControlAuthority>>> {
  const authority = await memberControlAuthority(reader);
  return authority !== null &&
    (await authorizeMailSource(env, authority, integrationAccountId)) !== null
    ? authority
    : null;
}
