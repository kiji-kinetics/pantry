import { isRecord } from "@kiji-kinetics/std";
import type {
  CheckoutPaymentMethodRoute,
  CheckoutProfile,
} from "@kiji-kinetics/commerce-contracts";
import {
  DEFAULT_CHECKOUT_DESIGN,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";
import type {
  CommerceAdminClient,
  CommerceCheckoutProfileActivationV1,
} from "@kiji-kinetics/commerce-client";
import {
  PAYMENT_METHOD_LABELS,
  checkoutPaymentBindingLabel,
  checkoutPaymentRouteProblems,
  checkoutPaymentRouteProblemText,
  checkoutPaymentRoutes,
  isPaymentMethod,
  sortedPaymentRoutes,
  type CheckoutPaymentBinding,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";

import type { Result } from "@kiji-kinetics/kernel/result";
import type { ChangeCheckoutPaymentRoutesAction } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import {
  checkoutPaymentRoutingRefusal,
  readCheckoutPaymentBindings,
} from "./checkout-payment-routing";
import {
  definitionActionPath,
  parseDefinitionActionPath,
} from "./definition-path";
import {
  CheckoutChangeRequestError,
  isCheckoutIdentity,
  parseCheckoutChange,
  readActiveCheckoutProfile,
  readCheckoutToChange,
  runCheckoutProfileChange,
  type CheckoutChangeRun,
} from "./checkout-profile-change";
import type { EngineChangeOutcome } from "./engine-receipt";

export const CHECKOUT_ROUTES_CHANGE_VERB =
  "commerce.checkout.change_payment_routes";

export type CheckoutRoutesChangeRequest = Readonly<{
  storefrontId: string | null;
  routes: readonly CheckoutPaymentMethodRoute[];
}>;

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

export function parseCheckoutRoutes(
  raw: unknown,
): CheckoutPaymentMethodRoute[] | null {
  if (!Array.isArray(raw) || raw.length > 10) return null;
  const routes: CheckoutPaymentMethodRoute[] = [];
  for (const item of raw as unknown[]) {
    if (
      !isRecord(item) ||
      Object.keys(item).length !== 2 ||
      !isPaymentMethod(item.method) ||
      !isCheckoutIdentity(item.paymentProviderBindingId) ||
      routes.some((route) => route.method === item.method)
    )
      return null;
    routes.push({
      method: item.method,
      paymentProviderBindingId: item.paymentProviderBindingId,
    });
  }
  return routes;
}

export function parseChangeCheckoutRoutesAction(
  raw: Record<string, unknown>,
): Result<ChangeCheckoutPaymentRoutesAction, ParseError> {
  const change = parseCheckoutChange(raw, (routes, side) => {
    const parsed = parseCheckoutRoutes(routes);
    return side === "after" && parsed?.length === 0 ? null : parsed;
  });
  return change.ok
    ? {
        ok: true,
        value: { kind: "change_checkout_payment_routes", ...change.value },
      }
    : change;
}

function checkoutRoutesPathname(
  action: ChangeCheckoutPaymentRoutesAction,
): string {
  return `/checkout-routes/${encodeURIComponent(action.storefrontId)}`;
}

export function checkoutRoutesActionPath(
  action: ChangeCheckoutPaymentRoutesAction,
): string {
  return definitionActionPath(checkoutRoutesPathname(action), action);
}

export function parseCheckoutRoutesActionPath(
  verb: string,
  url: URL,
): Result<ChangeCheckoutPaymentRoutesAction, ParseError> | null {
  return verb === CHECKOUT_ROUTES_CHANGE_VERB
    ? parseDefinitionActionPath(
        url,
        "change_checkout_payment_routes",
        parseChangeCheckoutRoutesAction,
        checkoutRoutesPathname,
      )
    : null;
}

type StorefrontRouting = Readonly<{
  storefrontId: string;
  checkoutProfileId: string;
  checkoutProfileRevision: number;
  profileName: string;
  design: CheckoutDesign;
  routes: readonly Readonly<{
    method: CheckoutPaymentMethodRoute["method"];
    methodLabel: string;
    paymentProviderBindingId: string;
    account: string;
    problem: string | null;
  }>[];
}>;

export type CheckoutPaymentRoutingRead = Readonly<{
  storefronts: readonly StorefrontRouting[];
  accounts: readonly Readonly<{
    paymentProviderBindingId: string;
    account: string;
    takesPayments: boolean;
    methods: readonly string[];
  }>[];
}>;

export async function readCheckoutPaymentRouting(
  client: CommerceAdminClient,
  merchantId: string,
): Promise<CheckoutPaymentRoutingRead> {
  const [activations, bindings] = await Promise.all([
    client.listCheckoutProfileActivations(merchantId),
    readCheckoutPaymentBindings(client, merchantId),
  ]);
  if (!activations.ok || !bindings.ok)
    throw new Error("payment routes unavailable");
  const storefronts: StorefrontRouting[] = [];
  for (const activation of activations.value) {
    const profile = await readActiveCheckoutProfile(
      client,
      merchantId,
      activation,
    );
    storefronts.push(storefrontRouting(activation, profile, bindings.value));
  }
  return {
    storefronts,
    accounts: bindings.value.map((binding) => ({
      paymentProviderBindingId: binding.paymentProviderBindingId,
      account: checkoutPaymentBindingLabel(binding),
      takesPayments: binding.active,
      methods: binding.methods,
    })),
  };
}

function storefrontRouting(
  activation: CommerceCheckoutProfileActivationV1,
  profile: CheckoutProfile,
  bindings: readonly CheckoutPaymentBinding[],
): StorefrontRouting {
  const routes = sortedPaymentRoutes(
    checkoutPaymentRoutes(profile.configuration.paymentPolicy, bindings),
  );
  const problems = checkoutPaymentRouteProblems(routes, bindings);
  return {
    storefrontId: activation.storefrontId,
    checkoutProfileId: profile.checkoutProfileId,
    checkoutProfileRevision: profile.revision,
    profileName: profile.name,
    design:
      profile.configuration.presentationPolicy.design ??
      DEFAULT_CHECKOUT_DESIGN,
    routes: routes.map((route) => {
      const binding = bindings.find(
        (candidate) =>
          candidate.paymentProviderBindingId === route.paymentProviderBindingId,
      );
      const problem = problems.find(
        (candidate) => candidate.method === route.method,
      );
      return {
        method: route.method,
        methodLabel: PAYMENT_METHOD_LABELS[route.method],
        paymentProviderBindingId: route.paymentProviderBindingId,
        account:
          binding === undefined
            ? route.paymentProviderBindingId
            : checkoutPaymentBindingLabel(binding),
        problem:
          problem === undefined
            ? null
            : checkoutPaymentRouteProblemText(problem),
      };
    }),
  };
}

export async function planCheckoutRoutesChange(
  client: CommerceAdminClient,
  merchantId: string,
  request: CheckoutRoutesChangeRequest,
): Promise<ChangeCheckoutPaymentRoutesAction> {
  const [{ target, profile }, bindings] = await Promise.all([
    readCheckoutToChange(client, merchantId, request.storefrontId),
    readCheckoutPaymentBindings(client, merchantId),
  ]);
  if (!bindings.ok)
    throw new Error("checkout routes proposal: Commerce unavailable");
  const after = sortedPaymentRoutes(request.routes);
  const refusal = checkoutPaymentRoutingRefusal(
    {
      ...profile.configuration,
      paymentPolicy: { kind: "method_routes", routes: [...after] },
    },
    bindings.value,
  );
  if (refusal !== null)
    throw new CheckoutChangeRequestError(
      `${refusal.detail} Read the accounts with commerce_payment_routes_read, and route each method to an account that takes it.`,
    );
  const before = sortedPaymentRoutes(
    checkoutPaymentRoutes(profile.configuration.paymentPolicy, bindings.value),
  );
  if (JSON.stringify(before) === JSON.stringify(after))
    throw new CheckoutChangeRequestError(
      "The checkout already routes the methods that way. Nothing needs approval.",
    );
  return { kind: "change_checkout_payment_routes", ...target, before, after };
}

export function runCheckoutRoutesChange(
  client: CommerceAdminClient,
  action: ChangeCheckoutPaymentRoutesAction,
  run: CheckoutChangeRun,
): Promise<EngineChangeOutcome> {
  return runCheckoutProfileChange(client, {
    ...run,
    target: action,
    idPrefix: "checkout_routes",
    change: (configuration) => ({
      ...configuration,
      paymentPolicy: { kind: "method_routes", routes: [...action.after] },
    }),
    admit: async (configuration) => {
      const bindings = await readCheckoutPaymentBindings(
        client,
        run.merchantId,
      );
      return bindings.ok
        ? checkoutPaymentRoutingRefusal(configuration, bindings.value) === null
        : null;
    },
  });
}
