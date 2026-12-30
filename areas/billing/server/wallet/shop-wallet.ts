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
  const opened = await openOrganisationAiWallet({
    env,
    scope,
    currency: "JPY",
    openedBy: "new_shop",
    now,
  });
  if (opened.ok) return opened;
  switch (opened.error.code) {
    case "ai_wallet_currency_fixed":
      return organisation.readAiWallet({ organisationId });
    case "organisation_owner_missing":
      return present;
    case "ai_wallet_unavailable":
      return opened;
  }
}

export function salesStart(
  env: StripeBillingBindings,
  now: number,
): number | null {
  const salesFrom = stripeBillingConfig(env)?.salesFrom ?? null;
  return salesFrom !== null && now >= salesFrom ? salesFrom : null;
}
