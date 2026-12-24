import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * The archive of a shop first ends its plan at Stripe, so that Stripe charges
 * no shop that is closed. Billing gives this port.
 */
type PlanStop = Readonly<{
  /** True: Stripe charges no plan of the shop. False: do not archive now. */
  stopPlan(
    input: Readonly<{
      env: Env;
      scope: OrganisationExecutionScope;
      now: number;
    }>,
  ): Promise<boolean>;
}>;

export const planStop = definePort<PlanStop>("planStop");
