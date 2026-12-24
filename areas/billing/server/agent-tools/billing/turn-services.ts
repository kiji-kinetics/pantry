import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { readBillingAccountForEmbeddedHarness } from "./billing-handlers";
import type { BillingToolServices } from "./services";

/** What the Billing area gives to one turn: the read of the billing state. */
export function billingToolServices(
  turn: ToolTurnContext,
): BillingToolServices {
  return {
    readBillingAccount: withToolContext(turn)(
      readBillingAccountForEmbeddedHarness,
    ),
  };
}
