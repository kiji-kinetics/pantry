import type { VariantBy } from "@kiji-kinetics/type-utils";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/**
 * Persistence for what a supplier is owed and where they are paid.
 *
 * Two invariants live in the schema rather than here, because they are the ones
 * that cost real money if a caller forgets them: committed money can never
 * exceed what is owed, and the person who wrote a supplier's bank details can
 * never be the one who activates them.
 */

export type SupplierPayableRow = Readonly<{
  payableId: string;
  merchantId: string;
  supplierId: string;
  purchaseRequestId: string;
  currency: string;
  grossAmountMinor: number;
  inFlightMinor: number;
  settledMinor: number;
  lifecycle: string;
  revision: number;
  payableJson: string;
}>;

/**
 * Write a payable at an exact revision.
 *
 * The revision is a compare-and-set: two concurrent payouts allocating against
 * the same payable cannot both win, which is what stops a supplier being
 * committed twice for one invoice.
 */
export async function writeSupplierPayable(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    payable: SupplierPayableRow;
    expectedRevision: number | null;
    now: number;
  }>,
): Promise<boolean> {
  const { payable } = input;
  if (input.expectedRevision === null) {
    const inserted = await input.db
      .prepare(
        `INSERT INTO supplier_payable (
         organisation_id, payable_id, merchant_id, supplier_id, purchase_request_id,
         currency, gross_amount_minor, in_flight_minor, settled_minor,
         lifecycle, revision, payable_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, payable_id) DO NOTHING`,
      )
      .bind(
        input.organisationId,
        payable.payableId,
        payable.merchantId,
        payable.supplierId,
        payable.purchaseRequestId,
        payable.currency,
        payable.grossAmountMinor,
        payable.inFlightMinor,
        payable.settledMinor,
        payable.lifecycle,
        payable.revision,
        payable.payableJson,
        input.now,
      )
      .run();
    return (inserted.meta?.changes ?? 0) > 0;
  }
  const updated = await input.db
    .prepare(
      `UPDATE supplier_payable
     SET in_flight_minor = ?, settled_minor = ?, lifecycle = ?, revision = ?,
         payable_json = ?, updated_at = ?
     WHERE organisation_id = ? AND payable_id = ? AND revision = ?`,
    )
    .bind(
      payable.inFlightMinor,
      payable.settledMinor,
      payable.lifecycle,
      payable.revision,
      payable.payableJson,
      input.now,
      input.organisationId,
      payable.payableId,
      input.expectedRevision,
    )
    .run();
  return (updated.meta?.changes ?? 0) > 0;
}

export async function readSupplierPayable(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  payableId: string,
): Promise<SupplierPayableRow | undefined> {
  const row = await db
    .prepare(
      `SELECT payable_id AS payableId, merchant_id AS merchantId,
            supplier_id AS supplierId, purchase_request_id AS purchaseRequestId,
            currency, gross_amount_minor AS grossAmountMinor,
            in_flight_minor AS inFlightMinor, settled_minor AS settledMinor,
            lifecycle, revision, payable_json AS payableJson
     FROM supplier_payable
     WHERE organisation_id = ? AND payable_id = ?`,
    )
    .bind(organisationId, payableId)
    .first<SupplierPayableRow>();
  return row ?? undefined;
}

type SupplierDestinationStatus =
  | Readonly<{
      state: "draft" | "verified";
      proposedBy: string;
      activatedBy: null;
    }>
  | Readonly<{ state: "active"; proposedBy: string; activatedBy: string }>
  | Readonly<{ state: "retired"; proposedBy: string; activatedBy: string }>;

type SupplierDestinationFacts = Readonly<{
  revisionId: string;
  destinationId: string;
  supplierId: string;
  rail: string;
  maskedSummary: string;
  configurationRef: string;
  revision: number;
  destinationJson: string;
}>;

export type SupplierDestinationRow = SupplierDestinationFacts &
  SupplierDestinationStatus;

export type SupplierDestinationIn<
  State extends SupplierDestinationRow["state"],
> = SupplierDestinationFacts &
  VariantBy<SupplierDestinationStatus, "state", State>;

type RawSupplierDestination = SupplierDestinationFacts &
  Readonly<{
    state: string;
    proposedBy: string | null;
    activatedBy: string | null;
  }>;

/**
 * Record a destination revision.
 *
 * Revisions are immutable once written, so this only ever inserts. Editing bank
 * details is a new revision by construction, which is what lets an approved
 * payout hold a revision id and be certain the account cannot change under it.
 */
