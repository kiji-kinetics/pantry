import type {
  CheckoutProfile,
  CheckoutProfileConfiguration,
} from "@kiji-kinetics/commerce-contracts";
import {
  parseCheckoutProfileActivations,
  parseStorefrontIds,
  type CommerceCheckoutProfileActivationV1,
} from "@kiji-kinetics/commerce-client";
import type { CheckoutDesign } from "@kiji-kinetics/commerce-contracts/checkout-design";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import {
  type CheckoutProfileSummary,
  parseProfileMutation,
  parseProfileSummary,
  requireExactKeys,
  requireObject,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-profiles";
import type { CheckoutProfileMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";
import {
  editableConfiguration,
  parseCheckoutPaymentBindings,
  type CheckoutPaymentBinding,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";

type CheckoutProfileWithLifecycle<
  TState extends CheckoutProfile["lifecycle"]["state"],
> = Omit<CheckoutProfile, "lifecycle"> &
  Readonly<{
    lifecycle: VariantBy<CheckoutProfile["lifecycle"], "state", TState>;
  }>;

type CheckoutProfileSummaryWithLifecycle<
  TState extends CheckoutProfile["lifecycle"]["state"],
> = Omit<CheckoutProfileSummary, "profile"> &
  Readonly<{ profile: CheckoutProfileWithLifecycle<TState> }>;

export type DraftCheckoutProfileSummary =
  CheckoutProfileSummaryWithLifecycle<"draft">;

export type PublishedCheckoutProfileSummary =
  CheckoutProfileSummaryWithLifecycle<"published">;

type RetiredCheckoutProfileSummary =
  CheckoutProfileSummaryWithLifecycle<"retired">;

export type CheckoutProfileCollection = Readonly<{
  profiles: readonly CheckoutProfileSummary[];
  activations: readonly CommerceCheckoutProfileActivationV1[];
  storefrontIds: readonly string[];
  /** The bindings that a payment route can name, with the methods of each. */
  paymentBindings: readonly CheckoutPaymentBinding[];
}>;

type CheckoutProfileActivationResult = Readonly<{
  profile: PublishedCheckoutProfileSummary;
  activation: CommerceCheckoutProfileActivationV1;
}>;

export type CheckoutProfileReadTransport = (path: string) => Promise<unknown>;

export async function readCheckoutProfiles(
  organisationId: string,
  read: CheckoutProfileReadTransport = controlRead,
): Promise<CheckoutProfileCollection> {
  const raw = await read(checkoutProfilesPath(organisationId));
  const object = requireObject(raw, "checkout profile response");
  requireExactKeys(
    object,
    ["ok", "profiles", "activations", "storefrontIds", "paymentBindings"],
    "checkout profile response",
  );
  if (object.ok !== true || !Array.isArray(object.profiles)) {
    throw new Error("Checkout profiles are unavailable.");
  }
  return {
    profiles: object.profiles.map(parseProfileSummary),
    activations: parseCheckoutProfileActivations(object.activations),
    storefrontIds: parseStorefrontIds(object.storefrontIds),
    paymentBindings: parseCheckoutPaymentBindings(object.paymentBindings),
  };
}

export async function createCheckoutProfileDraft(
  organisationId: string,
  source: PublishedCheckoutProfileSummary,
  input: Readonly<{
    checkoutProfileId: string;
    name: string;
    /** Absent: the design of the source. */
    design?: CheckoutDesign;
  }>,
  mutate: CheckoutProfileMutationTransport,
  paymentBindings: readonly CheckoutPaymentBinding[] = [],
): Promise<DraftCheckoutProfileSummary> {
  const configuration = editableConfiguration(
    source.profile.configuration,
    paymentBindings,
  );
  const raw = await mutate(
    checkoutProfilesPath(organisationId),
    "POST",
    {
      checkoutProfileId: input.checkoutProfileId,
      name: input.name,
      configuration:
        input.design === undefined
          ? configuration
          : {
              ...configuration,
              presentationPolicy: {
                ...configuration.presentationPolicy,
                design: input.design,
              },
            },
    },
    `checkout-profile-create:${source.profile.checkoutProfileId}:${source.profile.revision}:${input.checkoutProfileId}`,
  );
  return requireDraftSummary(parseProfileMutation(raw));
}

export async function replaceCheckoutProfileDraft(
  organisationId: string,
  draft: DraftCheckoutProfileSummary,
  input: Readonly<{
    name: string;
    configuration: CheckoutProfileConfiguration;
  }>,
  mutate: CheckoutProfileMutationTransport,
): Promise<DraftCheckoutProfileSummary> {
  const raw = await mutate(
    `${checkoutProfilesPath(organisationId)}/${encodeURIComponent(draft.profile.checkoutProfileId)}/draft`,
    "PUT",
    {
      expectedRevision: draft.profile.revision,
      name: input.name,
      configuration: input.configuration,
    },
    `checkout-profile-replace:${draft.profile.checkoutProfileId}:${draft.profile.revision}`,
  );
  return requireDraftSummary(parseProfileMutation(raw));
}

export async function publishCheckoutProfile(
  organisationId: string,
  draft: DraftCheckoutProfileSummary,
  mutate: CheckoutProfileMutationTransport,
): Promise<PublishedCheckoutProfileSummary> {
  const raw = await mutate(
    `${checkoutProfilesPath(organisationId)}/${encodeURIComponent(draft.profile.checkoutProfileId)}/publication`,
    "POST",
    { expectedRevision: draft.profile.revision },
    `checkout-profile-publish:${draft.profile.checkoutProfileId}:${draft.profile.revision}:${draft.configurationDigest}`,
  );
  return requirePublishedSummary(parseProfileMutation(raw));
}

export async function retireCheckoutProfile(
  organisationId: string,
  profile: PublishedCheckoutProfileSummary,
  mutate: CheckoutProfileMutationTransport,
): Promise<RetiredCheckoutProfileSummary> {
  const raw = await mutate(
    `${checkoutProfilesPath(organisationId)}/${encodeURIComponent(profile.profile.checkoutProfileId)}/retirement`,
    "POST",
    { expectedRevision: profile.profile.revision },
    `checkout-profile-retire:${profile.profile.checkoutProfileId}:${profile.profile.revision}`,
  );
  return requireRetiredSummary(parseProfileMutation(raw));
}

export async function activateCheckoutProfile(
  organisationId: string,
  storefrontId: string,
  profile: PublishedCheckoutProfileSummary,
  mutate: CheckoutProfileMutationTransport,
): Promise<CheckoutProfileActivationResult> {
  const raw = await mutate(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/storefronts/${encodeURIComponent(storefrontId)}/checkout-profile-activation`,
    "PUT",
    {
      checkoutProfileId: profile.profile.checkoutProfileId,
      checkoutProfileRevision: profile.profile.revision,
    },
    `checkout-profile-activate:${storefrontId}:${profile.profile.checkoutProfileId}:${profile.profile.revision}`,
  );
  const object = requireObject(raw, "checkout profile activation response");
  requireExactKeys(
    object,
    ["ok", "active"],
    "checkout profile activation response",
  );
  if (object.ok !== true) {
    throw new Error("The checkout profile was not activated.");
  }
  const active = requireObject(object.active, "active checkout profile");
  requireExactKeys(
    active,
    ["activation", "profile", "configurationDigest"],
    "active checkout profile",
  );
  const activation = parseCheckoutProfileActivations([active.activation])[0];
  const summary = parseProfileSummary({
    profile: active.profile,
    configurationDigest: active.configurationDigest,
  });
  if (
    activation === undefined ||
    activation.checkoutProfileId !== summary.profile.checkoutProfileId ||
    activation.checkoutProfileRevision !== summary.profile.revision ||
    activation.storefrontId !== storefrontId
  ) {
    throw new Error(
      "The checkout profile activation response does not match the request.",
    );
  }
  return { profile: requirePublishedSummary(summary), activation };
}

/**
 * Puts a design on the live checkout of a storefront: a new profile from the
 * live one with the design, published and activated. `checkoutProfileId`
 * names the new profile, so a second try with the same id goes on from where
 * the first one stopped.
 */
export async function publishCheckoutDesign(
  organisationId: string,
  input: Readonly<{
    storefrontId: string;
    source: PublishedCheckoutProfileSummary;
    design: CheckoutDesign;
    checkoutProfileId: string;
    paymentBindings: readonly CheckoutPaymentBinding[];
  }>,
  mutate: CheckoutProfileMutationTransport,
): Promise<void> {
  const draft = await createCheckoutProfileDraft(
    organisationId,
    input.source,
    {
      checkoutProfileId: input.checkoutProfileId,
      name: input.source.profile.name,
      design: input.design,
    },
    mutate,
    input.paymentBindings,
  );
  const published = await publishCheckoutProfile(organisationId, draft, mutate);
  await activateCheckoutProfile(
    organisationId,
    input.storefrontId,
    published,
    mutate,
  );
}

function requireDraftSummary(
  summary: CheckoutProfileSummary,
): DraftCheckoutProfileSummary {
  if (!isDraftSummary(summary)) {
    throw new Error("The checkout profile response is not a draft.");
  }
  return summary;
}

function requirePublishedSummary(
  summary: CheckoutProfileSummary,
): PublishedCheckoutProfileSummary {
  if (!isPublishedSummary(summary)) {
    throw new Error("The checkout profile response is not published.");
  }
  return summary;
}

function requireRetiredSummary(
  summary: CheckoutProfileSummary,
): RetiredCheckoutProfileSummary {
  if (!isRetiredSummary(summary)) {
    throw new Error("The checkout profile response is not retired.");
  }
  return summary;
}

function isDraftSummary(
  summary: CheckoutProfileSummary,
): summary is DraftCheckoutProfileSummary {
  return summary.profile.lifecycle.state === "draft";
}

function isPublishedSummary(
  summary: CheckoutProfileSummary,
): summary is PublishedCheckoutProfileSummary {
  return summary.profile.lifecycle.state === "published";
}

/** A storefront with the profile that its checkout uses now. */
export type LiveCheckout = Readonly<{
  storefrontId: string;
  profile: PublishedCheckoutProfileSummary;
}>;

/** The checkouts that are live, the pickup shop first. */
export function liveCheckouts(
  collection: CheckoutProfileCollection,
): readonly LiveCheckout[] {
  return collection.activations
    .flatMap((activation) => {
      const profile = collection.profiles.find(
        (candidate) =>
          candidate.profile.checkoutProfileId ===
            activation.checkoutProfileId &&
          candidate.profile.revision === activation.checkoutProfileRevision,
      );
      return profile !== undefined && isPublishedSummary(profile)
        ? [{ storefrontId: activation.storefrontId, profile }]
        : [];
    })
    .sort((left, right) => Number(shipsOnly(left)) - Number(shipsOnly(right)));
}

function shipsOnly({ profile }: LiveCheckout): boolean {
  return (
    profile.profile.configuration.fulfillmentPolicy.kind === "shipping_only"
  );
}

/** The name of the shop that a live checkout shows to the buyer. */
export function liveCheckoutName({ profile }: LiveCheckout): string {
  return profile.profile.configuration.presentationPolicy.merchantDisplayName;
}

function isRetiredSummary(
  summary: CheckoutProfileSummary,
): summary is RetiredCheckoutProfileSummary {
  return summary.profile.lifecycle.state === "retired";
}

function checkoutProfilesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/checkout-profiles`;
}
