import { checkoutDesignChangeText } from "@kiji-kinetics/area-commerce-contract/server/checkout-design-text";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  CommerceAdminClient,
  CommerceClientError,
} from "@kiji-kinetics/commerce-client";
import type { CheckoutProfile } from "@kiji-kinetics/commerce-contracts";
import {
  PAYMENT_METHODS,
  editableConfiguration,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { isNormalizedText, sameJson, sha256Hex } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Type, type Static } from "typebox";
import { checkoutPaymentRoutingRefusal } from "../checkout-payment-routing";
import {
  changeCheckoutDraft,
  checkoutDesignOf,
  checkoutMethodsText,
  liveCheckoutProfile,
  readCheckoutProfileRecords,
  sameCheckoutDraft,
  type CheckoutDraft,
  type CheckoutProfileRecords,
} from "../checkout-profile-records";

/**
 * The checkout profiles of the Checkout page (COM-04), as operations
 * (FND-12). A profile is a draft until a person publishes it, and buyers get
 * it only after its activation for a storefront.
 */

const NAME_MAX = 255;
const CHANGES_MAX = 20;

const PROFILE_ID = Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,255}$" });
const REVISION = Type.Integer({ minimum: 1 });
const NAME = textLimit(Type.String({ minLength: 1, maxLength: NAME_MAX }));
const CONTACTS = [
  "email_required",
  "email_required_phone_optional",
  "email_and_phone_required",
] as const;

const designChange = Type.Object(
  {
    accentColor: Type.Optional(
      orNull(Type.String({ pattern: "^#[0-9a-f]{6}$" })),
    ),
    corners: Type.Optional(oneOf(["square", "soft", "round"])),
    font: Type.Optional(oneOf(["sans", "serif", "rounded"])),
    orderPictures: Type.Optional(Type.Boolean()),
    postalCodeFill: Type.Optional(Type.Boolean()),
    addressProblem: Type.Optional(oneOf(["ignore", "warn", "block"])),
    trackButton: Type.Optional(Type.Boolean()),
    discountCode: Type.Optional(Type.Boolean()),
    gift: Type.Optional(oneOf(["off", "message", "message_and_noshi"])),
  },
  { additionalProperties: false, minProperties: 1 },
);

type Refusal =
  | "checkout_profile_not_found"
  | "checkout_profile_conflict"
  | "checkout_profile_request_invalid"
  | "checkout_profile_not_draft"
  | "checkout_profile_not_published"
  | "checkout_profile_active"
  | "checkout_storefront_needed"
  | "checkout_payment_route_invalid"
  | "checkout_payment_account_inactive";

const REFUSALS = {
  checkout_profile_not_found: {
    status: 404,
    words: {
      en: "The shop has no such checkout profile.",
      ja: "そのチェックアウトプロファイルは見つかりません。",
    },
    agent: "Call checkout_profiles_read, and use an id from it.",
  },
  checkout_profile_conflict: {
    status: 409,
    words: {
      en: "The checkout profile changed. Look at it again.",
      ja: "チェックアウトプロファイルが変更されました。もう一度確認してください。",
    },
    agent: "Call checkout_profiles_read before you try again.",
  },
  checkout_profile_request_invalid: {
    status: 422,
    words: {
      en: "The checkout profile cannot take these values.",
      ja: "この内容はチェックアウトプロファイルに設定できません。",
    },
    agent:
      "The detail names the change and its field. Correct it and call the tool again.",
  },
  checkout_profile_not_draft: {
    status: 409,
    words: {
      en: "Only a draft changes. Make a new draft from this profile.",
      ja: "変更できるのは下書きだけです。このプロファイルから新しい下書きを作成してください。",
    },
    agent:
      "Call checkout_profile_create with this profile as its source, and change the new draft.",
  },
  checkout_profile_not_published: {
    status: 409,
    words: {
      en: "The checkout profile is not published.",
      ja: "このチェックアウトプロファイルは公開されていません。",
    },
    agent:
      "A person publishes a draft on the Checkout page first. A retired profile does not come back: make a new draft from it.",
  },
  checkout_profile_active: {
    status: 409,
    words: {
      en: "A storefront uses this checkout profile. Activate another profile first.",
      ja: "このチェックアウトプロファイルはストアで使用中です。先に別のプロファイルを有効にしてください。",
    },
    agent: "Tell the person. The detail names the storefront.",
  },
  checkout_storefront_needed: {
    status: 422,
    words: {
      en: "Name the storefront.",
      ja: "ストアを指定してください。",
    },
    agent:
      "The detail lists the storefronts. If the person did not say which one, ask.",
  },
  checkout_payment_route_invalid: {
    status: 409,
    words: {
      en: "A payment method of this profile goes to a payment account that does not take it.",
      ja: "このプロファイルの支払い方法に、対応していない決済アカウントが設定されています。",
    },
    agent:
      "Tell the person the reason of the detail. checkout_profiles_read lists the payment accounts and the methods that each one takes.",
  },
  checkout_payment_account_inactive: {
    status: 409,
    words: {
      en: "A payment account of this profile does not take payments now.",
      ja: "このプロファイルの決済アカウントは、現在支払いを受け付けていません。",
    },
    agent:
      "Tell the person the reason of the detail. A person connects the account on the Checkout page.",
  },
} as const;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceCheckoutProfileChange,
  role: "admin",
  readRole: "viewer",
} as const;

