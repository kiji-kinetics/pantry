// The Slack notice of a commerce change that a person proposed in the Portal
// (COM-05, "Report"). The operations channel gets one message for each
// approved change, the way it gets a paid order's receipt: typed facts of the
// action ledger, with no model text and no free text of a person. The table
// `commerce_action_notice` keeps what the last try came to, so that the
// Portal can say why a notice did not go out and send it again.
import type { ActionLedgerEntry } from "@kiji-kinetics/authority/actors/action-ledger";
import { sendOperationsCard } from "@kiji-kinetics/actor-runtime/actors/operations-channel";
import type { CommerceActionSlackNotice } from "@kiji-kinetics/commerce-control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { readOperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { commercePortalNoticeDeliveryId } from "@kiji-kinetics/conversation/actors/case/commerce-delivery-ids";
import { commerceApprovalCardTexts } from "./contract/approval-card-texts";

/** The Case of a person's proposal in the Portal: `case_merchant_action_<digest>`. */
const PORTAL_PROPOSAL_CASE_PREFIX = "case_merchant_action_";

export function portalProposalCaseId(digest: string): string {
  return `${PORTAL_PROPOSAL_CASE_PREFIX}${digest}`;
}

/** True for the Case of a person's proposal in the Portal. */
export function isPortalProposalCase(caseId: string): boolean {
  return caseId.startsWith(PORTAL_PROPOSAL_CASE_PREFIX);
}

/** What one try of the notice came to. */
export type PortalActionNoticeResult =
  | Readonly<{ kind: "sent"; ts: string }>
  /** The Organisation has no operations channel, so no notice is due. */
  | Readonly<{ kind: "not_due" }>
  /** Slack did not answer; a try after `retryAt` can pass. */
  | Readonly<{ kind: "waiting"; reason: string; retryAt: number }>
  /** Slack or the Connector refused it; the reason names what to fix. */
  | Readonly<{ kind: "refused"; reason: string }>;

type NoticeRow = Readonly<{
  state: "sent" | "waiting" | "refused";
  attempt: number;
  reason: string | null;
  message_ts: string | null;
  retry_at: number | null;
}>;

/**
 * Posts the notice of one decided action to the operations channel, once.
 * A notice that Slack refused goes out under a new delivery id at the next
 * try, because the Connector keeps a refusal for good; a refused try posted
 * no message, so the channel still gets one message in all.
 */
export async function sendPortalActionNotice(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    entry: ActionLedgerEntry;
    now: number;
  }>,
): Promise<PortalActionNoticeResult> {
  const { scope, entry } = input;
  const nonce = entry.action.nonce.value;
  const destination = await readOperationsDestination(
    scope.database,
    scope.organisationId,
  );
  if (!destination.ok) {
    if (destination.error === "operations_destination_missing")
      return { kind: "not_due" };
    return { kind: "refused", reason: destination.error };
  }
  const row = await readNoticeRow(scope.database, scope.organisationId, nonce);
  if (row?.state === "sent" && row.message_ts !== null)
    return { kind: "sent", ts: row.message_ts };
  const attempt =
    row === null ? 1 : row.state === "refused" ? row.attempt + 1 : row.attempt;
  const texts = commerceApprovalCardTexts.use();
  const sent = await sendOperationsCard(
    input.env,
    scope,
    destination.value,
    {
      deliveryId: commercePortalNoticeDeliveryId(nonce, attempt),
      bindingId: `commerce_notice_binding_${nonce}`,
      caseId: entry.caseId,
      caseRevision: 1,
      text: texts.actionCardText(texts.actionSummary(entry.action), entry),
      idempotencyKey: `commerce_notice:${nonce}:${attempt}`,
      trace: "commerce.portal_action_notice",
    },
    input.now,
  );
  const result: PortalActionNoticeResult =
    sent.kind === "sent"
      ? sent
      : sent.kind === "retry"
        ? { kind: "waiting", reason: sent.reason, retryAt: sent.retryAt }
        : // A Connector that could not take it posted nothing either.
          {
            kind: "refused",
            reason: sent.kind === "refused" ? sent.reason : sent.code,
          };
  await writeNoticeRow(scope.database, {
    organisationId: scope.organisationId,
    nonce,
    attempt,
    result,
    now: input.now,
  });
  return result;
}

/** What the Portal shows of an action's notice. */
export async function readPortalActionNotice(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  nonce: string,
): Promise<CommerceActionSlackNotice> {
  let row: NoticeRow | null;
  try {
    row = await readNoticeRow(db, organisationId, nonce);
  } catch {
    // The notice is secondary: a failed read keeps the action's page.
    return { state: "none" };
  }
  if (row === null) return { state: "none" };
  switch (row.state) {
    case "sent":
      return { state: "sent" };
    case "waiting":
      return {
        state: "waiting",
        reason: row.reason ?? "slack_delivery_unavailable",
        retryAt: row.retry_at ?? 0,
      };
    case "refused":
      return { state: "refused", reason: row.reason ?? "unknown" };
  }
}

async function readNoticeRow(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  nonce: string,
): Promise<NoticeRow | null> {
  const row = await db
    .prepare(
      `SELECT state, attempt, reason, message_ts, retry_at
       FROM commerce_action_notice
       WHERE organisation_id = ? AND action_nonce = ?`,
    )
    .bind(organisationId, nonce)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  const state = row.state;
  return (state === "sent" || state === "waiting" || state === "refused") &&
    typeof row.attempt === "number"
    ? {
        state,
        attempt: row.attempt,
        reason: typeof row.reason === "string" ? row.reason : null,
        message_ts: typeof row.message_ts === "string" ? row.message_ts : null,
        retry_at: typeof row.retry_at === "number" ? row.retry_at : null,
      }
    : null;
}

/** Writes the try's result; a try that changed nothing writes nothing. */
async function writeNoticeRow(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    nonce: string;
    attempt: number;
    result: Exclude<PortalActionNoticeResult, { kind: "not_due" }>;
    now: number;
  }>,
): Promise<void> {
  const { result } = input;
  const state = result.kind;
  const reason = result.kind === "sent" ? null : result.reason;
  const ts = result.kind === "sent" ? result.ts : null;
  const retryAt = result.kind === "waiting" ? result.retryAt : null;
  await db
    .prepare(
      `INSERT INTO commerce_action_notice
         (organisation_id, action_nonce, state, attempt, reason, message_ts, retry_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, action_nonce) DO UPDATE SET
         state = excluded.state,
         attempt = excluded.attempt,
         reason = excluded.reason,
         message_ts = excluded.message_ts,
         retry_at = excluded.retry_at,
         updated_at = excluded.updated_at
       WHERE commerce_action_notice.state IS NOT excluded.state
          OR commerce_action_notice.attempt IS NOT excluded.attempt
          OR commerce_action_notice.reason IS NOT excluded.reason
          OR commerce_action_notice.retry_at IS NOT excluded.retry_at`,
    )
    .bind(
      input.organisationId,
      input.nonce,
      state,
      input.attempt,
      reason,
      ts,
      retryAt,
      input.now,
    )
    .run();
}
