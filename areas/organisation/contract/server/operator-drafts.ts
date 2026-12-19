import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { SensorLimits, ShopHoursChange } from "@kiji-kinetics/control-api";
import type {
  BooksAssetDraft,
  BooksBillPayDraft,
  BooksFixedEntryDraft,
  BooksOfficeRuleDraft,
  BooksPayoutsDraft,
  BooksReceiptLimitDraft,
  BooksYearCloseDraft,
  LedgerEntryReverseDraft,
} from "@kiji-kinetics/area-books-contract/server/books-entries";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type {
  AgentOperationInput,
  AgentOperationsSnapshot,
} from "@kiji-kinetics/agent/data/agent-operations";
import type {
  BakeStockLevelInput,
  HandBakeDraft,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { WorkflowChangeCommand } from "@kiji-kinetics/area-kitchen-contract/server/workflow-changes";
import type {
  ShopDayCloseDraft,
  ShopDayCloseRefusalCode,
} from "@kiji-kinetics/area-kitchen-contract/server/shop-day-close";
import type {
  JevDraftCommand,
  JevDraftRefusal,
} from "@kiji-kinetics/area-integrations-contract/server/jev-draft";
import type { OfferPriceAllowanceCommand } from "@kiji-kinetics/area-commerce-contract/server/offer-price-allowance";

// The configuration drafts that an operator or the chat agent asks for and a
// person confirms, as the Organisation services name them. A part of the
// Organisation contract.

export type OperatorConfigurationDraftState =
  "pending" | "confirmed" | "settled" | "cancelled" | "expired";

/**
 * A configuration change an operator asked for, stored before it is shown.
 *
 * Slack has no durable form state, so a preview an operator confirms minutes
 * later must be recoverable from something other than the message. The draft
 * is that record: it holds the exact normalized command, who may confirm it,
 * and the digest confirmation is bound to.
 *
 * This is a distinct origin from an agent suggesting a change to itself.
 * Only a direct operator request creates one.
 */
export type OperatorConfigurationDraft = Readonly<{
  draftId: string;
  organisationId: OrganisationId;
  /** The Case the request arrived in, which scopes confirmation. */
  caseId: string;
  /** The control identity linked to the verified Slack account. */
  actorUserId: string;
  actorPersonId: string;
  /** The typed command, exactly as it will be applied. */
  command: OperatorDraftCommand;
  /** Confirmation must present this digest, so the text cannot drift. */
  commandDigest: string;
  /** One stable identity for the mutation, reused across retries. */
  mutationId: string;
  state: OperatorConfigurationDraftState;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  /** The outcome of applying it, so a lost response can be read back. */
  receiptCode: string | null;
}>;

/**
 * What one draft can carry.
 *
 * Agent configuration and a price allowance are different kinds of state with
 * different owners — one is D1, the other Commerce — so they keep separate
 * typed boundaries rather than being forced into one union. The draft carries
 * either, because the thing a draft models is "a change an operator asked for
 * and must confirm", which is true of both.
 */
export type OperatorDraftCommand =
  | Readonly<{ family: "agent_operation"; operation: AgentOperationInput }>
  | Readonly<{
      family: "offer_price_allowance";
      allowance: OfferPriceAllowanceCommand;
    }>
  | Readonly<{ family: "device_command"; command: DeviceDraftCommand }>
  | Readonly<{ family: "workflow_change"; change: WorkflowChangeCommand }>
  /** A Jev switch that the chat agent proposed (Plan 88). */
  | Readonly<{ family: "jev_feature"; command: JevDraftCommand }>
  /** A bake stock level that the chat agent proposed (Plan 24 S1). */
  | Readonly<{ family: "bake_stock_level"; level: BakeStockLevelInput }>
  /** A bake that a person made by hand and the chat agent records for them. */
  | Readonly<{ family: "hand_bake"; bake: HandBakeDraft }>
  /** A change of the shop hours that the chat agent proposed (Plan 102). */
  | Readonly<{ family: "shop_hours"; change: ShopHoursChange }>
  /** The reversal of a ledger entry that the chat agent proposed (Plan 110). */
  | Readonly<{
      family: "ledger_entry_reverse";
      reversal: LedgerEntryReverseDraft;
    }>
  /** A new limit under which a receipt posts by itself (Plan 110, D4). */
  | Readonly<{ family: "books_receipt_limit"; change: BooksReceiptLimitDraft }>
  /** The close of the shop's day that the chat agent proposed (Plan 110). */
  | Readonly<{ family: "shop_day_close"; close: ShopDayCloseDraft }>
  /** The office rule of the receipt photos (Plan 110). */
  | Readonly<{ family: "books_office_rule"; change: BooksOfficeRuleDraft }>
  /** The post of the payouts of a month (Plan 110 phase 3). */
  | Readonly<{ family: "books_payouts_post"; payouts: BooksPayoutsDraft }>
  /** A new fixed entry of the books: rent, a loan (Plan 110 phase 6). */
  | Readonly<{ family: "books_fixed_entry"; entry: BooksFixedEntryDraft }>
  /** The payment of open bills of one supplier (Plan 110 phase 3). */
  | Readonly<{ family: "books_bill_pay"; payment: BooksBillPayDraft }>
  /** A new fixed asset of the books with its write-off rule (Plan 113). */
  | Readonly<{ family: "books_asset"; asset: BooksAssetDraft }>
  /** The close of a business year of the books (Plan 113). */
  | Readonly<{ family: "books_year_close"; close: BooksYearCloseDraft }>;

/**
 * The draft is work of the day, so an operator confirms it. Each other draft
 * changes the setup of the shop, and an admin or the owner confirms it.
 */
export function isStaffDraft(command: OperatorDraftCommand): boolean {
  return (
    // A sensor's limits are setup of the shop, as on the Devices page.
    (command.family === "device_command" &&
      command.command.kind !== "device_limits") ||
    command.family === "hand_bake" ||
    command.family === "shop_hours" ||
    command.family === "shop_day_close"
  );
}

/** A change to a shop device that an agent proposed and a person confirms. */
export type DeviceDraftCommand =
  | Readonly<{
      kind: "device_restrict";
      deviceId: string;
      deviceName: string;
      reason: string;
    }>
  | Readonly<{
      kind: "device_resume";
      deviceId: string;
      deviceName: string;
    }>
  /** Every limit that a sensor has after the change. */
  | Readonly<{
      kind: "device_limits";
      deviceId: string;
      deviceName: string;
      limits: SensorLimits;
    }>;

export type OperatorDraftError =
  | Readonly<{ code: "operator_draft_authority_inactive" }>
  | Readonly<{ code: "operator_draft_invalid"; field: string }>
  | Readonly<{ code: "operator_draft_not_found" }>
  | Readonly<{ code: "operator_draft_expired" }>
  | Readonly<{
      code: "operator_draft_not_pending";
      state: OperatorConfigurationDraftState;
    }>
  | Readonly<{ code: "operator_draft_actor_mismatch" }>
  | Readonly<{ code: "operator_draft_digest_mismatch" }>
  | Readonly<{ code: "operator_draft_persistence_failed" }>
  /** The applied recipe moved after the proposal read it. */
  | Readonly<{ code: "workflow_revision_conflict" }>
  /** A person changed the same steps in the shared draft. */
  | Readonly<{ code: "workflow_human_intervention" }>
  /** A proposal needs a signed-in person, because it writes to the shared draft. */
  | Readonly<{ code: "workflow_approver_required" }>
  /** A Jev switch that could not turn on, in the words of Settings › Jev. */
  | JevDraftRefusal
  /** A bake stock level that the Bakes page would refuse too. */
  | Readonly<{
      code: "bake_level_invalid" | "bake_recipe_missing" | "bake_level_stale";
    }>
  /** A hand bake that the Bakes page would refuse too. */
  | Readonly<{ code: HandBakeRefusalCode }>
  /**
   * Nobody knows if the hand bake changed the stock. The draft stays claimed,
   * and the next confirmation finishes it: it counts one time.
   */
  | Readonly<{ code: "bake_stock_unavailable" }>
  /** The shop has no saved hours, so a change of one day has no week to go into. */
  | Readonly<{ code: "shop_hours_not_set" }>
  /**
   * A reversal under another key came first, after the card was written:
   * the entry that the person saw is reversed already.
   */
  | Readonly<{ code: "ledger_entry_already_reversed" }>
  /** A close of the day that the Close the day sheet would refuse too. */
  | Readonly<{ code: ShopDayCloseRefusalCode }>
  /**
   * Nobody knows if the day closed. The draft stays claimed, and the next
   * confirmation finishes it under the same key: the day closes one time.
   */
  | Readonly<{ code: "commerce_unavailable" }>;

const HAND_BAKE_REFUSALS = [
  "bake_level_missing",
  "bake_proposal_active",
  "bake_quantity_invalid",
  "bake_role_insufficient",
  "bake_hand_record_unsettled",
  "bake_hand_record_recent",
  "bake_stock_refused",
] as const;

type HandBakeRefusalCode = (typeof HAND_BAKE_REFUSALS)[number];

/** True for a refusal of a hand bake that changed nothing. */
export function isHandBakeRefusal(code: string): code is HandBakeRefusalCode {
  return HAND_BAKE_REFUSALS.some((refusal) => refusal === code);
}

export type ConfirmOperatorDraftInput = Readonly<{
  db: OrganisationDatabase;
  /**
   * Needed because carrying out a command may reach past D1 — opening a Case
   * for a manual run, or resolving published-resource evidence.
   */
  env: Env;
  organisationId: OrganisationId;
  draftId: string;
  /** The Portal session that confirms. A recipe change writes to a shared draft with it. */
  controlSessionId?: ControlSessionId;
  /** Who is confirming, resolved from the verified account, not the message. */
  actorUserId: string;
  /**
   * The confirmer's current role, read fresh for this message. A manual run
   * opens a Case under this authority, so it must be the role they hold now,
   * never one assumed for them.
   */
  actorRole: ControlRole;
  /**
   * The short code the preview displayed and the operator repeated back.
   *
   * Checked against the stored draft's own code, so a reply written for an
   * earlier preview cannot accept the change that replaced it.
   */
  previewCode: string;
  now: number;
}>;

/**
 * A short code identifying the exact change a preview showed.
 *
 * The operator repeats it when accepting, which is what ties their reply to
 * the change they read. Without it a reply to an older preview would accept
 * whatever change happens to be pending when it arrives.
 */
export function previewCode(commandDigest: string): string {
  return commandDigest.slice(0, 6).toUpperCase();
}

export type OperatorDraftReceipt = Readonly<{
  draft: OperatorConfigurationDraft;
  snapshot: AgentOperationsSnapshot;
}>;

type OpenWorkflowProposal = Readonly<{
  draftId: string;
  command: WorkflowChangeCommand;
  createdAt: number;
  expiresAt: number;
}>;

/** Proposals that wait for this person, for one recipe. */
export async function listOpenWorkflowProposals(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  workflowId: string,
  actorUserId: string,
  now: number,
): Promise<readonly OpenWorkflowProposal[]> {
  const rows = await db
    .prepare(
      `SELECT draft_id AS draftId,
              json_extract(command_json, '$.change') AS command,
              created_at AS createdAt, expires_at AS expiresAt
         FROM operator_configuration_draft
        WHERE organisation_id = ? AND actor_user_id = ?
          AND state = 'pending' AND expires_at > ?
          AND json_extract(command_json, '$.family') = 'workflow_change'
          AND json_extract(command_json, '$.change.workflowId') = ?
        ORDER BY created_at DESC LIMIT 5`,
    )
    .bind(organisationId, actorUserId, now, workflowId)
    .all<
      Readonly<{
        draftId: string;
        command: string;
        createdAt: number;
        expiresAt: number;
      }>
    >();
  return (rows.results ?? []).map((row) => ({
    draftId: row.draftId,
    command: JSON.parse(row.command) as WorkflowChangeCommand,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  }));
}
