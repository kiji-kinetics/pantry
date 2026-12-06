// One change of a merchant's settings by an owner or an admin. The API keys,
// the webhooks and the site list of a storefront share it.
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  resolveMerchantControlContext,
  type MerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  organisationMutation,
  type OrganisationMutation,
} from "@kiji-kinetics/control/worker/organisation-mutation";

export function merchantMutation<Input>(
  request: Request,
  env: Env,
  mutation: Omit<OrganisationMutation<MerchantControlContext, Input>, "open">,
): Promise<Response> {
  return organisationMutation(request, env, {
    ...mutation,
    open: resolveMerchantControlContext,
  });
}
