import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { SupplierPayoutStateKind } from "@kiji-kinetics/control-api";
import type { SupplierPayoutRow } from "@kiji-kinetics/area-commerce-contract/server/supplier-payouts";

import {
  SUPPLIER_PAYABLE_SELECT,
  type SupplierPayableRow,
} from "./supplier-payable-store";

export type { SupplierPayoutRow } from "@kiji-kinetics/area-commerce-contract/server/supplier-payouts";

const UNRESOLVED_STATES: readonly SupplierPayoutStateKind[] = [
  "submitting",
  "provider_action_required",
  "provider_pending",
  "return_pending",
  "reversal_pending",
  "indeterminate",
];

export type SupplierPayoutWriteResult =
  | Readonly<{ ok: true; revision: number }>
  | Readonly<{ ok: false; error: "revision_conflict" }>;

export type SupplierPayoutAdvance = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  payoutId: string;
  expectedRevision: number;
  stateKind: SupplierPayoutStateKind;
  approvalDigest: string;
  payoutJson: string;
  now: number;
}>;

export async function advanceSupplierPayout(
  input: SupplierPayoutAdvance,
): Promise<SupplierPayoutWriteResult> {
  return payoutWriteResult(input, await supplierPayoutAdvance(input).run());
}

export function supplierPayoutAdvance(
  input: SupplierPayoutAdvance,
): D1PreparedStatement {
  return input.db
    .prepare(
      `UPDATE supplier_payout
     SET state_kind = ?, approval_digest = ?, payout_json = ?,
         revision = ?, updated_at = ?
     WHERE organisation_id = ? AND payout_id = ? AND revision = ?`,
    )
    .bind(
      input.stateKind,
      input.approvalDigest,
      input.payoutJson,
      input.expectedRevision + 1,
      input.now,
      input.organisationId,
      input.payoutId,
      input.expectedRevision,
    );
}

export function payoutWriteResult(
  { expectedRevision }: SupplierPayoutAdvance,
  written: D1Result | undefined,
): SupplierPayoutWriteResult {
  return (written?.meta.changes ?? 0) > 0
    ? { ok: true, revision: expectedRevision + 1 }
    : { ok: false, error: "revision_conflict" };
}

export async function readSupplierPayout(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  payoutId: string,
): Promise<SupplierPayoutRow | undefined> {
  const row = await db
    .prepare(`${PAYOUT_SELECT} WHERE organisation_id = ? AND payout_id = ?`)
    .bind(organisationId, payoutId)
    .first<SupplierPayoutRow>();
  return row ?? undefined;
}

export async function readSupplierPayoutWithPayable(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  payoutId: string,
): Promise<
  | Readonly<{ payout: SupplierPayoutRow; payable: SupplierPayableRow }>
  | undefined
> {
  const [payouts, payables] = await db.batch([
    db
      .prepare(`${PAYOUT_SELECT} WHERE organisation_id = ? AND payout_id = ?`)
      .bind(organisationId, payoutId),
    db
      .prepare(
        `${SUPPLIER_PAYABLE_SELECT}
         WHERE organisation_id = ? AND payable_id = (
           SELECT payable_id FROM supplier_payout
           WHERE organisation_id = ? AND payout_id = ?)`,
      )
      .bind(organisationId, organisationId, payoutId),
  ]);
  const payout = payouts?.results[0] as SupplierPayoutRow | undefined;
  const payable = payables?.results[0] as SupplierPayableRow | undefined;
  return payout === undefined || payable === undefined
    ? undefined
    : { payout, payable };
}

export async function readSupplierPayoutByIdempotencyKey(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  idempotencyKey: string,
): Promise<SupplierPayoutRow | undefined> {
  const row = await db
    .prepare(
      `${PAYOUT_SELECT} WHERE organisation_id = ? AND idempotency_key = ?`,
    )
    .bind(organisationId, idempotencyKey)
    .first<SupplierPayoutRow>();
  return row ?? undefined;
}

