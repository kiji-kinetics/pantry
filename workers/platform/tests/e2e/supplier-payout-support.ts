import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import { fixtureDatabase } from "./organisation-database";

export const SUPPLIER_ID = "supplier_flour_mill";
export const PAYOUT_ID = "supplier_payout_flour";
export const AMOUNT_MINOR = 186000;

/** A flour payout whose outcome Pantry does not know, so it is outstanding. */
export async function seedOutstandingPayout(
  organisationId: OrganisationId,
  merchantId: string,
): Promise<void> {
  const now = Date.now();
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        `INSERT INTO supplier_payable (
         organisation_id, payable_id, merchant_id, supplier_id, purchase_request_id,
         currency, gross_amount_minor, in_flight_minor, settled_minor,
         lifecycle, revision, payable_json, updated_at
       ) VALUES (?, 'supplier_payable_flour', ?, ?, 'purchase_request_flour',
         'JPY', ?, ?, 0, 'approved', 1, '{}', ?)`,
      )
      .bind(
        organisationId,
        merchantId,
        SUPPLIER_ID,
        AMOUNT_MINOR,
        AMOUNT_MINOR,
        now,
      ),
    fixtureDatabase()
      .prepare(
        `INSERT INTO supplier_payout (
         organisation_id, payout_id, payable_id, supplier_id, purchase_request_id,
         rail, integration_account_id, destination_revision_id, currency,
         recipient_amount_minor, fee_ceiling_minor, idempotency_key,
         state_kind, approval_digest, payout_json, revision, created_at, updated_at
       ) VALUES (?, ?, 'supplier_payable_flour', ?, 'purchase_request_flour',
         'gmo_aozora_private', 'integration_gmo', 'destination_revision_flour',
         'JPY', ?, 500, 'payout-flour-1', 'indeterminate', ?, '{}', 2, ?, ?)`,
      )
      .bind(
        organisationId,
        PAYOUT_ID,
        SUPPLIER_ID,
        AMOUNT_MINOR,
        "ab".repeat(32),
        now,
        now,
      ),
  ]);
}
