import type {
  CheckoutProfile,
  CheckoutProfileConfiguration,
} from "@kiji-kinetics/commerce-contracts";
import {
  DEFAULT_CHECKOUT_DESIGN,
  parseCheckoutDesign,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";
import { parseCheckoutProfileConfiguration } from "@kiji-kinetics/commerce-contracts";
import type {
  CommerceAdminClient,
  CommerceCheckoutProfileActivationV1,
  CommerceClientError,
} from "@kiji-kinetics/commerce-client";
import {
  checkoutPaymentRoutes,
  editableConfiguration,
  sortedPaymentRoutes,
  type CheckoutPaymentBinding,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import type { Result } from "@kiji-kinetics/kernel/result";
import { sameJson } from "@kiji-kinetics/std";

import { readCheckoutPaymentBindings } from "./checkout-payment-routing";

/** The checkout profiles of a shop, as the Checkout page reads them. */
export type CheckoutProfileRecords = Readonly<{
  profiles: readonly CheckoutProfile[];
  activations: readonly CommerceCheckoutProfileActivationV1[];
  storefrontIds: readonly string[];
  paymentBindings: readonly CheckoutPaymentBinding[];
}>;

type ProfileClient = Pick<
  CommerceAdminClient,
  | "listCheckoutProfiles"
  | "listCheckoutProfileActivations"
  | "listStorefrontIds"
  | "listPaymentAccounts"
>;

export async function readCheckoutProfileRecords(
  client: ProfileClient,
  merchantId: string,
): Promise<Result<CheckoutProfileRecords, CommerceClientError>> {
  const [profiles, activations, storefrontIds, paymentBindings] =
    await Promise.all([
      client.listCheckoutProfiles(merchantId),
      client.listCheckoutProfileActivations(merchantId),
      client.listStorefrontIds(merchantId),
      readCheckoutPaymentBindings(client, merchantId),
    ]);
  if (!profiles.ok) return profiles;
  if (!activations.ok) return activations;
  if (!storefrontIds.ok) return storefrontIds;
  if (!paymentBindings.ok) return paymentBindings;
  return {
    ok: true,
    value: {
      profiles: profiles.value,
      activations: activations.value,
      storefrontIds: storefrontIds.value,
      paymentBindings: paymentBindings.value,
    },
  };
}

/** A whole configuration that a draft can hold: its payment policy is routes. */
function parseDraftConfiguration(
  raw: unknown,
): CheckoutProfileConfiguration | null {
  const configuration = parseCheckoutProfileConfiguration(raw);
  return configuration.ok &&
    configuration.value.paymentPolicy.kind === "method_routes"
    ? configuration.value
    : null;
}

export type CheckoutDraft = Readonly<{
  name: string;
  configuration: CheckoutProfileConfiguration;
}>;

/** One change of a draft that a person names in words. */
type CheckoutDraftChange =
  | Readonly<{ field: "name" | "shop_name" | "support_contact"; value: string }>
  | Readonly<{
      field: "required_contact";
      value: CheckoutProfileConfiguration["buyerPolicy"]["requiredContact"];
    }>
  | Readonly<{
      field: "cart_limits";
      minimumLines: number | null;
      maximumLines: number | null;
      maximumTotalQuantity: number | null;
    }>
  | Readonly<{
      field: "payment_routes";
      routes: readonly Readonly<{
        method: string;
        paymentProviderBindingId: string;
      }>[];
    }>
  | Readonly<{ field: "design"; design: Readonly<Record<string, unknown>> }>
  | Readonly<{ field: "configuration"; name: string; configuration: unknown }>;

type DraftChangeProblem = Readonly<{ index: number; field: string }>;

/** The draft after the changes, in their order. */
export function changeCheckoutDraft(
  draft: CheckoutDraft,
  changes: readonly CheckoutDraftChange[],
  bindings: readonly CheckoutPaymentBinding[],
): Result<CheckoutDraft, DraftChangeProblem> {
  let next: CheckoutDraft = {
    name: draft.name,
    configuration: editableConfiguration(draft.configuration, bindings),
  };
  for (const [index, change] of changes.entries()) {
    const changed = changeOne(next, change);
    if (typeof changed === "string")
      return { ok: false, error: { index, field: changed } };
    next = changed;
  }
  return { ok: true, value: next };
}

function changeOne(
  draft: CheckoutDraft,
  change: CheckoutDraftChange,
): CheckoutDraft | string {
  const { configuration } = draft;
  const withConfiguration = (
    part: Partial<CheckoutProfileConfiguration>,
  ): CheckoutDraft | string => {
    const parsed = parseDraftConfiguration({ ...configuration, ...part });
    return parsed === null
      ? change.field
      : { name: draft.name, configuration: parsed };
  };
  switch (change.field) {
    case "name":
      return { name: change.value, configuration };
    case "shop_name":
      return withConfiguration({
        presentationPolicy: {
          ...configuration.presentationPolicy,
          merchantDisplayName: change.value,
        },
      });
    case "support_contact":
      return withConfiguration({
        presentationPolicy: {
          ...configuration.presentationPolicy,
          supportContact: change.value,
        },
      });
    case "required_contact":
      return withConfiguration({
        buyerPolicy: {
          ...configuration.buyerPolicy,
          requiredContact: change.value,
        },
      });
    case "cart_limits": {
      const cartPolicy = {
        ...configuration.cartPolicy,
        ...(change.minimumLines === null
          ? {}
          : { minimumLines: change.minimumLines }),
        ...(change.maximumLines === null
          ? {}
          : { maximumLines: change.maximumLines }),
        ...(change.maximumTotalQuantity === null
          ? {}
          : { maximumTotalQuantity: change.maximumTotalQuantity }),
      };
      return cartPolicy.minimumLines > cartPolicy.maximumLines ||
        cartPolicy.maximumLines > cartPolicy.maximumTotalQuantity
        ? "cart_limits"
        : withConfiguration({ cartPolicy });
    }
    case "payment_routes": {
      const methods = change.routes.map((route) => route.method);
      return new Set(methods).size !== methods.length
        ? "payment_routes"
        : withConfiguration({
            paymentPolicy: {
              kind: "method_routes",
              routes: [...change.routes],
            } as CheckoutProfileConfiguration["paymentPolicy"],
          });
    }
    case "design": {
      const design = parseCheckoutDesign({
        ...checkoutDesignOf(configuration),
        ...change.design,
      });
      return design.ok
        ? withConfiguration({
            presentationPolicy: {
              ...configuration.presentationPolicy,
              design: design.value,
            },
          })
        : design.field;
    }
    case "configuration": {
      const parsed = parseDraftConfiguration(change.configuration);
      return parsed === null
        ? "configuration"
        : { name: change.name, configuration: parsed };
    }
  }
}

export function checkoutDesignOf(
  configuration: CheckoutProfileConfiguration,
): CheckoutDesign {
  return configuration.presentationPolicy.design ?? DEFAULT_CHECKOUT_DESIGN;
}

export function sameCheckoutDraft(
  left: CheckoutDraft,
  right: CheckoutDraft,
): boolean {
  return (
    left.name === right.name &&
    sameJson(left.configuration, right.configuration)
  );
}

/** The payment methods of a profile in the order of the page: `card, konbini`. */
export function checkoutMethodsText(
  configuration: CheckoutProfileConfiguration,
  bindings: readonly CheckoutPaymentBinding[],
): string {
  return sortedPaymentRoutes(
    checkoutPaymentRoutes(configuration.paymentPolicy, bindings),
  )
    .map((route) => route.method)
    .join(", ");
}

/** The profile that buyers of a storefront get now. */
export function liveCheckoutProfile(
  records: CheckoutProfileRecords,
  storefrontId: string,
): CheckoutProfile | null {
  const activation = records.activations.find(
    (candidate) => candidate.storefrontId === storefrontId,
  );
  return activation === undefined
    ? null
    : (records.profiles.find(
        (profile) =>
          profile.checkoutProfileId === activation.checkoutProfileId &&
          profile.revision === activation.checkoutProfileRevision,
      ) ?? null);
}
