import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { defineCommerceTool } from "./services";

/**
 * The location of the shop (Plan 170 phase 4). The agent reads it here, and
 * sets or removes it with the operation `shop_location.set` (FND-12).
 */
export const shopLocationRead = defineCommerceTool({
  name: "shop_location_read",
  description:
    "Read where the shop is, as buyers see it on the order page of a pickup order. location is null when the shop gives none. " +
    "address: the text that buyers read, with its line breaks. position: the latitude and longitude of the pin, or null when Google Maps finds the address.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "shop location read is unavailable",
  handler: ({ readShopLocation }) =>
    readShopLocation === undefined ? undefined : () => readShopLocation(),
});
