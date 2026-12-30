import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/index";
import type { SupplierPayoutStateKind } from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type SupplierPayoutRow = Readonly<{
  payoutId: string;
  payableId: string;
  supplierId: string;
  purchaseRequestId: string;
  rail: "gmo_aozora_private" | "wise_enterprise_payouts";
  integrationAccountId: string;
  destinationRevisionId: string;
  currency: string;
  recipientAmountMinor: number;
  feeCeilingMinor: number;
  idempotencyKey: string;
  stateKind: SupplierPayoutStateKind;
  approvalDigest: string | null;
  payoutJson: string;
  revision: number;
}>;

export type SupplierPayoutReads = Readonly<{
  supplierPayoutLabel(
    input: Readonly<{
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      grants: readonly AccessGrant[];
    }>,
  ): Promise<FlowLabel | null>;
  listSupplierPayoutsForSupplier(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    supplierId: string,
  ): Promise<readonly SupplierPayoutRow[]>;
  listUnresolvedSupplierPayouts(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<readonly SupplierPayoutRow[]>;
}>;

export const supplierPayoutReads = definePort<SupplierPayoutReads>(
  "supplier_payout_reads",
);
