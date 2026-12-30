import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { CheckoutProfile } from "@kiji-kinetics/commerce-contracts";
import {
  PAYMENT_METHODS,
  checkoutPaymentRouteProblems,
  checkoutPaymentRoutes,
  sortedPaymentRoutes,
  type CheckoutPaymentBinding,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type, type Static } from "typebox";
import {
  checkoutDesignOf,
  readCheckoutProfileRecords,
} from "../checkout-profile-records";

const PROFILES = 100;
const STOREFRONTS = 50;
const ACCOUNTS = 20;

const PROFILE_ID = Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,255}$" });
const REVISION = Type.Integer({ minimum: 1 });
const STATE = oneOf(["draft", "published", "retired"]);
const TEXT = writtenText("member", 255);

const profileView = Type.Object({
  checkoutProfileId: PROFILE_ID,
  name: TEXT,
  revision: REVISION,
  state: STATE,
  currency: CODE_WORD,
  shopName: TEXT,
  supportContact: TEXT,
  locale: CODE_WORD,
  buyer: oneOf(["guest", "guest_or_account"]),
  requiredContact: oneOf([
    "email_required",
    "email_required_phone_optional",
    "email_and_phone_required",
  ]),
  cartLimits: Type.Object({
    minimumLines: Type.Integer(),
    maximumLines: Type.Integer(),
    maximumTotalQuantity: Type.Integer(),
  }),
  fulfillment: oneOf(["pickup_only", "shipping_only", "buyer_choice"]),
  tax: oneOf(["merchant_inclusive", "provider_quoted"]),
  payment: Type.Object(
    boundedList(
      "routes",
      Type.Object({
        method: oneOf(PAYMENT_METHODS),
        paymentProviderBindingId: PROFILE_ID,
        /** Why this route cannot take a payment now, or null. */
        problem: orNull(
          oneOf(["binding_missing", "binding_inactive", "method_not_taken"]),
        ),
      }),
      PAYMENT_METHODS.length,
    ),
  ),
  design: Type.Object({
    accentColor: orNull(Type.String({ pattern: "^#[0-9a-f]{6}$" })),
    corners: oneOf(["square", "soft", "round"]),
    font: oneOf(["sans", "serif", "rounded"]),
    orderPictures: Type.Boolean(),
    postalCodeFill: Type.Boolean(),
    addressProblem: oneOf(["ignore", "warn", "block"]),
    trackButton: Type.Boolean(),
    discountCode: Type.Boolean(),
    gift: oneOf(["off", "message", "message_and_noshi"]),
  }),
});

