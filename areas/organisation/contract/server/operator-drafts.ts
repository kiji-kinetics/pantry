import type { VariantBy } from "@kiji-kinetics/type-utils";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { SensorLimits } from "@kiji-kinetics/control-api";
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
import type { HandBakeDraft } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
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

type OperatorDraftStatus =
  | Readonly<{ state: "pending"; decidedAt: null; receiptCode: null }>
  | Readonly<{ state: "confirmed"; decidedAt: number; receiptCode: null }>
  | Readonly<{
      state: "settled";
      decidedAt: number;
      receiptCode: string;
    }>
  | Readonly<{ state: "cancelled"; decidedAt: number; receiptCode: null }>
  | Readonly<{ state: "expired"; decidedAt: number; receiptCode: null }>;

export type OperatorConfigurationDraftState = OperatorDraftStatus["state"];

type OperatorDraftFacts = Readonly<{
  draftId: string;
  organisationId: OrganisationId;
  caseId: string;
  actorUserId: string;
  actorPersonId: string;
  command: OperatorDraftCommand;
  commandDigest: string;
  mutationId: string;
  createdAt: number;
  expiresAt: number;
}>;

export type OperatorConfigurationDraftIn<
  State extends OperatorConfigurationDraftState,
> = OperatorDraftFacts & VariantBy<OperatorDraftStatus, "state", State>;

export type OperatorConfigurationDraft = OperatorDraftFacts &
  OperatorDraftStatus;

export type OperatorDraftCommand =
  | Readonly<{ family: "agent_operation"; operation: AgentOperationInput }>
  | Readonly<{
      family: "offer_price_allowance";
      allowance: OfferPriceAllowanceCommand;
    }>
  | Readonly<{ family: "device_command"; command: DeviceDraftCommand }>
  | Readonly<{ family: "workflow_change"; change: WorkflowChangeCommand }>
  | Readonly<{ family: "jev_feature"; command: JevDraftCommand }>
  | Readonly<{ family: "hand_bake"; bake: HandBakeDraft }>
  | Readonly<{
      family: "ledger_entry_reverse";
      reversal: LedgerEntryReverseDraft;
    }>
  | Readonly<{ family: "books_receipt_limit"; change: BooksReceiptLimitDraft }>
  | Readonly<{ family: "shop_day_close"; close: ShopDayCloseDraft }>
  | Readonly<{ family: "books_office_rule"; change: BooksOfficeRuleDraft }>
  | Readonly<{ family: "books_payouts_post"; payouts: BooksPayoutsDraft }>
  | Readonly<{ family: "books_fixed_entry"; entry: BooksFixedEntryDraft }>
  | Readonly<{ family: "books_bill_pay"; payment: BooksBillPayDraft }>
  | Readonly<{ family: "books_asset"; asset: BooksAssetDraft }>
  | Readonly<{ family: "books_year_close"; close: BooksYearCloseDraft }>;

export function isStaffDraft(command: OperatorDraftCommand): boolean {
  return (
    (command.family === "device_command" &&
      command.command.kind !== "device_limits") ||
    command.family === "hand_bake" ||
    command.family === "shop_day_close"
  );
}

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
  | Readonly<{ code: "workflow_revision_conflict" }>
  | Readonly<{ code: "workflow_human_intervention" }>
  | Readonly<{ code: "workflow_approver_required" }>
  | JevDraftRefusal
  | Readonly<{ code: HandBakeRefusalCode }>
  | Readonly<{ code: "bake_stock_unavailable" }>
  | Readonly<{ code: "ledger_entry_already_reversed" }>
  | Readonly<{ code: "books_unavailable" }>
  | Readonly<{ code: ShopDayCloseRefusalCode }>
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

export function isHandBakeRefusal(code: string): code is HandBakeRefusalCode {
  return HAND_BAKE_REFUSALS.some((refusal) => refusal === code);
}

export type ConfirmOperatorDraftInput = Readonly<{
  db: OrganisationDatabase;
  env: Env;
  organisationId: OrganisationId;
  draftId: string;
  controlSessionId?: ControlSessionId;
  actorUserId: string;
  actorRole: ControlRole;
  previewCode: string;
  now: number;
}>;

export function previewCode(commandDigest: string): string {
  return commandDigest.slice(0, 6).toUpperCase();
}

export type OperatorDraftReceipt = Readonly<{
  draft: OperatorConfigurationDraftIn<"settled">;
  snapshot: AgentOperationsSnapshot;
}>;

type OpenWorkflowProposal = Readonly<{
  draftId: string;
  command: WorkflowChangeCommand;
  createdAt: number;
  expiresAt: number;
}>;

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