/**
 * A publication and an activation decide how the shop takes money, so only a
 * press of an owner or an admin on a page runs them. An agent changes the live
 * checkout through a proposal of the action ledger, which a person approves
 * with a strong sign-in (COM-05).
 */
const PEOPLE_ONLY = {
  authority: { capability: null, role: "admin", readRole: "viewer" },
  humanOnly: "approval",
} as const;

const TO_LIVE =
  "A person publishes and activates the draft on the Checkout page: you have no tool for that. To change the live checkout for the person, propose the change with commerce_propose_checkout_design or commerce_propose_payment_routes, which an owner or admin approves.";

const SCOPE = "shop:checkout";
const READ_BACK = "checkout_profiles_read";

const LABELS = {
  profile: { en: "Checkout profile", ja: "チェックアウトプロファイル" },
  name: { en: "Name", ja: "名前" },
  source: { en: "Copy of", ja: "コピー元" },
  shopName: { en: "Shop name at the checkout", ja: "チェックアウトの店名" },
  support: { en: "Support contact", ja: "サポートの連絡先" },
  contact: { en: "Contact that a buyer gives", ja: "購入者が入力する連絡先" },
  cart: { en: "Cart limits", ja: "カートの上限" },
  methods: { en: "Payment methods", ja: "支払い方法" },
  design: { en: "Design", ja: "デザイン" },
  state: { en: "State", ja: "状態" },
  storefront: { en: "Storefront", ja: "ストア" },
} as const satisfies Readonly<Record<string, Words>>;

const STATES: Readonly<Record<CheckoutProfile["lifecycle"]["state"], Words>> = {
  draft: { en: "draft", ja: "下書き" },
  published: { en: "published", ja: "公開済み" },
  retired: { en: "retired", ja: "終了" },
};

const CONTACT_WORDS: Readonly<Record<(typeof CONTACTS)[number], Words>> = {
  email_required: { en: "email", ja: "メール" },
  email_required_phone_optional: {
    en: "email, and a phone number if the buyer wants",
    ja: "メール（電話番号は任意）",
  },
  email_and_phone_required: {
    en: "email and phone number",
    ja: "メールと電話番号",
  },
};

type StepContext = OperationCardContext<Env>;
type Shop = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
  records: CheckoutProfileRecords;
}>;

/** The profiles of the shop now. Null: Commerce gave no records. */
async function openShop(context: StepContext): Promise<Shop | null> {
  const merchant = await operationMerchant(context);
  if (merchant === null) return null;
  const records = await readCheckoutProfileRecords(
    merchant.client,
    merchant.merchantId,
  );
  return records.ok
    ? {
        client: merchant.client,
        merchantId: merchant.merchantId,
        records: records.value,
      }
    : null;
}

/** The shop for a card. An error: a card with no read shows nothing. */
async function cardShop(context: StepContext): Promise<Shop> {
  const shop = await openShop(context);
  if (shop === null) throw new Error("Commerce gave no checkout profiles");
  return shop;
}

function profileOf(
  { records }: Shop,
  input: Readonly<{
    checkoutProfileId: string;
    expectedRevision: number | null;
  }>,
):
  | Readonly<{ kind: "profile"; profile: CheckoutProfile }>
  | OperationRefused<Refusal> {
  const profile = records.profiles.find(
    (each) => each.checkoutProfileId === input.checkoutProfileId,
  );
  if (profile === undefined) return refused("checkout_profile_not_found");
  return input.expectedRevision !== null &&
    input.expectedRevision !== profile.revision
    ? refused("checkout_profile_conflict", { revision: profile.revision })
    : { kind: "profile", profile };
}

function routingRefusal(
  { records }: Shop,
  profile: Pick<CheckoutProfile, "configuration">,
): OperationRefused<Refusal> | null {
  const refusal = checkoutPaymentRoutingRefusal(
    profile.configuration,
    records.paymentBindings,
  );
  return refusal === null
    ? null
    : refused(refusal.error, { reason: refusal.detail });
}

/**
 * What a refused engine command means. A command that got no clear answer
 * throws: the gate records "not known", and the next run reads the profile.
 */
function engineRefusal(
  error: CommerceClientError,
  what: string,
): OperationRefused<Refusal> {
  if (error.kind === "rejected") return refused("checkout_profile_conflict");
  if (error.kind === "http")
    switch (error.status) {
      case 404:
        return refused("checkout_profile_not_found");
      case 400:
        return refused("checkout_profile_request_invalid");
      case 409:
        return refused("checkout_profile_conflict");
    }
  throw new Error(`Commerce did not confirm ${what}`);
}

function profileFact(profile: Pick<CheckoutProfile, "name">): OperationFact {
  return {
    label: LABELS.profile,
    before: profile.name,
    after: profile.name,
    written: true,
  };
}

function stateFact(
  profile: CheckoutProfile,
  after: CheckoutProfile["lifecycle"]["state"],
): OperationFact {
  return {
    label: LABELS.state,
    before: STATES[profile.lifecycle.state],
    after: STATES[after],
  };
}

function actorId(context: OperationContext<Env>): string {
  return String(context.actor.member.userId);
}

const createInput = Type.Object(
  {
    checkoutProfileId: orNull(PROFILE_ID),
    name: NAME,
    sourceCheckoutProfileId: orNull(PROFILE_ID),
    design: orNull(designChange),
  },
  { additionalProperties: false },
);

const createOutcome = Type.Object(
  {
    checkoutProfileId: PROFILE_ID,
    revision: REVISION,
    /** False: the shop had this draft already. */
    created: Type.Boolean(),
  },
  { additionalProperties: false },
);

