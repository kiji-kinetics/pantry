import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import { builtInCommerceProvider } from "./built-in-commerce-provider";
import type { CommerceProvider } from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";

type CommerceProviders = { [K in CommerceSystemKind]: CommerceProvider<K> };

const COMMERCE_PROVIDERS: CommerceProviders = {
  builtin_commerce: builtInCommerceProvider,
};

export function commerceProvider<K extends CommerceSystemKind>(
  kind: K,
): CommerceProvider<K> {
  return COMMERCE_PROVIDERS[kind];
}
