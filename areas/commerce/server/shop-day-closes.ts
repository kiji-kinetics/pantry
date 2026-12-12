// The read of one closed shop day (Plan 110 phase 2) for Books. The engine
// keeps the close; the Worker wires this read to the Books port, so Books
// imports no Commerce file. It writes nothing.
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import type { CommerceShopDayCloseV1 } from "@kiji-kinetics/commerce-client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";

/** The close, or null when the shop has no merchant or the engine no such close. */
export async function readShopDayClose(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    closeId: string;
  }>,
): Promise<Result<CommerceShopDayCloseV1 | null, "commerce_unavailable">> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: input.db,
    organisationId: input.organisationId,
  });
  if (!binding.ok)
    return binding.error.code === "commerce_binding_not_found"
      ? { ok: true, value: null }
      : { ok: false, error: "commerce_unavailable" };
  const client = createCommerceClient(input.env, undefined, {
    kind: "organisation",
    organisationId: input.organisationId,
  });
  if (client === null) return { ok: false, error: "commerce_unavailable" };
  const read = await client.readShopDayClose(
    binding.value.merchantId,
    input.closeId,
  );
  if (read.ok) return { ok: true, value: read.value };
  return read.error.kind === "http" && read.error.status === 404
    ? { ok: true, value: null }
    : { ok: false, error: "commerce_unavailable" };
}
