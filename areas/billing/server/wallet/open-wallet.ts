import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { isAiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isRecord } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { trialMicro } from "../prices/charge";
import { claimAiTrial } from "./ai-trial";
import type { AiWallet } from "./wallet-store";

export function parseWalletOpening(raw: unknown): AiCurrency | null {
  return isRecord(raw) &&
    Object.keys(raw).length === 1 &&
    isAiCurrency(raw.currency)
    ? raw.currency
    : null;
}

export async function openOrganisationAiWallet(
  input: Readonly<{
    env: Pick<Env, "DB" | "ORGANISATION">;
    scope: OrganisationExecutionScope;
    currency: AiCurrency;
    openedBy: UserId | "new_shop";
    now: number;
  }>,
): Promise<
  Result<
    AiWallet,
    Readonly<{
      code:
        | "organisation_owner_missing"
        | "ai_wallet_currency_fixed"
        | "ai_wallet_unavailable";
    }>
  >
> {
  const { env, scope, currency } = input;
  const { organisationId } = scope;
  const organisation = await requireActiveOrganisationActorAtScope({
    env,
    scope,
    now: input.now,
  });
  const present = await organisation.readAiWallet({ organisationId });
  if (!present.ok)
    return { ok: false, error: { code: "ai_wallet_unavailable" } };
  let wallet = present.value;
  if (wallet === null) {
    const owner = await readFirstOwner(scope);
    if (owner === null)
      return { ok: false, error: { code: "organisation_owner_missing" } };
    const trial = await claimAiTrial(env.DB, {
      userId: owner,
      organisationId,
      now: input.now,
    });
    const opened = await organisation.openAiWallet({
      organisationId,
      opening: {
        currency,
        trialMicro: trial ? trialMicro(currency) : null,
        openedBy: input.openedBy,
      },
    });
    if (!opened.ok)
      return { ok: false, error: { code: "ai_wallet_unavailable" } };
    wallet = opened.value;
  }
  return wallet?.currency === currency
    ? { ok: true, value: wallet }
    : { ok: false, error: { code: "ai_wallet_currency_fixed" } };
}

async function readFirstOwner(
  scope: OrganisationExecutionScope,
): Promise<UserId | null> {
  const row = await scope.database
    .prepare(
      `SELECT user_id FROM service_role_grant
       WHERE organisation_id = ? AND status = 'active' AND role = 'owner'
       ORDER BY created_at, user_id LIMIT 1`,
    )
    .bind(scope.organisationId)
    .first<{ user_id: unknown }>();
  const userId =
    typeof row?.user_id === "string" ? parseUserId(row.user_id) : null;
  return userId?.ok === true ? userId.value : null;
}
