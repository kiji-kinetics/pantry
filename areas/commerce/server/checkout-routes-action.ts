// The governed action that changes which payment account takes each method
// of a storefront's checkout (Plan 98 Slice 3). The proposal freezes the
// active profile revision and the routes before and after, so that the
// approval signs that exact change. The approved action writes the routes
// into a new draft of that profile, publishes it and activates it, with the
// same engine commands and the same payment check as the Checkout page.
import { isRecord, sha256Hex } from "@purin-labs/std";
import type {
  CheckoutPaymentMethodRoute,
  CheckoutProfile,
} from "@purin-labs/commerce-contracts";
import type {
  CommerceAdminClient,
  CommerceCheckoutProfileActivationV1,
} from "@purin-labs/commerce-client";
import {
  PAYMENT_METHOD_LABELS,
  checkoutPaymentBindingLabel,
  checkoutPaymentRouteProblems,
  checkoutPaymentRouteProblemText,
  checkoutPaymentRoutes,
  isPaymentMethod,
  sortedPaymentRoutes,
  type CheckoutPaymentBinding,
} from "@purin-labs/commerce-control-api/portal/checkout-payment-routes";

import { ToolRequestError } from "@purin-labs/agent-tools/errors";
import type { Result } from "@purin-labs/kernel/result";
import type { ChangeCheckoutPaymentRoutesAction } from "@purin-labs/area-commerce-contract/server/action-requests";
import {
  checkoutPaymentRoutingRefusal,
  readCheckoutPaymentBindings,
} from "./checkout-payment-routing";

export const CHECKOUT_ROUTES_CHANGE_VERB =
  "commerce.checkout.change_payment_routes";

/** A refusal that the agent can act on, returned as the tool's words. */
class CheckoutRoutesRequestError extends ToolRequestError {}

/** What the agent asks: a storefront (or the only one) and its new routes. */
export type CheckoutRoutesChangeRequest = Readonly<{
  storefrontId: string | null;
  routes: readonly CheckoutPaymentMethodRoute[];
}>;

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

function invalid(field: string): Result<never, ParseError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

function identity(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:.-]{1,255}$/u.test(value);
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** Routes with each method once, each naming a binding; null otherwise. */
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
      !identity(item.paymentProviderBindingId) ||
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
  const keys = [
    "kind",
    "storefrontId",
    "checkoutProfileId",
    "checkoutProfileRevision",
    "profileName",
    "before",
    "after",
  ];
  for (const key of Object.keys(raw))
    if (!keys.includes(key) && raw[key] !== null && raw[key] !== undefined)
      return invalid(key);
  if (!identity(raw.storefrontId)) return invalid("storefrontId");
  if (!identity(raw.checkoutProfileId)) return invalid("checkoutProfileId");
  if (!positiveInteger(raw.checkoutProfileRevision))
    return invalid("checkoutProfileRevision");
  if (
    typeof raw.profileName !== "string" ||
    raw.profileName.length === 0 ||
    raw.profileName.length > 255
  )
    return invalid("profileName");
  const before = parseCheckoutRoutes(raw.before);
  if (before === null) return invalid("before");
  const after = parseCheckoutRoutes(raw.after);
  if (after === null || after.length === 0) return invalid("after");
  return {
    ok: true,
    value: {
      kind: "change_checkout_payment_routes",
      storefrontId: raw.storefrontId,
      checkoutProfileId: raw.checkoutProfileId,
      checkoutProfileRevision: raw.checkoutProfileRevision,
      profileName: raw.profileName,
      before,
      after,
    },
  };
}

export function checkoutRoutesActionPath(
  action: ChangeCheckoutPaymentRoutesAction,
): string {
  const params = new URLSearchParams({ definition: JSON.stringify(action) });
  return `/checkout-routes/${encodeURIComponent(action.storefrontId)}?${params.toString()}`;
}

/** Null when this is not a routing change. */
export function parseCheckoutRoutesActionPath(
  verb: string,
  url: URL,
): Result<ChangeCheckoutPaymentRoutesAction, ParseError> | null {
  if (verb !== CHECKOUT_ROUTES_CHANGE_VERB) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(url.searchParams.get("definition") ?? "");
  } catch {
    return invalid("path");
  }
  if (!isRecord(raw) || raw.kind !== "change_checkout_payment_routes")
    return invalid("path");
  const parsed = parseChangeCheckoutRoutesAction(raw);
  if (!parsed.ok) return parsed;
  return url.pathname ===
    `/checkout-routes/${encodeURIComponent(parsed.value.storefrontId)}`
    ? parsed
    : invalid("path");
}

