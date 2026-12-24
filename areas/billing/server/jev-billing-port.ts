import type { BillingPaymentState } from "@kiji-kinetics/control-api/portal/billing";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";

/**
 * What billing needs of Jev, which is a separate product with its own free
 * use, price and limit (ORG-02). The Jev features of the integrations area
 * give it, and the Worker registers it. Billing calls no other Jev code.
 */
type JevBilling = Readonly<{
  /**
   * Gives Jev the payment state for its admission of paid use. It writes only
   * on a change, and it throws when the state is not stored.
   */
  syncPayment(
    input: Readonly<{
      env: Env;
      organisationId: OrganisationId;
      account: Readonly<{
        paymentState: BillingPaymentState;
        stripeCustomerId: string;
      }>;
      now: number;
    }>,
  ): Promise<void>;
  /** The free and paid Jev use of the month, for the Billing page. */
  readUse(
    input: Readonly<{
      env: Env;
      organisationId: OrganisationId;
      now: number;
    }>,
  ): Promise<Result<JevUseOfMonth, Readonly<{ code: string }>>>;
}>;

type JevUseOfMonth = Readonly<{
  /** Null when the Organisation's own TypeSafe key pays. */
  allowance: Readonly<{
    usedMicrousd: number;
    limitMicrousd: number;
    resetsAt: number;
  }> | null;
  paidUse: Readonly<{
    enabled: boolean;
    spentMinor: number;
    spendingLimitMinor: number;
    limitReached: boolean;
  }>;
}>;

export const jevBilling = definePort<JevBilling>("jev_billing");
