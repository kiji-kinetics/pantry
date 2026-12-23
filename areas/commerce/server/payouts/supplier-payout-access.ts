import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { selectActiveGrants } from "@kiji-kinetics/authority/authorization/access-grants/compiler";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { listAccessGrants } from "@kiji-kinetics/authority/data/access-grants";
import {
  createCurrentSourceFlowLabel,
  evaluateFlowLabelSink,
  type FlowLabel,
} from "@kiji-kinetics/authority/policy/index";
import {
  memberControlAuthority,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/**
 * Who may read what a merchant pays its suppliers.
 *
 * Payout figures are Pantry's own records. Their label comes from the
 * `commerce.supplier_payout.read` grants that the reader's authority
 * selects: each grant's subject is a reader, and the organisation must have
 * enabled payout reads. Each surface checks the label against where its
 * answer goes, so a grant to a person or a role admits that person's own
 * read, and only a grant to a channel admits an answer in that channel.
 */
export async function supplierPayoutLabel(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    /** The active grants that the reader's request authority selects. */
    grants: readonly AccessGrant[];
  }>,
): Promise<FlowLabel | null> {
  const grantIds: string[] = [];
  for (const grant of input.grants)
    if (
      grant.target.kind === "platform_capability" &&
      grant.target.capabilityId ===
        CAPABILITY_KEYS.commerceSupplierPayoutRead &&
      grant.target.capabilityVersion === 1
    )
      grantIds.push(grant.grantId);
  if (grantIds.length === 0) return null;
  const label = await createCurrentSourceFlowLabel({
    kind: "supplier_payouts",
    db: input.db,
    organisationId: input.organisationId,
    grantIds,
  });
  return label.ok ? label.value : null;
}

/**
 * Whether this person may see supplier payout figures.
 *
 * The answer reaches only the person who asks, so a payout read grant to that
 * person or to their role admits it, and the organisation must have enabled
 * payout reads. The role says who may open the page; the grant says who may
 * see the figures on it. The payout pages and the agent's read ask here.
 */
export async function mayReadSupplierPayouts(
  reader: Pick<
    MemberReader,
    "organisationId" | "executionScope" | "membership"
  >,
): Promise<boolean> {
  const db = reader.executionScope.database;
  const organisationId = reader.organisationId;
  const [authority, grants] = await Promise.all([
    memberControlAuthority(reader),
    listAccessGrants({ db, organisationId, lifecycle: "active" }),
  ]);
  if (authority === null || !grants.ok) return false;
  const selected = selectActiveGrants({
    organisationId,
    authority,
    grants: grants.value,
  });
  if (!selected.ok) return false;
  const label = await supplierPayoutLabel({
    db,
    organisationId,
    grants: selected.value,
  });
  return (
    label !== null &&
    evaluateFlowLabelSink({
      flowLabel: label,
      organisationAuthz: null,
      sink: { kind: "conversation_delivery", destinationAuthority: authority },
    }).kind === "allow"
  );
}