/** One storefront's live checkout and the route of each of its methods. */
type StorefrontRouting = Readonly<{
  storefrontId: string;
  checkoutProfileId: string;
  checkoutProfileRevision: number;
  profileName: string;
  routes: readonly Readonly<{
    method: CheckoutPaymentMethodRoute["method"];
    methodLabel: string;
    paymentProviderBindingId: string;
    account: string;
    /** Why this route cannot take a payment now, or null. */
    problem: string | null;
  }>[];
}>;

/** What the payment routes read tool answers. It holds no key. */
export type CheckoutPaymentRoutingRead = Readonly<{
  storefronts: readonly StorefrontRouting[];
  accounts: readonly Readonly<{
    paymentProviderBindingId: string;
    account: string;
    takesPayments: boolean;
    methods: readonly string[];
  }>[];
}>;

/**
 * The payment methods of each storefront's active checkout, the account
 * that takes each method, and the shop's payment accounts.
 */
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
    const profile = await readActiveProfile(client, merchantId, activation);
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

async function readActiveProfile(
  client: CommerceAdminClient,
  merchantId: string,
  activation: CommerceCheckoutProfileActivationV1,
): Promise<CheckoutProfile> {
  const profile = await client.readCheckoutProfile(
    merchantId,
    activation.checkoutProfileId,
    activation.checkoutProfileRevision,
  );
  if (!profile.ok) throw new Error("active checkout profile unavailable");
  return profile.value;
}

/**
 * Freezes a routing change of one storefront's active checkout. It refuses,
 * in words the agent can act on, a storefront that it cannot name, routes
 * that could not go live, and routes that change nothing.
 */
export async function planCheckoutRoutesChange(
  client: CommerceAdminClient,
  merchantId: string,
  request: CheckoutRoutesChangeRequest,
): Promise<ChangeCheckoutPaymentRoutesAction> {
  const [activations, bindings] = await Promise.all([
    client.listCheckoutProfileActivations(merchantId),
    readCheckoutPaymentBindings(client, merchantId),
  ]);
  if (!activations.ok || !bindings.ok)
    throw new Error("checkout routes proposal: Commerce unavailable");
  const activation =
    request.storefrontId === null
      ? activations.value.length === 1
        ? activations.value[0]
        : undefined
      : activations.value.find(
          (candidate) => candidate.storefrontId === request.storefrontId,
        );
  if (activation === undefined)
    throw new CheckoutRoutesRequestError(
      activations.value.length === 0
        ? "No storefront has a live checkout. A person sets one up on the Checkout page first."
        : `Name the storefront: ${activations.value.map((candidate) => candidate.storefrontId).join(", ")}. Read them with commerce_payment_routes_read.`,
    );
  const profile = await readActiveProfile(client, merchantId, activation);
  const after = sortedPaymentRoutes(request.routes);
  const refusal = checkoutPaymentRoutingRefusal(
    {
      ...profile.configuration,
      paymentPolicy: { kind: "method_routes", routes: [...after] },
    },
    bindings.value,
  );
  if (refusal !== null)
    throw new CheckoutRoutesRequestError(
      `${refusal.detail} Read the accounts with commerce_payment_routes_read, and route each method to an account that takes it.`,
    );
  const before = sortedPaymentRoutes(
    checkoutPaymentRoutes(profile.configuration.paymentPolicy, bindings.value),
  );
  if (JSON.stringify(before) === JSON.stringify(after))
    throw new CheckoutRoutesRequestError(
      "The checkout already routes the methods that way. Nothing needs approval.",
    );
  return {
    kind: "change_checkout_payment_routes",
    storefrontId: activation.storefrontId,
    checkoutProfileId: profile.checkoutProfileId,
    checkoutProfileRevision: profile.revision,
    profileName: profile.name,
    before,
    after,
  };
}

/** The receipt fields of one routing change, in the shape of a Commerce receipt. */
type RoutingReceipt = Readonly<{
  receiptId: string;
  effectId: string;
  deliveryId: string;
  resource: Readonly<{ revision: number }>;
  merchantId: string;
  merchantRevision: number;
  committedAt: string;
}>;

type CheckoutRoutesOutcome =
  | Readonly<{ kind: "settled"; receipt: RoutingReceipt; profileId: string }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "indeterminate" }>;

