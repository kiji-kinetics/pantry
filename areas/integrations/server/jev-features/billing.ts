import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { JevPaymentAccount } from "./paid-use";

/**
 * What Jev gives to billing (`jev-billing-port.ts` of the billing area): the
 * Organisation Actor keeps the payment state for its admission of paid use,
 * and is the record of the Jev use.
 */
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

/** The free and paid Jev use of the month. */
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