/** The checkout profiles of the shop, as the Checkout page shows them. */
export const checkoutProfilesRead = defineRead({
  id: "checkout_profiles.read",
  title: { en: "Checkout profiles", ja: "チェックアウトプロファイル" },
  description:
    "Read the checkout profiles of the shop, as the Checkout page shows them. profiles lists each profile with its checkoutProfileId, name, revision and state: draft (it can change, and buyers do not get it), published (a storefront can use it) or retired. live is true for the profile that a storefront uses now. " +
    "storefronts lists each storefront with its live profile. accounts lists the payment accounts of the shop (Square, KOMOJU): each with its paymentProviderBindingId, whether it takes payments now, and the methods that it takes. " +
    "Give a checkoutProfileId to read one profile in full in profile: the shop name and the support contact that buyers read, the contact that a buyer gives, the cart limits, pickup or shipping, the payment route of each method in payment.routes (problem says why a route cannot take a payment now) and the design of the checkout page. With null, profile is null. more is true when the shop has more profiles than the list holds. " +
    "It names no key and no buyer. checkout_profile_create and checkout_profile_edit make and change a draft. A person publishes and activates a profile on the Checkout page.",
  words: {
    en: "checkout profile, checkout settings, checkout page design, checkout draft, which checkout is live, payment methods at the checkout, checkout accent colour, gift message option, discount code field, support contact at the checkout, cart limit",
    ja: "チェックアウトプロファイル、チェックアウトの設定、チェックアウト画面のデザイン、チェックアウトの下書き、有効なチェックアウト、チェックアウトの支払い方法、アクセントカラー、ギフトメッセージ、割引コード欄、サポートの連絡先、カートの上限",
  },
  role: "viewer",
  readers: "every_member",
  input: Type.Object(
    { checkoutProfileId: orNull(PROFILE_ID) },
    { additionalProperties: false },
  ),
  subject: ({ checkoutProfileId }) => ({
    type: "checkout_profile",
    id: checkoutProfileId,
  }),
  view: Type.Object({
    storefronts: Type.Array(
      Type.Object({
        storefrontId: PROFILE_ID,
        checkoutProfileId: orNull(PROFILE_ID),
        checkoutProfileRevision: orNull(REVISION),
      }),
      { maxItems: STOREFRONTS },
    ),
    accounts: Type.Array(
      Type.Object({
        paymentProviderBindingId: PROFILE_ID,
        provider: oneOf(["square", "komoju"]),
        takesPayments: Type.Boolean(),
        methods: Type.Array(oneOf(PAYMENT_METHODS), {
          maxItems: PAYMENT_METHODS.length,
        }),
        environment: oneOf(["development", "production"]),
      }),
      { maxItems: ACCOUNTS },
    ),
    ...boundedList(
      "profiles",
      Type.Object({
        checkoutProfileId: PROFILE_ID,
        name: TEXT,
        revision: REVISION,
        state: STATE,
        live: Type.Boolean(),
      }),
      PROFILES,
    ),
    profile: orNull(profileView),
  }),
  run: async (context: ReadContext<Env>, { checkoutProfileId }) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const read = await readCheckoutProfileRecords(
      merchant.value.client,
      merchant.value.merchantId,
    );
    if (!read.ok) return { kind: "unavailable" };
    const { profiles, activations, storefrontIds, paymentBindings } =
      read.value;
    const asked =
      checkoutProfileId === null
        ? null
        : profiles.find((each) => each.checkoutProfileId === checkoutProfileId);
    if (asked === undefined) return { kind: "missing" };
    const liveOf = (storefrontId: string) =>
      activations.find((each) => each.storefrontId === storefrontId);
    return {
      kind: "found",
      view: {
        storefronts: storefrontIds
          .slice(0, STOREFRONTS)
          .map((storefrontId) => ({
            storefrontId,
            checkoutProfileId: liveOf(storefrontId)?.checkoutProfileId ?? null,
            checkoutProfileRevision:
              liveOf(storefrontId)?.checkoutProfileRevision ?? null,
          })),
        accounts: paymentBindings.slice(0, ACCOUNTS).map((binding) => ({
          paymentProviderBindingId: binding.paymentProviderBindingId,
          provider: binding.provider,
          takesPayments: binding.active,
          methods: [...binding.methods],
          environment: binding.environment,
        })),
        profiles: profiles.slice(0, PROFILES).map((profile) => ({
          checkoutProfileId: profile.checkoutProfileId,
          name: profile.name,
          revision: profile.revision,
          state: profile.lifecycle.state,
          live: activations.some(
            (each) =>
              each.checkoutProfileId === profile.checkoutProfileId &&
              each.checkoutProfileRevision === profile.revision,
          ),
        })),
        more: profiles.length > PROFILES,
        profile: asked === null ? null : wholeProfile(asked, paymentBindings),
      },
    };
  },
});

function wholeProfile(
  profile: CheckoutProfile,
  bindings: readonly CheckoutPaymentBinding[],
): Static<typeof profileView> {
  const { configuration } = profile;
  const routes = sortedPaymentRoutes(
    checkoutPaymentRoutes(configuration.paymentPolicy, bindings),
  );
  const problems = checkoutPaymentRouteProblems(routes, bindings);
  return {
    checkoutProfileId: profile.checkoutProfileId,
    name: profile.name,
    revision: profile.revision,
    state: profile.lifecycle.state,
    currency: configuration.currencyPolicy.currency,
    shopName: configuration.presentationPolicy.merchantDisplayName,
    supportContact: configuration.presentationPolicy.supportContact,
    locale: configuration.presentationPolicy.locale,
    buyer: configuration.buyerPolicy.kind,
    requiredContact: configuration.buyerPolicy.requiredContact,
    cartLimits: {
      minimumLines: configuration.cartPolicy.minimumLines,
      maximumLines: configuration.cartPolicy.maximumLines,
      maximumTotalQuantity: configuration.cartPolicy.maximumTotalQuantity,
    },
    fulfillment: configuration.fulfillmentPolicy.kind,
    tax: configuration.taxPolicy.kind,
    payment: {
      routes: routes.map((route) => ({
        method: route.method,
        paymentProviderBindingId: route.paymentProviderBindingId,
        problem:
          problems.find((problem) => problem.method === route.method)?.reason ??
          null,
      })),
      more: false,
    },
    design: { ...checkoutDesignOf(configuration) },
  };
}
