import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";

import { reconcileSupplierPayoutWithLexicon } from "../commerce-wasm";
import {
  activateSupplierDestinationRevision,
  readActiveSupplierDestination,
  readSupplierPayable,
  type SupplierDestinationIn,
} from "../data/supplier-payable-store";
import {
  listPendingSupplierPayouts,
  type SupplierPayoutRow,
} from "../data/supplier-payout-store";

type DestinationChangeError =
  "supplier_destination_conflict" | "supplier_destination_payout_not_released";

export async function changeSupplierDestination(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    destination: SupplierDestinationIn<"draft" | "verified">;
    activatedBy: string;
    now: number;
  }>,
): Promise<
  Result<Readonly<{ cancelledPayoutIds: string[] }>, DestinationChangeError>
> {
  const { db, organisationId, destination } = input;
  const current = await readActiveSupplierDestination(
    db,
    organisationId,
    destination.destinationId,
  );
  if (current !== undefined && current.supplierId !== destination.supplierId)
    return { ok: false, error: "supplier_destination_conflict" };
  const cancelledPayoutIds: string[] = [];
  if (current !== undefined)
    for (const payout of await listPendingSupplierPayouts(
      db,
      organisationId,
      current.revisionId,
    )) {
      if (!(await cancelPendingPayout(db, organisationId, payout, input.now)))
        return { ok: false, error: "supplier_destination_payout_not_released" };
      cancelledPayoutIds.push(payout.payoutId);
    }
  return (await activateSupplierDestinationRevision(input))
    ? { ok: true, value: { cancelledPayoutIds } }
    : { ok: false, error: "supplier_destination_conflict" };
}

async function cancelPendingPayout(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  payout: SupplierPayoutRow,
  now: number,
): Promise<boolean> {
  const payable = await readSupplierPayable(
    db,
    organisationId,
    payout.payableId,
  );
  if (payable === undefined) return false;
  const reduced = reconcileSupplierPayoutWithLexicon({
    fromKind: payout.stateKind,
    observation: {
      kind: "cancelled",
      cancelledAt: new Date(now).toISOString(),
    },
    payable: JSON.parse(payable.payableJson),
    amount: {
      amountMinor: payout.recipientAmountMinor,
      currency: payout.currency,
    },
  });
  if (!reduced.ok) return false;
  const next = reduced.value;
  const [cancelled] = await db.batch([
    db
      .prepare(
        `UPDATE supplier_payout
         SET state_kind = ?, payout_json = ?, revision = ?, updated_at = ?
         WHERE organisation_id = ? AND payout_id = ? AND revision = ?
           AND state_kind = 'approval_pending'
           AND EXISTS (SELECT 1 FROM supplier_payable
             WHERE organisation_id = ? AND payable_id = ? AND revision = ?)`,
      )
      .bind(
        next.state.kind,
        JSON.stringify({ ...JSON.parse(payout.payoutJson), state: next.state }),
        payout.revision + 1,
        now,
        organisationId,
        payout.payoutId,
        payout.revision,
        organisationId,
        payable.payableId,
        payable.revision,
      ),
    db
      .prepare(
        `UPDATE supplier_payable
         SET in_flight_minor = ?, settled_minor = ?, lifecycle = ?,
             revision = ?, payable_json = ?, updated_at = ?
         WHERE organisation_id = ? AND payable_id = ? AND revision = ?
           AND changes() = 1`,
      )
      .bind(
        next.payable.allocation.inFlight.amountMinor,
        next.payable.allocation.settled.amountMinor,
        next.payable.lifecycle,
        next.payable.revision,
        JSON.stringify(next.payable),
        now,
        organisationId,
        payable.payableId,
        payable.revision,
      ),
  ]);
  return cancelled?.meta.changes === 1;
}