type CreatePlan =
  | Readonly<{
      kind: "plan";
      checkoutProfileId: string;
      existing: CheckoutProfile | null;
      source: CheckoutProfile;
      draft: CheckoutDraft;
    }>
  | OperationRefused<Refusal>;

/** The draft that a creation makes, from the profile that it copies. */
function createPlan(
  shop: Shop,
  input: Static<typeof createInput>,
  checkoutProfileId: string,
): CreatePlan {
  const { records } = shop;
  const source =
    input.sourceCheckoutProfileId === null
      ? records.activations.length === 1
        ? liveCheckoutProfile(
            records,
            records.activations[0]?.storefrontId ?? "",
          )
        : null
      : (records.profiles.find(
          (each) => each.checkoutProfileId === input.sourceCheckoutProfileId,
        ) ?? null);
  if (source === null)
    return input.sourceCheckoutProfileId === null
      ? refused("checkout_profile_request_invalid", {
          field: "sourceCheckoutProfileId",
        })
      : refused("checkout_profile_not_found");
  if (source.lifecycle.state !== "published")
    return refused("checkout_profile_not_published");
  const copied: CheckoutDraft = {
    name: input.name,
    configuration: editableConfiguration(
      source.configuration,
      records.paymentBindings,
    ),
  };
  const draft =
    input.design === null
      ? ({ ok: true, value: copied } as const)
      : changeCheckoutDraft(
          copied,
          [{ field: "design", design: input.design }],
          records.paymentBindings,
        );
  if (!draft.ok)
    return refused("checkout_profile_request_invalid", {
      field: draft.error.field,
    });
  return {
    kind: "plan",
    checkoutProfileId,
    existing:
      records.profiles.find(
        (each) => each.checkoutProfileId === checkoutProfileId,
      ) ?? null,
    source,
    draft: draft.value,
  };
}

export const checkoutProfileCreate = defineOperation({
  id: "checkout_profile.create",
  title: {
    en: "Make a draft of a checkout profile",
    ja: "チェックアウトプロファイルの下書きを作成",
  },
  description:
    "Make a new draft of a checkout profile as a copy of a published one, as an owner or admin does on the Checkout page. Buyers do not get a draft. " +
    "name is the name of the new profile. sourceCheckoutProfileId is a published profile of checkout_profiles_read; null takes the live profile when the shop has one storefront. " +
    "design is null, or the design fields that differ from the copy (the fields of checkout_profile_edit). checkoutProfileId is null: Pantry makes the id. " +
    "Change the draft with checkout_profile_edit. " +
    TO_LIVE,
  input: createInput,
  outcome: createOutcome,
  check: ({ name }) =>
    isNormalizedText(name, NAME_MAX)
      ? null
      : "checkout_profile_request_invalid",
  refusals: REFUSALS,
  subject: (input, outcome) => ({
    type: "checkout_profile",
    id: outcome?.checkoutProfileId ?? input.checkoutProfileId,
  }),
  authority: AUTHORITY,
  // The name of a profile is text that each member reads on the Checkout page.
  content: { scope: SCOPE, reaches: "organisation", readers: "every_member" },
  // No step takes a draft away again.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: READ_BACK,
  next: `The new profile is a draft, and buyers do not get it. checkout_profile_edit changes it. ${TO_LIVE}`,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const plan = createPlan(
      await cardShop(context),
      input,
      input.checkoutProfileId ?? "",
    );
    if (plan.kind !== "plan") return plan;
    const facts: OperationFact[] = [
      { label: LABELS.name, before: null, after: input.name, written: true },
      {
        label: LABELS.source,
        before: plan.source.name,
        after: plan.source.name,
        written: true,
      },
    ];
    const design = checkoutDesignChangeText(
      checkoutDesignOf(plan.source.configuration),
      checkoutDesignOf(plan.draft.configuration),
    );
    if (design !== "")
      facts.push({ label: LABELS.design, before: null, after: design });
    return { kind: "card", facts };
  },
  say: {
    en: ({ created }) =>
      created ? "The draft is made." : "The shop had this draft already.",
    ja: ({ created }) =>
      created ? "下書きを作成しました。" : "この下書きはすでにあります。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof createOutcome>, Refusal>> => {
    const shop = await openShop(context);
    if (shop === null) return { kind: "unavailable" };
    const plan = createPlan(
      shop,
      input,
      input.checkoutProfileId ??
        `checkout_${(await sha256Hex(context.key)).slice(0, 20)}`,
    );
    if (plan.kind !== "plan") return plan;
    const { checkoutProfileId, existing, draft } = plan;
    if (existing !== null)
      // The same call again finds its own profile: it had these values at its
      // first revision, also when a person published it since. Another
      // profile with this id is a conflict.
      return existing.revision === 1 && sameCheckoutDraft(existing, draft)
        ? {
            kind: "done",
            outcome: { checkoutProfileId, revision: 1, created: false },
          }
        : refused("checkout_profile_conflict", {
            revision: existing.revision,
          });
    const created = await shop.client.createCheckoutProfileDraft({
      schemaVersion: "commerce.create-checkout-profile-draft.v1",
      merchantId: shop.merchantId,
      checkoutProfileId,
      name: draft.name,
      configuration: draft.configuration,
      createdAt: new Date(context.now).toISOString(),
    });
    return created.ok
      ? {
          kind: "done",
          outcome: {
            checkoutProfileId,
            revision: created.value.revision,
            created: true,
          },
        }
      : engineRefusal(created.error, "a new checkout profile");
  },
});

