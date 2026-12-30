import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

export class BillingRequestError extends ToolRequestError {}

export type BillingToolServices = {
  readonly readBillingAccount: () => Promise<BillingView>;
};

export const defineBillingTool =
  defineToolFamily<BillingToolServices>()("billing");
