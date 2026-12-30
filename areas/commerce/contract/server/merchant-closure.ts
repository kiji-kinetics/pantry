import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { createCommerceClient } from "./client";

export async function closeOrganisationCommerceMerchants(
  env: Env,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<number> {
  const bindings = await db
    .prepare(
      `SELECT merchant_id AS merchantId FROM commerce_merchant_binding
       WHERE organisation_id = ? ORDER BY merchant_id`,
    )
    .bind(organisationId)
    .all<{ readonly merchantId: string }>();
  if (bindings.results.length === 0) return 0;
  const commerceEngine = createCommerceClient(env, undefined, {
    kind: "operator",
  });
  if (commerceEngine === null)
    throw new Error("commerce_unavailable_for_purge");
  let closed = 0;
  for (const { merchantId } of bindings.results) {
    const result = await commerceEngine.closeMerchant(merchantId);
    if (result.ok) closed += 1;
    else if (result.error.kind !== "http" || result.error.status !== 404)
      throw new Error("commerce_merchant_not_closed");
  }
  return closed;
}
