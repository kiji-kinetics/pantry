// The checkout profiles of the café preview, in memory: the builder of Plan
// 170 reads the live profile, and a publish makes and activates a new one.
import { isRecord } from "@kiji-kinetics/std";
import type { CheckoutProfileMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";

import { checkoutProfiles } from "../demo/checkout";

type Stored = { profile: Record<string, unknown>; configurationDigest: string };
const store = structuredClone(checkoutProfiles()) as {
  profiles: Stored[];
  activations: Record<string, unknown>[];
};

export function previewCheckoutProfiles(): object {
  return { ok: true, ...store };
}

export const previewCheckoutMutation: CheckoutProfileMutationTransport = (
  path,
  _method,
  body,
) => {
  const at = new Date().toISOString();
  const by = "user_preview";
  if (!isRecord(body)) return Promise.reject(new Error("No body"));
  if (path.endsWith("/checkout-profiles")) {
    const created: Stored = {
      profile: {
        ...body,
        merchantId: "merchant_demo",
        revision: 1,
        lifecycle: { state: "draft", createdAt: at, updatedAt: at },
      },
      configurationDigest: crypto.randomUUID().replaceAll("-", "").repeat(2),
    };
    store.profiles.push(created);
    return Promise.resolve({ ok: true, profile: structuredClone(created) });
  }
  if (path.endsWith("/publication")) {
    const id = decodeURIComponent(path.split("/").at(-2) ?? "");
    const draft = store.profiles.find(
      ({ profile }) => profile.checkoutProfileId === id,
    );
    if (draft === undefined) return Promise.reject(new Error("No draft"));
    draft.profile.lifecycle = {
      state: "published",
      publishedAt: at,
      publishedBy: by,
    };
    return Promise.resolve({ ok: true, profile: structuredClone(draft) });
  }
  const storefrontId = decodeURIComponent(path.split("/").at(-2) ?? "");
  const live = store.profiles.find(
    ({ profile }) => profile.checkoutProfileId === body.checkoutProfileId,
  );
  if (live === undefined) return Promise.reject(new Error("No profile"));
  const activation = {
    merchantId: "merchant_demo",
    storefrontId,
    ...body,
    activatedAt: at,
    activatedBy: by,
  };
  store.activations = [activation];
  return Promise.resolve({
    ok: true,
    active: { activation, ...structuredClone(live) },
  });
};
