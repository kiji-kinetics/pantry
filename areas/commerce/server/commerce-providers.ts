// The one list of the commerce providers (Refactor 17, step A2.5): the
// built-in engine.
import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import { builtInCommerceProvider } from "./built-in-commerce-provider";
import type { CommerceProvider } from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";

type CommerceProviders = { [K in CommerceSystemKind]: CommerceProvider<K> };

const COMMERCE_PROVIDERS: CommerceProviders = {
  builtin_commerce: builtInCommerceProvider,
};

/** The provider of a commerce system. */
export function commerceProvider<K extends CommerceSystemKind>(
  kind: K,
): CommerceProvider<K> {
  return COMMERCE_PROVIDERS[kind];
}
