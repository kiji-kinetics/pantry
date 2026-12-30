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
  parseProfileSummary,
  requireExactKeys,
  requireObject,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-profiles";
import type {
  CheckoutProfileMutationTransport,
  CheckoutProfileOperation,
} from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";
import {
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
    design?: CheckoutDesign;
  }>,
  mutate: CheckoutProfileMutationTransport,
  read?: CheckoutProfileReadTransport,
): Promise<DraftCheckoutProfileSummary> {
  return requireDraftSummary(
    await changeProfile(
      organisationId,
      "checkout_profile.create",
      {
        checkoutProfileId: input.checkoutProfileId,
        name: input.name,
        sourceCheckoutProfileId: source.profile.checkoutProfileId,
        design: input.design ?? null,
      },
      mutate,
      read,
    ),
  );
}

export async function replaceCheckoutProfileDraft(
  organisationId: string,
  draft: DraftCheckoutProfileSummary,
  input: Readonly<{
    name: string;
    configuration: CheckoutProfileConfiguration;
  }>,
  mutate: CheckoutProfileMutationTransport,
  read?: CheckoutProfileReadTransport,
): Promise<DraftCheckoutProfileSummary> {
  return requireDraftSummary(
    await changeProfile(
      organisationId,
      "checkout_profile.edit",
      {
        checkoutProfileId: draft.profile.checkoutProfileId,
        expectedRevision: draft.profile.revision,
        changes: [
          {
            field: "configuration",
            name: input.name,
            configuration: input.configuration,
          },
        ],
      },
      mutate,
      read,
    ),
  );
}

export async function publishCheckoutProfile(
  organisationId: string,
  draft: DraftCheckoutProfileSummary,
  mutate: CheckoutProfileMutationTransport,
  read?: CheckoutProfileReadTransport,
): Promise<PublishedCheckoutProfileSummary> {
  return requirePublishedSummary(
    await changeProfile(
      organisationId,
      "checkout_profile.publish",
      lifecycleInput(draft),
      mutate,
      read,
    ),
  );
}

export async function retireCheckoutProfile(
  organisationId: string,
  profile: PublishedCheckoutProfileSummary,
  mutate: CheckoutProfileMutationTransport,
  read?: CheckoutProfileReadTransport,
): Promise<RetiredCheckoutProfileSummary> {
  return requireRetiredSummary(
    await changeProfile(
      organisationId,
      "checkout_profile.retire",
      lifecycleInput(profile),
      mutate,
      read,
    ),
  );
}

export async function activateCheckoutProfile(
  organisationId: string,
  storefrontId: string,
  profile: PublishedCheckoutProfileSummary,
  mutate: CheckoutProfileMutationTransport,
  read?: CheckoutProfileReadTransport,
): Promise<CheckoutProfileActivationResult> {
  await mutate(
    organisationId,
    "checkout_profile.activate",
    {
      storefrontId,
      checkoutProfileId: profile.profile.checkoutProfileId,
      checkoutProfileRevision: profile.profile.revision,
    },
    operationKey(),
  );
  const collection = await readCheckoutProfiles(organisationId, read);
  const activation = collection.activations.find(
    (candidate) => candidate.storefrontId === storefrontId,
  );
  const summary = summaryOf(collection, profile.profile);
  if (
    activation === undefined ||
    summary === undefined ||
    activation.checkoutProfileId !== summary.profile.checkoutProfileId ||
    activation.checkoutProfileRevision !== summary.profile.revision
  ) {
    throw new Error(
      "The checkout profile activation response does not match the request.",
    );
  }
  return { profile: requirePublishedSummary(summary), activation };
}

export async function publishCheckoutDesign(
  organisationId: string,
  input: Readonly<{
    storefrontId: string;
    source: PublishedCheckoutProfileSummary;
    design: CheckoutDesign;
    checkoutProfileId: string;
  }>,
  mutate: CheckoutProfileMutationTransport,
): Promise<void> {
  const created = await changeProfile(
    organisationId,
    "checkout_profile.create",
    {
      checkoutProfileId: input.checkoutProfileId,
      name: input.source.profile.name,
      sourceCheckoutProfileId: input.source.profile.checkoutProfileId,
      design: input.design,
    },
    mutate,
  );
  const published = isPublishedSummary(created)
    ? created
    : await publishCheckoutProfile(
        organisationId,
        requireDraftSummary(created),
        mutate,
      );
  await activateCheckoutProfile(
    organisationId,
    input.storefrontId,
    published,
    mutate,
  );
}

function operationKey(): string {
  return `portal-${crypto.randomUUID()}`;
}

function lifecycleInput(summary: CheckoutProfileSummary): unknown {
  return {
    checkoutProfileId: summary.profile.checkoutProfileId,
    expectedRevision: summary.profile.revision,
  };
}

function summaryOf(
  collection: CheckoutProfileCollection,
  profile: Readonly<{ checkoutProfileId: string; revision: number }>,
): CheckoutProfileSummary | undefined {
  return collection.profiles.find(
    (candidate) =>
      candidate.profile.checkoutProfileId === profile.checkoutProfileId &&
      candidate.profile.revision === profile.revision,
  );
}

async function changeProfile(
  organisationId: string,
  operation: CheckoutProfileOperation,
  input: unknown,
  mutate: CheckoutProfileMutationTransport,
  read?: CheckoutProfileReadTransport,
): Promise<CheckoutProfileSummary> {
  const outcome = await mutate(
    organisationId,
    operation,
    input,
    operationKey(),
  );
  const { checkoutProfileId, revision } = outcome;
  const summary =
    typeof checkoutProfileId === "string" && typeof revision === "number"
      ? summaryOf(await readCheckoutProfiles(organisationId, read), {
          checkoutProfileId,
          revision,
        })
      : undefined;
  if (summary === undefined) {
    throw new Error("Checkout profiles are unavailable.");
  }
  return summary;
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

export type LiveCheckout = Readonly<{
  storefrontId: string;
  profile: PublishedCheckoutProfileSummary;
}>;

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
