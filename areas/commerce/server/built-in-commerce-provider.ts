// The `CommerceProvider` of the built-in commerce engine (Kiji Checkout and
// the commerce engine Worker). Its records have the source `commerce`.
import type { CommerceProvider } from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";

export const builtInCommerceProvider: CommerceProvider<"builtin_commerce"> = {
  kind: "builtin_commerce",
  wire: (system) => ({
    kind: "builtin_commerce",
    organisationId: system.organisationId,
    bindingId: system.bindingId,
    merchantId: system.merchantId,
    revision: system.revision,
  }),
};
