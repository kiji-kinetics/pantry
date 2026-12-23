import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { defineCommerceTool } from "./services";

/**
 * The shop's discounts (Plan 190 phase 3). The agent reads them, makes one and
 * turns one off, as the person who asked may on the Discounts page.
 */
export const discountsRead = defineCommerceTool({
  name: "discounts_read",
  description:
    "Read the shop's discounts, as staff see them on the Discounts page: the title, the code (null: it applies by itself), the offer (a percent, an amount in yen, or free shipping inside Japan), the products (null: the whole order), the minimum subtotal, the start and the end, the use limit, one use for each customer, the state (active, scheduled, ended or off) and how many orders used it. It names no buyer.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "discounts read is unavailable",
  handler: ({ readDiscounts }) =>
    readDiscounts === undefined ? undefined : () => readDiscounts(),
});
