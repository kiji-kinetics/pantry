import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

/** A billing read that was refused, in words that the agent can act on. */
export class BillingRequestError extends ToolRequestError {}

/** What a turn gives to the billing tools. */
export type BillingToolServices = {
  /** The billing state, as Settings › Billing shows it (Plan 95 step 6). */
  readonly readBillingAccount: () => Promise<BillingView>;
};

export const defineBillingTool =
  defineToolFamily<BillingToolServices>()("billing");
