import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import {
  resolveOrganisationCommerceMerchantBinding,
  type CommerceMerchantBinding,
} from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";

export type { CommerceMerchantBinding };

/** The merchant of the Organisation in Commerce, in the environment that it runs in. */
export async function readMerchantBinding(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<
  Result<
    CommerceMerchantBinding,
    "organisation_not_found" | "commerce_binding_missing"
  >
> {
  const environment = await readOrganisationEnvironment(db, organisationId);
  if (environment === null)
    return { ok: false, error: "organisation_not_found" };
  const binding = await resolveOrganisationCommerceMerchantBinding({
    db,
    organisationId,
    environment,
  });
  return binding.ok
    ? binding
    : { ok: false, error: "commerce_binding_missing" };
}