const draftChange = Type.Union([
  Type.Object(
    {
      field: oneOf(["name", "shop_name", "support_contact"]),
      value: NAME,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { field: Type.Literal("required_contact"), value: oneOf(CONTACTS) },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      field: Type.Literal("cart_limits"),
      minimumLines: orNull(Type.Integer({ minimum: 1, maximum: 1000 })),
      maximumLines: orNull(Type.Integer({ minimum: 1, maximum: 1000 })),
      maximumTotalQuantity: orNull(
        Type.Integer({ minimum: 1, maximum: 100_000 }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      field: Type.Literal("payment_routes"),
      routes: Type.Array(
        Type.Object(
          {
            method: oneOf(PAYMENT_METHODS),
            paymentProviderBindingId: PROFILE_ID,
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: PAYMENT_METHODS.length },
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { field: Type.Literal("design"), design: designChange },
    { additionalProperties: false },
  ),
  // The whole draft of the Checkout page.
  Type.Object(
    {
      field: Type.Literal("configuration"),
      name: NAME,
      configuration: Type.Unknown(),
    },
    { additionalProperties: false },
  ),
]);

const editInput = Type.Object(
  {
    checkoutProfileId: PROFILE_ID,
    expectedRevision: orNull(REVISION),
    changes: Type.Array(draftChange, { minItems: 1, maxItems: CHANGES_MAX }),
  },
  { additionalProperties: false },
);

const editOutcome = Type.Object(
  {
    checkoutProfileId: PROFILE_ID,
    revision: REVISION,
    /** The revision that the edit replaced: the undo gives it back. */
    replacedRevision: REVISION,
    /** False: the draft had these values already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type EditInput = Static<typeof editInput>;

type EditPlan =
  | Readonly<{
      kind: "plan";
      profile: CheckoutProfile;
      draft: CheckoutDraft;
      changed: boolean;
    }>
  | OperationRefused<Refusal>;

/** The draft after the changes of one call, with the checks of the page. */
function editPlan(
  shop: Shop,
  input: EditInput,
  through: "page" | "voice" | "agent" | null,
): EditPlan {
  const read = profileOf(shop, input);
  if (read.kind !== "profile") return read;
  const { profile } = read;
  if (profile.lifecycle.state !== "draft")
    return refused("checkout_profile_not_draft");
  const invalid = (index: number, field: string) =>
    refused("checkout_profile_request_invalid", { index, field });
  // The whole configuration is the form of the page. An agent names fields.
  const whole = input.changes.findIndex(
    (change) => change.field === "configuration",
  );
  if (whole !== -1 && through !== "page")
    return invalid(whole, "configuration");
  const changed = changeCheckoutDraft(
    profile,
    input.changes,
    shop.records.paymentBindings,
  );
  if (!changed.ok) return invalid(changed.error.index, changed.error.field);
  return draftPlan(shop, profile, changed.value);
}

/** Whether the draft changes, and whether its new payment routes can take a payment. */
function draftPlan(
  shop: Shop,
  profile: CheckoutProfile,
  draft: CheckoutDraft,
): EditPlan {
  const current = editableConfiguration(
    profile.configuration,
    shop.records.paymentBindings,
  );
  if (sameCheckoutDraft(draft, { name: profile.name, configuration: current }))
    return { kind: "plan", profile, draft, changed: false };
  // New payment routes must go to accounts that take them. A draft with the
  // routes of before keeps them: the publication checks them.
  const routing = sameJson(
    draft.configuration.paymentPolicy,
    current.paymentPolicy,
  )
    ? null
    : routingRefusal(shop, draft);
  return routing ?? { kind: "plan", profile, draft, changed: true };
}

/** Saves the draft of a plan as a new revision, or says that nothing changed. */
async function saveDraft(
  context: OperationContext<Env>,
  shop: Shop,
  { profile, draft, changed }: Variant<EditPlan, "plan">,
): Promise<OperationRun<Static<typeof editOutcome>, Refusal>> {
  const done = (revision: number) =>
    ({
      kind: "done",
      outcome: {
        checkoutProfileId: profile.checkoutProfileId,
        revision,
        replacedRevision: profile.revision,
        changed,
      },
    }) as const;
  if (!changed) return done(profile.revision);
  const saved = await shop.client.replaceCheckoutProfileDraft({
    schemaVersion: "commerce.replace-checkout-profile-draft.v1",
    merchantId: shop.merchantId,
    checkoutProfileId: profile.checkoutProfileId,
    expectedRevision: profile.revision,
    name: draft.name,
    configuration: draft.configuration,
    updatedAt: new Date(context.now).toISOString(),
  });
  return saved.ok
    ? done(saved.value.revision)
    : engineRefusal(saved.error, "a change of a checkout draft");
}

function cartText({ cartPolicy }: CheckoutProfile["configuration"]): Words {
  const { minimumLines, maximumLines, maximumTotalQuantity } = cartPolicy;
  return {
    en: `${String(minimumLines)} to ${String(maximumLines)} lines, ${String(maximumTotalQuantity)} pieces at most`,
    ja: `${String(minimumLines)}〜${String(maximumLines)}行、最大${String(maximumTotalQuantity)}点`,
  };
}

/** One line for each value of the draft that differs, before and after. */
function editFacts(
  shop: Shop,
  profile: CheckoutProfile,
  draft: CheckoutDraft,
): readonly OperationFact[] {
  const before = profile.configuration;
  const after = draft.configuration;
  const { paymentBindings } = shop.records;
  const facts: OperationFact[] = [profileFact(profile)];
  const written = (label: Words, was: string, is: string): void => {
    if (was !== is)
      facts.push({ label, before: was, after: is, written: true });
  };
  written(LABELS.name, profile.name, draft.name);
  written(
    LABELS.shopName,
    before.presentationPolicy.merchantDisplayName,
    after.presentationPolicy.merchantDisplayName,
  );
  written(
    LABELS.support,
    before.presentationPolicy.supportContact,
    after.presentationPolicy.supportContact,
  );
  if (before.buyerPolicy.requiredContact !== after.buyerPolicy.requiredContact)
    facts.push({
      label: LABELS.contact,
      before: CONTACT_WORDS[before.buyerPolicy.requiredContact],
      after: CONTACT_WORDS[after.buyerPolicy.requiredContact],
    });
  const [cartWas, cartIs] = [cartText(before), cartText(after)];
  if (cartWas.en !== cartIs.en)
    facts.push({ label: LABELS.cart, before: cartWas, after: cartIs });
  const [methodsWas, methodsIs] = [
    checkoutMethodsText(before, paymentBindings),
    checkoutMethodsText(after, paymentBindings),
  ];
  if (methodsWas !== methodsIs)
    facts.push({ label: LABELS.methods, before: methodsWas, after: methodsIs });
  const design = checkoutDesignChangeText(
    checkoutDesignOf(before),
    checkoutDesignOf(after),
  );
  if (design !== "")
    facts.push({ label: LABELS.design, before: null, after: design });
  return facts;
}

export const checkoutProfileEdit = defineOperation({
  id: "checkout_profile.edit",
  title: {
    en: "Change a draft of a checkout profile",
    ja: "チェックアウトプロファイルの下書きを変更",
  },
  description:
    "Change a draft of a checkout profile, as an owner or admin does on the Checkout page. One call holds each change of one request of the person; either each change is made, or none. Buyers do not get a draft. " +
    "Take checkoutProfileId from checkout_profiles_read; only a draft changes, so for a published profile make a draft with checkout_profile_create first. expectedRevision is null. " +
    "A change names its field: name (the name of the profile), shop_name (the shop name that buyers read at the checkout) and support_contact, each with value; " +
    "required_contact with value email_required, email_required_phone_optional or email_and_phone_required; " +
    "cart_limits with minimumLines, maximumLines and maximumTotalQuantity (null keeps a limit); " +
    "payment_routes with routes, the whole new list: each method once, with the paymentProviderBindingId of an account of checkout_profiles_read that takes payments now and takes that method; a method that is not in the list is off; " +
    "design with design, which holds only the fields that change: accentColor (#rrggbb in small letters and dark enough for white text, or null for the shop's own colour), corners (square, soft, round), font (sans, serif, rounded; serif is Mincho), orderPictures, postalCodeFill, addressProblem (ignore, warn, block), trackButton, discountCode (a field for a discount code) and gift (off, message, message_and_noshi). " +
    "The field configuration is the form of the page: do not use it. checkout_profile_edit_undo takes one call back. " +
    TO_LIVE,
  input: editInput,
  outcome: editOutcome,
  check: ({ changes }) =>
    changes.every(
      (change) =>
        (change.field !== "name" &&
          change.field !== "shop_name" &&
          change.field !== "support_contact" &&
          change.field !== "configuration") ||
        isNormalizedText(
          change.field === "configuration" ? change.name : change.value,
          NAME_MAX,
        ),
    )
      ? null
      : "checkout_profile_request_invalid",
  refusals: REFUSALS,
  subject: ({ checkoutProfileId }) => ({
    type: "checkout_profile",
    id: checkoutProfileId,
  }),
  authority: AUTHORITY,
  // A name, a shop name and a support contact are text that each member reads
  // on the Checkout page.
  content: { scope: SCOPE, reaches: "organisation", readers: "every_member" },
  // A draft has no effect on a buyer, and the undo gives the draft back as it
  // was before the call.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "checkout_profile.edit_undo",
    input: ({ checkoutProfileId }, { revision, replacedRevision }) => ({
      checkoutProfileId,
      revision,
      replacedRevision,
    }),
  },
  readBack: READ_BACK,
  next: `The profile is still a draft, and buyers do not get it. ${TO_LIVE}`,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const shop = await cardShop(context);
    const plan = editPlan(
      shop,
      input,
      context.actor.kind === "person" ? context.actor.through : null,
    );
    return plan.kind === "plan"
      ? { kind: "card", facts: editFacts(shop, plan.profile, plan.draft) }
      : plan;
  },
  say: {
    en: ({ changed, revision }) =>
      changed
        ? `The draft is saved as revision ${String(revision)}.`
        : "The draft had these values already.",
    ja: ({ changed, revision }) =>
      changed
        ? `下書きをリビジョン${String(revision)}として保存しました。`
        : "下書きはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof editOutcome>, Refusal>> => {
    const shop = await openShop(context);
    if (shop === null) return { kind: "unavailable" };
    const plan = editPlan(shop, input, context.actor.through);
    return plan.kind === "plan" ? saveDraft(context, shop, plan) : plan;
  },
});

const undoInput = Type.Object(
  {
    checkoutProfileId: PROFILE_ID,
    /** The revision that the edit made, and the one that it replaced. */
    revision: REVISION,
    replacedRevision: REVISION,
  },
  { additionalProperties: false },
);

/**
 * The draft as it was before an edit. The undo runs only while the draft is
 * at the revision that the edit made, so a later change of a person stays. A
 * draft that has the values of before already changes nothing.
 */
async function undoPlan(
  shop: Shop,
  input: Static<typeof undoInput>,
): Promise<EditPlan> {
  const read = profileOf(shop, {
    checkoutProfileId: input.checkoutProfileId,
    expectedRevision: null,
  });
  if (read.kind !== "profile") return read;
  const { profile } = read;
  if (profile.lifecycle.state !== "draft")
    return refused("checkout_profile_not_draft");
  const earlier =
    input.replacedRevision < input.revision
      ? await shop.client.readCheckoutProfile(
          shop.merchantId,
          profile.checkoutProfileId,
          input.replacedRevision,
        )
      : null;
  if (earlier === null || !earlier.ok)
    return refused("checkout_profile_request_invalid", {
      field: "replacedRevision",
    });
  const plan = draftPlan(shop, profile, earlier.value);
  return plan.kind === "plan" &&
    plan.changed &&
    profile.revision !== input.revision
    ? refused("checkout_profile_conflict", { revision: profile.revision })
    : plan;
}

export const checkoutProfileEditUndo = defineOperation({
  id: "checkout_profile.edit_undo",
  title: {
    en: "Take back a change of a checkout draft",
    ja: "チェックアウトの下書きの変更を取り消す",
  },
  description:
    "Take one call of checkout_profile_edit back: the draft gets the name and the values that it had before that call. Give the checkoutProfileId, the revision and the replacedRevision of the answer of that call. " +
    "It works while the draft is at that revision. If a person changed the draft after the call, the shop refuses the undo and the change of the person stays.",
  input: undoInput,
  outcome: editOutcome,
  refusals: REFUSALS,
  subject: ({ checkoutProfileId }) => ({
    type: "checkout_profile",
    id: checkoutProfileId,
  }),
  authority: AUTHORITY,
  // Two revision numbers: the input holds no text.
  content: { scope: SCOPE, reaches: "organisation", readers: "asker" },
  level: 1,
  repeat: "value",
  // The undo of an undo is the edit again.
  undo: {
    kind: "operation",
    id: "checkout_profile.edit_undo",
    input: ({ checkoutProfileId }, { revision, replacedRevision }) => ({
      checkoutProfileId,
      revision,
      replacedRevision,
    }),
  },
  readBack: READ_BACK,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const shop = await cardShop(context);
    const plan = await undoPlan(shop, input);
    return plan.kind === "plan"
      ? { kind: "card", facts: editFacts(shop, plan.profile, plan.draft) }
      : plan;
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The draft is as it was before the change."
        : "The draft had the values of before already.",
    ja: ({ changed }) =>
      changed
        ? "下書きを変更前の内容に戻しました。"
        : "下書きはすでに変更前の内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof editOutcome>, Refusal>> => {
    const shop = await openShop(context);
    if (shop === null) return { kind: "unavailable" };
    const plan = await undoPlan(shop, input);
    return plan.kind === "plan" ? saveDraft(context, shop, plan) : plan;
  },
});

const lifecycleInput = Type.Object(
  {
    checkoutProfileId: PROFILE_ID,
    expectedRevision: orNull(REVISION),
  },
  { additionalProperties: false },
);

const lifecycleOutcome = Type.Object(
  {
    checkoutProfileId: PROFILE_ID,
    revision: REVISION,
    /** False: the profile had this state already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type LifecycleOutcome = Static<typeof lifecycleOutcome>;

function lifecycleDone(
  profile: Pick<CheckoutProfile, "checkoutProfileId" | "revision">,
  changed: boolean,
): OperationRun<LifecycleOutcome, Refusal> {
  return {
    kind: "done",
    outcome: {
      checkoutProfileId: profile.checkoutProfileId,
      revision: profile.revision,
      changed,
    },
  };
}

type LifecycleRead =
  | Readonly<{ kind: "profile"; profile: CheckoutProfile }>
  | OperationRefused<Refusal>;

/** The profile of a publication or a retirement, or what stops the step. */
function lifecycleProfile(
  shop: Shop,
  input: Static<typeof lifecycleInput>,
  stop: (profile: CheckoutProfile) => OperationRefused<Refusal> | null,
): LifecycleRead {
  const read = profileOf(shop, input);
  return read.kind === "profile" ? (stop(read.profile) ?? read) : read;
}

/** A draft that can go public, or what stops it today. */
function publishable(
  shop: Shop,
  input: Static<typeof lifecycleInput>,
): LifecycleRead {
  return lifecycleProfile(shop, input, (profile) =>
    profile.lifecycle.state === "retired"
      ? refused("checkout_profile_not_draft")
      : profile.lifecycle.state === "draft"
        ? routingRefusal(shop, profile)
        : null,
  );
}

/** A published profile that no storefront uses, or what stops its end. */
function retirable(
  shop: Shop,
  input: Static<typeof lifecycleInput>,
): LifecycleRead {
  return lifecycleProfile(shop, input, (profile) => {
    if (profile.lifecycle.state === "draft")
      return refused("checkout_profile_not_published");
    const live = shop.records.activations.find(
      (activation) =>
        activation.checkoutProfileId === profile.checkoutProfileId,
    );
    return live === undefined || profile.lifecycle.state === "retired"
      ? null
      : refused("checkout_profile_active", { storefrontId: live.storefrontId });
  });
}

/**
 * What a publication and a retirement share. Neither comes back: a published
 * profile never is a draft again, and a retired one stays retired. A
 * publication is a step of people only (`PEOPLE_ONLY`). A retirement leaves
 * the live checkout as it is, because the shop refuses a profile that a
 * storefront uses: an owner or an admin decides it when an agent asks.
 */
const LIFECYCLE_STEP = {
  input: lifecycleInput,
  outcome: lifecycleOutcome,
  refusals: REFUSALS,
  subject: ({ checkoutProfileId }: Static<typeof lifecycleInput>) => ({
    type: "checkout_profile",
    id: checkoutProfileId,
  }),
  authority: AUTHORITY,
  content: { scope: SCOPE, reaches: "organisation", readers: "asker" },
  level: 3,
  repeat: "value",
  undo: { kind: "final" },
  readBack: READ_BACK,
} as const;

/** The step of the engine for a profile that is ready, or the state as it is. */
async function changeLifecycle(
  context: OperationContext<Env>,
  input: Static<typeof lifecycleInput>,
  step: Readonly<{
    ready: (shop: Shop, input: Static<typeof lifecycleInput>) => LifecycleRead;
    from: CheckoutProfile["lifecycle"]["state"];
    what: string;
    change: (
      shop: Shop,
      profile: CheckoutProfile,
      at: string,
      by: string,
    ) => ReturnType<CommerceAdminClient["publishCheckoutProfile"]>;
  }>,
): Promise<OperationRun<LifecycleOutcome, Refusal>> {
  const shop = await openShop(context);
  if (shop === null) return { kind: "unavailable" };
  const read = step.ready(shop, input);
  if (read.kind !== "profile") return read;
  const { profile } = read;
  if (profile.lifecycle.state !== step.from)
    return lifecycleDone(profile, false);
  const changed = await step.change(
    shop,
    profile,
    new Date(context.now).toISOString(),
    actorId(context),
  );
  return changed.ok
    ? lifecycleDone(changed.value, true)
    : engineRefusal(changed.error, step.what);
}

export const checkoutProfilePublish = defineOperation({
  id: "checkout_profile.publish",
  title: {
    en: "Publish a checkout profile",
    ja: "チェックアウトプロファイルを公開",
  },
  description:
    "Publish a draft of a checkout profile on the Checkout page. A published profile does not change again, and a storefront can use it. Buyers get it only after an activation. " +
    "The shop refuses a profile whose payment methods go to an account that does not take them.",
  ...LIFECYCLE_STEP,
  ...PEOPLE_ONLY,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const shop = await cardShop(context);
    const read = publishable(shop, input);
    if (read.kind !== "profile") return read;
    const { profile } = read;
    const methods = checkoutMethodsText(
      profile.configuration,
      shop.records.paymentBindings,
    );
    return {
      kind: "card",
      facts: [
        profileFact(profile),
        stateFact(profile, "published"),
        { label: LABELS.methods, before: methods, after: methods },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The checkout profile is published."
        : "The checkout profile was published already.",
    ja: ({ changed }) =>
      changed
        ? "チェックアウトプロファイルを公開しました。"
        : "チェックアウトプロファイルはすでに公開済みです。",
  },
  run: (context: OperationContext<Env>, input) =>
    changeLifecycle(context, input, {
      ready: publishable,
      from: "draft",
      what: "a publication of a checkout profile",
      change: (shop, profile, publishedAt, publishedBy) =>
        shop.client.publishCheckoutProfile({
          schemaVersion: "commerce.publish-checkout-profile.v1",
          merchantId: shop.merchantId,
          checkoutProfileId: profile.checkoutProfileId,
          expectedRevision: profile.revision,
          publishedAt,
          publishedBy,
        }),
    }),
});

export const checkoutProfileRetire = defineOperation({
  id: "checkout_profile.retire",
  title: {
    en: "Retire a checkout profile",
    ja: "チェックアウトプロファイルを終了",
  },
  description:
    "Retire a published checkout profile that no storefront uses, as an owner or admin does on the Checkout page. A retired profile does not come back, and no storefront can use it. " +
    "Take checkoutProfileId from checkout_profiles_read. expectedRevision is null. The shop refuses a profile that a storefront uses: activate another one first.",
  ...LIFECYCLE_STEP,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const read = retirable(await cardShop(context), input);
    return read.kind === "profile"
      ? {
          kind: "card",
          facts: [
            profileFact(read.profile),
            stateFact(read.profile, "retired"),
          ],
        }
      : read;
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The checkout profile is retired."
        : "The checkout profile was retired already.",
    ja: ({ changed }) =>
      changed
        ? "チェックアウトプロファイルを終了しました。"
        : "チェックアウトプロファイルはすでに終了しています。",
  },
  run: (context: OperationContext<Env>, input) =>
    changeLifecycle(context, input, {
      ready: retirable,
      from: "published",
      what: "the end of a checkout profile",
      change: (shop, profile, retiredAt, retiredBy) =>
        shop.client.retireCheckoutProfile({
          schemaVersion: "commerce.retire-checkout-profile.v1",
          merchantId: shop.merchantId,
          checkoutProfileId: profile.checkoutProfileId,
          expectedRevision: profile.revision,
          retiredAt,
          retiredBy,
        }),
    }),
});

const activateInput = Type.Object(
  {
    storefrontId: orNull(PROFILE_ID),
    checkoutProfileId: PROFILE_ID,
    checkoutProfileRevision: orNull(REVISION),
  },
  { additionalProperties: false },
);

const activateOutcome = Type.Object(
  {
    storefrontId: PROFILE_ID,
    checkoutProfileId: PROFILE_ID,
    revision: REVISION,
    /** The profile that the storefront used before, for the undo. */
    replacedCheckoutProfileId: orNull(PROFILE_ID),
    replacedRevision: orNull(REVISION),
    /** False: the storefront used this profile already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type Activation =
  | Readonly<{
      kind: "activation";
      storefrontId: string;
      profile: CheckoutProfile;
      live: CheckoutProfile | null;
    }>
  | OperationRefused<Refusal>;

/** The profile that a storefront gets, with the one that it has now. */
function activationOf(
  shop: Shop,
  input: Static<typeof activateInput>,
): Activation {
  const { records } = shop;
  const storefrontId =
    input.storefrontId ??
    (records.storefrontIds.length === 1 ? records.storefrontIds[0] : undefined);
  if (
    storefrontId === undefined ||
    !records.storefrontIds.includes(storefrontId)
  )
    return refused("checkout_storefront_needed", {
      storefronts: [...records.storefrontIds],
    });
  const read = profileOf(shop, {
    checkoutProfileId: input.checkoutProfileId,
    expectedRevision: input.checkoutProfileRevision,
  });
  if (read.kind !== "profile") return read;
  const { profile } = read;
  if (profile.lifecycle.state !== "published")
    return refused("checkout_profile_not_published");
  const live = liveCheckoutProfile(records, storefrontId);
  const same =
    live?.checkoutProfileId === profile.checkoutProfileId &&
    live.revision === profile.revision;
  return (
    (same ? null : routingRefusal(shop, profile)) ?? {
      kind: "activation",
      storefrontId,
      profile,
      live,
    }
  );
}

export const checkoutProfileActivate = defineOperation({
  id: "checkout_profile.activate",
  title: {
    en: "Make a checkout profile live",
    ja: "チェックアウトプロファイルを有効にする",
  },
  description:
    "Make a published checkout profile the checkout of a storefront on the Checkout page. From then on, each new buyer of that storefront gets its payment methods, its design and its rules. An order that exists does not change. " +
    "storefrontId names the storefront; null when the shop has one. checkoutProfileRevision is null for the published revision. " +
    "The shop refuses a profile whose payment methods go to an account that does not take payments now.",
  input: activateInput,
  outcome: activateOutcome,
  refusals: REFUSALS,
  subject: (input, outcome) => ({
    type: "checkout_storefront",
    id: outcome?.storefrontId ?? input.storefrontId,
  }),
  ...PEOPLE_ONLY,
  content: { scope: SCOPE, reaches: "organisation", readers: "asker" },
  // Buyers pay by the live profile.
  level: 3,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "checkout_profile.activate",
    // The profile of before. A storefront that had none keeps the new one.
    input: (
      _,
      {
        storefrontId,
        checkoutProfileId,
        revision,
        replacedCheckoutProfileId,
        replacedRevision,
      },
    ) => ({
      storefrontId,
      checkoutProfileId: replacedCheckoutProfileId ?? checkoutProfileId,
      checkoutProfileRevision: replacedRevision ?? revision,
    }),
  },
  readBack: READ_BACK,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const shop = await cardShop(context);
    const read = activationOf(shop, input);
    if (read.kind !== "activation") return read;
    const { storefrontId, profile, live } = read;
    const methods = (each: CheckoutProfile | null) =>
      each === null
        ? null
        : checkoutMethodsText(each.configuration, shop.records.paymentBindings);
    return {
      kind: "card",
      facts: [
        { label: LABELS.storefront, before: storefrontId, after: storefrontId },
        {
          label: LABELS.profile,
          before: live?.name ?? null,
          after: profile.name,
          written: true,
        },
        {
          label: LABELS.methods,
          before: methods(live),
          after: methods(profile),
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The checkout profile is live for the storefront."
        : "The storefront used this checkout profile already.",
    ja: ({ changed }) =>
      changed
        ? "このストアのチェックアウトプロファイルを有効にしました。"
        : "このストアはすでにこのチェックアウトプロファイルを使用しています。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof activateOutcome>, Refusal>> => {
    const shop = await openShop(context);
    if (shop === null) return { kind: "unavailable" };
    const read = activationOf(shop, input);
    if (read.kind !== "activation") return read;
    const { storefrontId, profile, live } = read;
    const done = (changed: boolean) =>
      ({
        kind: "done",
        outcome: {
          storefrontId,
          checkoutProfileId: profile.checkoutProfileId,
          revision: profile.revision,
          replacedCheckoutProfileId: changed
            ? (live?.checkoutProfileId ?? null)
            : null,
          replacedRevision: changed ? (live?.revision ?? null) : null,
          changed,
        },
      }) as const;
    if (
      live?.checkoutProfileId === profile.checkoutProfileId &&
      live.revision === profile.revision
    )
      return done(false);
    const activated = await shop.client.activateCheckoutProfile({
      schemaVersion: "commerce.activate-checkout-profile.v1",
      merchantId: shop.merchantId,
      storefrontId,
      checkoutProfileId: profile.checkoutProfileId,
      checkoutProfileRevision: profile.revision,
      activatedAt: new Date(context.now).toISOString(),
      activatedBy: actorId(context),
    });
    return activated.ok
      ? done(true)
      : engineRefusal(activated.error, "the activation of a checkout profile");
  },
});
