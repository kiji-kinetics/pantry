import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { JevPaymentAccount } from "./paid-use";

export async function syncJevPayment(
  input: Readonly<{
    env: Env;
    organisationId: OrganisationId;
    account: JevPaymentAccount;
    now: number;
  }>,
): Promise<void> {
  const organisation = await requireActiveOrganisationActor(input);
  const synced = await organisation.syncJevPaymentAccount({
    organisationId: input.organisationId,
    account: input.account,
  });
  if (!synced.ok) throw new Error(synced.error.code);
}

export async function readJevUseOfMonth(
  input: Readonly<{ env: Env; organisationId: OrganisationId; now: number }>,
) {
  const organisation = await requireActiveOrganisationActor(input);
  const jev = await organisation.readJevFeatures({
    organisationId: input.organisationId,
  });
  if (!jev.ok) return jev;
  const { allowance, paidUse } = jev.value;
  return { ok: true as const, value: { allowance, paidUse } };
}
