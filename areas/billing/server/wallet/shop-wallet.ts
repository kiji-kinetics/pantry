import {
  stripeBillingConfig,
  type StripeBillingBindings,
} from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { openOrganisationAiWallet } from "./open-wallet";
import type { AiWallet } from "./wallet-store";

export type ShopWalletEnv = Pick<Env, "DB" | "ORGANISATION"> &
  StripeBillingBindings;

/**
 * The wallet of a shop, or null while Kiji AI is free for it. A shop that is
 * made after the start of the sale gets its wallet with the trial at the first
 * use or the first look, so a shop that nobody uses writes nothing.
 */
export async function readShopWallet(
  env: ShopWalletEnv,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<Result<AiWallet | null, Readonly<{ code: string }>>> {
  const { organisationId } = scope;
  const organisation = await requireActiveOrganisationActorAtScope({
    env,
    scope,
    now,
  });
  const present = await organisation.readAiWallet({ organisationId });
  if (!present.ok || present.value !== null) return present;
  const salesFrom = salesStart(env, now);
  if (salesFrom === null) return present;
  const shop = await scope.database
    .prepare("SELECT created_at FROM organisation WHERE organisation_id = ?")
    .bind(organisationId)
    .first<{ created_at: unknown }>();
  if (typeof shop?.created_at !== "number" || shop.created_at < salesFrom)
    return present;
  // The shop chooses its currency with the first payment.
  const opened = await openOrganisationAiWallet({
    env,
    scope,
    currency: "JPY",
    openedBy: "new_shop",
    now,
  });
  if (opened.ok) return opened;
  switch (opened.error.code) {
    // Another request opened it at the same time.
    case "ai_wallet_currency_fixed":
      return organisation.readAiWallet({ organisationId });
    // Nobody can buy for a shop with no owner, so nothing stops it.
    case "organisation_owner_missing":
      return present;
    case "ai_wallet_unavailable":
      return opened;
  }
}

/** The first moment of the sale of plans and credits, or null while it is closed. */
export function salesStart(
  env: StripeBillingBindings,
  now: number,
): number | null {
  const salesFrom = stripeBillingConfig(env)?.salesFrom ?? null;
  return salesFrom !== null && now >= salesFrom ? salesFrom : null;
}
