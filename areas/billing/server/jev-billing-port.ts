import type { BillingPaymentState } from "@kiji-kinetics/control-api/portal/billing";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";

type JevBilling = Readonly<{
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
  readUse(
    input: Readonly<{
      env: Env;
      organisationId: OrganisationId;
      now: number;
    }>,
  ): Promise<Result<JevUseOfMonth, Readonly<{ code: string }>>>;
}>;

type JevUseOfMonth = Readonly<{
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
