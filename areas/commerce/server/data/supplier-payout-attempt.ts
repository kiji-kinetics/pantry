import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { PayoutAttemptStore } from "../payouts/executor";
import { PAYOUT_EVENT_ATTEMPT_MATCH } from "./supplier-payout-event-inbox";
import {
  payoutWriteResult,
  supplierPayoutAdvance,
  type SupplierPayoutAdvance,
  type SupplierPayoutWriteResult,
} from "./supplier-payout-store";

type SupplierPayoutAttemptRecord = Readonly<{
  payoutId: string;
  attemptId: string;
  approvalDigest: string;
  requestIdentity: string;
  dispatchedAt: number;
}> &
  (
    | Readonly<{
        providerTransferId: null;
        fundingOperationId: null;
      }>
    | Readonly<{
        providerTransferId: string;
        fundingOperationId: string | null;
      }>
  );

export function createSupplierPayoutAttemptStore(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    now: () => number;
  }>,
): PayoutAttemptStore {
  return {
    async recordFundingDispatch(funding) {
      const written = await input.db
        .prepare(
          `UPDATE supplier_payout_attempt AS a
         SET funding_operation_id = ?, updated_at = ?
         WHERE organisation_id = ? AND attempt_id = ? AND payout_id = ? AND provider_transfer_id = ?
           AND funding_operation_id IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM supplier_payout p
             JOIN supplier_payout_event e
               ON e.organisation_id = p.organisation_id
              AND e.rail = p.rail
              AND e.integration_account_id = p.integration_account_id
              AND ${PAYOUT_EVENT_ATTEMPT_MATCH}
             WHERE p.organisation_id = ? AND p.payout_id = ? AND e.status = 'conflict'
           )`,
        )
        .bind(
          funding.fundingOperationId,
          input.now(),
          input.organisationId,
          funding.attemptId,
          funding.payoutId,
          funding.providerTransferId,
          input.organisationId,
          funding.payoutId,
        )
        .run();
      return written.meta.changes === 1;
    },

    async recordProviderTransfer(transfer) {
      const written = await input.db
        .prepare(
          `UPDATE supplier_payout_attempt
         SET provider_transfer_id = ?, updated_at = ?
         WHERE organisation_id = ? AND attempt_id = ? AND payout_id = ? AND provider_transfer_id IS NULL`,
        )
        .bind(
          transfer.providerTransferId,
          input.now(),
          input.organisationId,
          transfer.attemptId,
          transfer.payoutId,
        )
        .run();
      if ((written.meta.changes ?? 0) !== 1) {
        const existing = await readSupplierPayoutAttempt(
          input.db,
          input.organisationId,
          transfer.attemptId,
        );
        if (
          existing?.payoutId !== transfer.payoutId ||
          existing.providerTransferId !== transfer.providerTransferId
        ) {
          throw new Error("payout_transfer_identity_conflict");
        }
      }
    },
  };
}

export async function dispatchSupplierPayout(
  input: SupplierPayoutAdvance &
    Readonly<{ attemptId: string; requestIdentity: string }>,
): Promise<SupplierPayoutWriteResult> {
  const [advanced] = await input.db.batch([
    supplierPayoutAdvance(input),
    input.db
      .prepare(
        `INSERT INTO supplier_payout_attempt (
         organisation_id, payout_id, attempt_id, approval_digest, request_identity,
         provider_transfer_id, funding_operation_id, dispatched_at, updated_at
       ) SELECT ?, ?, ?, ?, ?, NULL, NULL, ?, ? WHERE changes() = 1`,
      )
      .bind(
        input.organisationId,
        input.payoutId,
        input.attemptId,
        input.approvalDigest,
        input.requestIdentity,
        input.now,
        input.now,
      ),
  ]);
  return payoutWriteResult(input, advanced);
}

export async function readSupplierPayoutAttempt(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  attemptId: string,
): Promise<SupplierPayoutAttemptRecord | undefined> {
  const row = await db
    .prepare(
      `SELECT payout_id AS payoutId, attempt_id AS attemptId,
            approval_digest AS approvalDigest, request_identity AS requestIdentity,
            provider_transfer_id AS providerTransferId,
            funding_operation_id AS fundingOperationId,
            dispatched_at AS dispatchedAt
     FROM supplier_payout_attempt
     WHERE organisation_id = ? AND attempt_id = ?`,
    )
    .bind(organisationId, attemptId)
    .first<SupplierPayoutAttemptRecord>();
  return row ?? undefined;
}

export async function listSupplierPayoutAttempts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  payoutId: string,
): Promise<readonly SupplierPayoutAttemptRecord[]> {
  const result = await db
    .prepare(
      `SELECT payout_id AS payoutId, attempt_id AS attemptId,
            approval_digest AS approvalDigest, request_identity AS requestIdentity,
            provider_transfer_id AS providerTransferId,
            funding_operation_id AS fundingOperationId,
            dispatched_at AS dispatchedAt
     FROM supplier_payout_attempt
     WHERE organisation_id = ? AND payout_id = ?
     ORDER BY dispatched_at ASC`,
    )
    .bind(organisationId, payoutId)
    .all<SupplierPayoutAttemptRecord>();
  return result.results ?? [];
}