/**
 * Runs the change that the approval signed, or, in `reconcile` mode, only
 * reads whether it ran. The new profile's id comes from the action, so a
 * second run finds the draft or the revision of the first and goes on from
 * there. A storefront whose live checkout changed since the proposal is
 * refused, and so are routes that could not go live now.
 */
export async function runCheckoutRoutesChange(
  client: CommerceAdminClient,
  input: Readonly<{
    merchantId: string;
    action: ChangeCheckoutPaymentRoutesAction;
    actionNonce: string;
    /** The person who approved the change; the engine names them. */
    actor: string;
    now: number;
    mode: "execute" | "reconcile";
  }>,
): Promise<CheckoutRoutesOutcome> {
  const { merchantId, action } = input;
  const profileId = `checkout_routes_${(await sha256Hex(input.actionNonce)).slice(0, 20)}`;
  const activations = await client.listCheckoutProfileActivations(merchantId);
  if (!activations.ok) return { kind: "indeterminate" };
  const live = activations.value.find(
    (candidate) => candidate.storefrontId === action.storefrontId,
  );
  if (live?.checkoutProfileId === profileId)
    return settled(client, merchantId, live, profileId);
  if (
    input.mode === "reconcile" ||
    live === undefined ||
    live.checkoutProfileId !== action.checkoutProfileId ||
    live.checkoutProfileRevision !== action.checkoutProfileRevision
  )
    return { kind: "absent" };
  const at = new Date(input.now).toISOString();
  let profile = await client.readCheckoutProfile(merchantId, profileId, 1);
  if (!profile.ok) {
    if (profile.error.kind !== "http" || profile.error.status !== 404)
      return { kind: "indeterminate" };
    const base = await client.readCheckoutProfile(
      merchantId,
      action.checkoutProfileId,
      action.checkoutProfileRevision,
    );
    if (!base.ok) return { kind: "indeterminate" };
    profile = await client.createCheckoutProfileDraft({
      schemaVersion: "commerce.create-checkout-profile-draft.v1",
      merchantId,
      checkoutProfileId: profileId,
      name: base.value.name,
      configuration: {
        ...base.value.configuration,
        paymentPolicy: { kind: "method_routes", routes: [...action.after] },
      },
      createdAt: at,
    });
    if (!profile.ok) return failed(profile.error);
  }
  if (profile.value.lifecycle.state === "draft") {
    const bindings = await readCheckoutPaymentBindings(client, merchantId);
    if (!bindings.ok) return { kind: "indeterminate" };
    if (
      checkoutPaymentRoutingRefusal(
        profile.value.configuration,
        bindings.value,
      ) !== null
    )
      return { kind: "absent" };
    profile = await client.publishCheckoutProfile({
      schemaVersion: "commerce.publish-checkout-profile.v1",
      merchantId,
      checkoutProfileId: profileId,
      expectedRevision: 1,
      publishedAt: at,
      publishedBy: input.actor,
    });
    if (!profile.ok) return failed(profile.error);
  }
  if (profile.value.lifecycle.state !== "published") return { kind: "absent" };
  const activated = await client.activateCheckoutProfile({
    schemaVersion: "commerce.activate-checkout-profile.v1",
    merchantId,
    storefrontId: action.storefrontId,
    checkoutProfileId: profileId,
    checkoutProfileRevision: 1,
    activatedAt: at,
    activatedBy: input.actor,
  });
  if (!activated.ok) return failed(activated.error);
  return settled(client, merchantId, activated.value.activation, profileId);
}

function failed(
  error: Readonly<{ kind: string }>,
): Readonly<{ kind: "absent" } | { kind: "indeterminate" }> {
  return error.kind === "http" || error.kind === "rejected"
    ? { kind: "absent" }
    : { kind: "indeterminate" };
}

async function settled(
  client: CommerceAdminClient,
  merchantId: string,
  activation: CommerceCheckoutProfileActivationV1,
  profileId: string,
): Promise<CheckoutRoutesOutcome> {
  // The receipt names the merchant revision that the activation is part of.
  const snapshot = await client.readSnapshot(merchantId);
  if (!snapshot.ok) return { kind: "indeterminate" };
  const id = `checkout_routes_${activation.storefrontId}_${profileId}`;
  return {
    kind: "settled",
    profileId,
    receipt: {
      receiptId: id,
      effectId: id,
      deliveryId: id,
      resource: { revision: activation.checkoutProfileRevision },
      merchantId,
      merchantRevision: snapshot.value.merchantRevision,
      committedAt: activation.activatedAt,
    },
  };
}
