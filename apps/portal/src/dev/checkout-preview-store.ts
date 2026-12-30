import { isRecord } from "@kiji-kinetics/std";
import type { CheckoutProfileMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";

import { checkoutProfiles } from "../demo/checkout";

type Stored = { profile: Record<string, unknown>; configurationDigest: string };
const store = structuredClone(checkoutProfiles()) as {
  profiles: Stored[];
  activations: Record<string, unknown>[];
  storefrontIds: string[];
};

export function previewCheckoutProfiles(): object {
  return { ok: true, ...store };
}

export const previewCheckoutMutation: CheckoutProfileMutationTransport = (
  _organisationId,
  operation,
  input,
) => {
  const at = new Date().toISOString();
  const by = "user_preview";
  if (!isRecord(input)) return Promise.reject(new Error("No input"));
  const stored = (id: unknown) =>
    store.profiles.find(({ profile }) => profile.checkoutProfileId === id);
  if (operation === "checkout_profile.create") {
    const source = stored(input.sourceCheckoutProfileId);
    if (source === undefined || !isRecord(source.profile.configuration))
      return Promise.reject(new Error("No source"));
    const presentation = source.profile.configuration.presentationPolicy;
    store.profiles.push({
      profile: {
        checkoutProfileId: input.checkoutProfileId,
        merchantId: "merchant_demo",
        revision: 1,
        name: input.name,
        configuration: {
          ...source.profile.configuration,
          presentationPolicy: {
            ...(isRecord(presentation) ? presentation : {}),
            ...(isRecord(input.design) ? { design: input.design } : {}),
          },
        },
        lifecycle: { state: "draft", createdAt: at, updatedAt: at },
      },
      configurationDigest: crypto.randomUUID().replaceAll("-", "").repeat(2),
    });
    return Promise.resolve({
      checkoutProfileId: input.checkoutProfileId,
      revision: 1,
      created: true,
    });
  }
  const profile = stored(input.checkoutProfileId);
  if (profile === undefined) return Promise.reject(new Error("No profile"));
  const { checkoutProfileId, revision } = profile.profile;
  if (operation === "checkout_profile.publish") {
    profile.profile.lifecycle = {
      state: "published",
      publishedAt: at,
      publishedBy: by,
    };
    return Promise.resolve({ checkoutProfileId, revision, changed: true });
  }
  if (operation !== "checkout_profile.activate")
    return Promise.reject(new Error("Not in this preview"));
  const storefrontId = String(input.storefrontId ?? store.storefrontIds[0]);
  store.activations = [
    {
      merchantId: "merchant_demo",
      storefrontId,
      checkoutProfileId,
      checkoutProfileRevision: revision,
      activatedAt: at,
      activatedBy: by,
    },
  ];
  return Promise.resolve({
    storefrontId,
    checkoutProfileId,
    revision,
    replacedCheckoutProfileId: null,
    replacedRevision: null,
    changed: true,
  });
};
