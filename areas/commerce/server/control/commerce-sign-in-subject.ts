import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  digestApprovalAction,
  isCommerceActionNonce,
} from "@kiji-kinetics/authority/approval-authentication";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { SignInSubject } from "@kiji-kinetics/control/worker/strong-sign-in";

export async function commerceSignInSubject(
  env: Env,
  organisationId: OrganisationId,
  nonce: string,
  now: number,
): Promise<SignInSubject | null> {
  if (!isCommerceActionNonce(nonce)) return null;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now,
  });
  const entry = await organisation.getAction({ organisationId, nonce, now });
  if (
    !entry.ok ||
    (entry.value.state !== "proposed" &&
      entry.value.state !== "approval_requested")
  )
    return null;
  const { action } = entry.value;
  return {
    id: action.nonce.value,
    digest: await digestApprovalAction(action),
    expiresAt: action.exp,
  };
}