export async function listUnresolvedSupplierPayouts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<readonly SupplierPayoutRow[]> {
  const placeholders = UNRESOLVED_STATES.map(() => "?").join(", ");
  const result = await db
    .prepare(
      `${PAYOUT_SELECT}
     WHERE organisation_id = ? AND state_kind IN (${placeholders})
     ORDER BY updated_at ASC`,
    )
    .bind(organisationId, ...UNRESOLVED_STATES)
    .all<SupplierPayoutRow>();
  return result.results ?? [];
}

const PENDING_PAYOUT_LIMIT = 100;

export async function listPendingSupplierPayouts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  destinationRevisionId: string,
): Promise<readonly SupplierPayoutRow[]> {
  const result = await db
    .prepare(
      `${PAYOUT_SELECT}
     WHERE organisation_id = ? AND state_kind = 'approval_pending'
       AND destination_revision_id = ?
     ORDER BY updated_at, payout_id LIMIT ?`,
    )
    .bind(organisationId, destinationRevisionId, PENDING_PAYOUT_LIMIT)
    .all<SupplierPayoutRow>();
  return result.results;
}

export async function listSupplierPayoutsForSupplier(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  supplierId: string,
): Promise<readonly SupplierPayoutRow[]> {
  const result = await db
    .prepare(
      `${PAYOUT_SELECT}
     WHERE organisation_id = ? AND supplier_id = ?
     ORDER BY updated_at DESC`,
    )
    .bind(organisationId, supplierId)
    .all<SupplierPayoutRow>();
  return result.results ?? [];
}

const MAX_DATED_PAYOUTS = 200;

type DatedSupplierPayout = SupplierPayoutRow &
  Readonly<{ createdAt: number; updatedAt: number }>;

export async function listSupplierPayoutsInWindow(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  window: Readonly<{ from: number; to: number }>,
): Promise<
  Readonly<{ payouts: readonly DatedSupplierPayout[]; truncated: boolean }>
> {
  const result = await db
    .prepare(
      `SELECT ${PAYOUT_COLUMNS}, created_at AS createdAt, updated_at AS updatedAt
     FROM supplier_payout
     WHERE organisation_id = ? AND created_at < ? AND updated_at >= ?
     ORDER BY created_at DESC, payout_id LIMIT ?`,
    )
    .bind(organisationId, window.to, window.from, MAX_DATED_PAYOUTS + 1)
    .all<DatedSupplierPayout>();
  return {
    payouts: result.results.slice(0, MAX_DATED_PAYOUTS),
    truncated: result.results.length > MAX_DATED_PAYOUTS,
  };
}

const PAYOUT_COLUMNS = `
         payout_id AS payoutId, payable_id AS payableId,
         supplier_id AS supplierId, purchase_request_id AS purchaseRequestId,
         rail, integration_account_id AS integrationAccountId,
         destination_revision_id AS destinationRevisionId, currency,
         recipient_amount_minor AS recipientAmountMinor,
         fee_ceiling_minor AS feeCeilingMinor,
         idempotency_key AS idempotencyKey, state_kind AS stateKind,
         approval_digest AS approvalDigest, payout_json AS payoutJson, revision`;

const PAYOUT_SELECT = `SELECT ${PAYOUT_COLUMNS} FROM supplier_payout`;

export async function listSupplierPayoutsForInquiry(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<readonly SupplierPayoutRow[]> {
  const rows = await db
    .prepare(
      `${PAYOUT_SELECT} WHERE organisation_id = ? AND next_inquiry_at <= ?
    AND state_kind IN ('submitting', 'provider_action_required', 'provider_pending', 'return_pending', 'reversal_pending', 'indeterminate', 'settled')
    ORDER BY next_inquiry_at, payout_id LIMIT 50`,
    )
    .bind(organisationId, now)
    .all<SupplierPayoutRow>();
  return rows.results;
}
