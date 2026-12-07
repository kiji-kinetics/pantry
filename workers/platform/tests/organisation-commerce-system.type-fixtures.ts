import type { CommerceSystem } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { ActionAuthority } from "@kiji-kinetics/authority/actors/action-ledger";
import { parseCommerceSystemRevision } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import {
  parseCommerceBindingId,
  parseCommerceEngineMerchantId,
} from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import {
  parseIntegrationAccountId,
  parseOrganisationId,
} from "@kiji-kinetics/kernel/ids";

const organisationId = requireParsed(
  parseOrganisationId("organisation_commerce_type_fixture"),
);
const revision = requireParsed(parseCommerceSystemRevision(1));
const bindingId = requireParsed(
  parseCommerceBindingId("commerce_binding_type_fixture"),
);
const merchantId = requireParsed(
  parseCommerceEngineMerchantId("merchant_type_fixture"),
);
const integrationAccountId = requireParsed(
  parseIntegrationAccountId("integration_commerce_type_fixture"),
);

// @ts-expect-error Commerce action authority requires the exact system identity.
const incompleteActionAuthority: ActionAuthority = {
  kind: "commerce_system",
  revision,
};

// @ts-expect-error Pantry Commerce requires its accepted merchant binding.
const incompletePantryCommerce: CommerceSystem = {
  kind: "builtin_commerce",
  organisationId,
  merchantId,
  revision,
};

const mixedCommerceAuthority: CommerceSystem = {
  kind: "builtin_commerce",
  organisationId,
  bindingId,
  merchantId,
  revision,
  // @ts-expect-error A commerce system carries no integration account.
  integrationAccountId,
};

void incompletePantryCommerce;
void mixedCommerceAuthority;
void incompleteActionAuthority;

function requireParsed<TValue>(
  parsed: { ok: true; value: TValue } | { ok: false },
): TValue {
  if (!parsed.ok) throw new Error("fixture boundary parse failed");
  return parsed.value;
}