export async function proposeSupplierDestinationRevision(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    destination: SupplierDestinationFacts & Readonly<{ proposedBy: string }>;
    now: number;
  }>,
): Promise<boolean> {
  const { destination } = input;
  const written = await input.db
    .prepare(
      `INSERT INTO supplier_destination_revision (
       organisation_id, revision_id, destination_id, supplier_id, rail,
       masked_summary, configuration_ref, state, proposed_by, activated_by,
       revision, destination_json, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, NULL, ?, ?, ?)
     ON CONFLICT (organisation_id, revision_id) DO UPDATE SET
       updated_at = excluded.updated_at
     WHERE supplier_destination_revision.state = 'draft'
       AND supplier_destination_revision.proposed_by = excluded.proposed_by
       AND supplier_destination_revision.destination_id = excluded.destination_id
       AND supplier_destination_revision.supplier_id = excluded.supplier_id
       AND supplier_destination_revision.rail = excluded.rail
       AND supplier_destination_revision.masked_summary = excluded.masked_summary
       AND supplier_destination_revision.configuration_ref = excluded.configuration_ref`,
    )
    .bind(
      input.organisationId,
      destination.revisionId,
      destination.destinationId,
      destination.supplierId,
      destination.rail,
      destination.maskedSummary,
      destination.configurationRef,
      destination.proposedBy,
      destination.revision,
      destination.destinationJson,
      input.now,
    )
    .run();
  return written.meta.changes === 1;
}

export async function activateSupplierDestinationRevision(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    destination: SupplierDestinationIn<"draft" | "verified">;
    activatedBy: string;
    now: number;
  }>,
): Promise<boolean> {
  const { db, organisationId, destination, activatedBy, now } = input;
  const [, activated] = await db.batch([
    db
      .prepare(
        `UPDATE supplier_destination_revision SET state = 'retired', updated_at = ?
         WHERE organisation_id = ? AND destination_id = ? AND state = 'active'
           AND EXISTS (SELECT 1 FROM supplier_destination_revision next
             WHERE next.organisation_id = supplier_destination_revision.organisation_id
               AND next.destination_id = supplier_destination_revision.destination_id
               AND next.supplier_id = supplier_destination_revision.supplier_id
               AND next.revision_id = ? AND next.state IN ('draft', 'verified')
               AND next.proposed_by <> ?)
           AND NOT EXISTS (SELECT 1 FROM supplier_payout payout
             WHERE payout.organisation_id = supplier_destination_revision.organisation_id
               AND payout.destination_revision_id = supplier_destination_revision.revision_id
               AND payout.state_kind = 'approval_pending')`,
      )
      .bind(
        now,
        organisationId,
        destination.destinationId,
        destination.revisionId,
        activatedBy,
      ),
    db
      .prepare(
        `UPDATE supplier_destination_revision
         SET state = 'active', activated_by = ?, updated_at = ?
         WHERE organisation_id = ? AND revision_id = ?
           AND state IN ('draft', 'verified') AND proposed_by <> ?
           AND NOT EXISTS (SELECT 1 FROM supplier_destination_revision other
             WHERE other.organisation_id = supplier_destination_revision.organisation_id
               AND other.destination_id = supplier_destination_revision.destination_id
               AND other.state = 'active')`,
      )
      .bind(
        activatedBy,
        now,
        organisationId,
        destination.revisionId,
        activatedBy,
      ),
  ]);
  return activated?.meta.changes === 1;
}

/** The account a supplier is currently paid to, if one is active. */
export async function readActiveSupplierDestination(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  destinationId: string,
): Promise<SupplierDestinationIn<"active"> | undefined> {
  const row = await db
    .prepare(
      `${DESTINATION_SELECT} WHERE organisation_id = ? AND destination_id = ? AND state = 'active'`,
    )
    .bind(organisationId, destinationId)
    .first<RawSupplierDestination>();
  const destination = row === null ? undefined : destinationOf(row);
  return destination?.state === "active" ? destination : undefined;
}

/**
 * One exact revision, active or not.
 *
 * A payout reads the revision it was approved against, never whatever is active
 * now — otherwise retiring an account would re-point an approved payout.
 */
export async function readSupplierDestinationRevision(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  revisionId: string,
): Promise<SupplierDestinationRow | undefined> {
  const row = await db
    .prepare(
      `${DESTINATION_SELECT} WHERE organisation_id = ? AND revision_id = ?`,
    )
    .bind(organisationId, revisionId)
    .first<RawSupplierDestination>();
  return row === null ? undefined : destinationOf(row);
}

function destinationOf(row: RawSupplierDestination): SupplierDestinationRow {
  const { state, proposedBy, activatedBy, ...facts } = row;
  if (proposedBy === null) throw new Error("supplier_destination_corrupt");
  switch (state) {
    case "draft":
    case "verified":
      if (activatedBy !== null) break;
      return { ...facts, state, proposedBy, activatedBy };
    case "active":
    case "retired":
      if (activatedBy === null) break;
      return { ...facts, state, proposedBy, activatedBy };
  }
  throw new Error("supplier_destination_corrupt");
}

const DESTINATION_SELECT = `
  SELECT revision_id AS revisionId, destination_id AS destinationId,
         supplier_id AS supplierId, rail, masked_summary AS maskedSummary,
         configuration_ref AS configurationRef, state,
         proposed_by AS proposedBy, activated_by AS activatedBy,
         revision, destination_json AS destinationJson
  FROM supplier_destination_revision`;
