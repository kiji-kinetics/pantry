// What each governed change of a storefront's checkout shares (the payment
// routes of Plan 98 and the design of Plan 170). The proposal names the live
// profile revision. The approved action writes the change into a new draft of
// that profile, publishes it and activates it, with the same engine commands
// as the Portal.
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import type {
  CheckoutProfile,
  CheckoutProfileConfiguration,
} from "@kiji-kinetics/commerce-contracts";
import type {
  CommerceAdminClient,
  CommerceCheckoutProfileActivationV1,
} from "@kiji-kinetics/commerce-client";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LiveCheckoutTarget } from "@kiji-kinetics/area-commerce-contract/server/action-requests";

import {
  failedEngineCall,
  settledEngineRecord,
  type EngineChangeOutcome,
} from "./engine-receipt";

/** A refusal that the agent can act on, returned as the tool's words. */
export class CheckoutChangeRequestError extends ToolRequestError {}

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

function invalid(field: string): Result<never, ParseError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

export function isCheckoutIdentity(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:.-]{1,255}$/u.test(value);
}

/**
 * A change from its signed definition: the live checkout, and the value
 * before and after, each read by `parseValue` (null refuses it).
 */
export function parseCheckoutChange<Value>(
  raw: Record<string, unknown>,
  parseValue: (raw: unknown, side: "before" | "after") => Value | null,
): Result<
  LiveCheckoutTarget & Readonly<{ before: Value; after: Value }>,
  ParseError
> {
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
  const { storefrontId, checkoutProfileId, checkoutProfileRevision } = raw;
  if (!isCheckoutIdentity(storefrontId)) return invalid("storefrontId");
  if (!isCheckoutIdentity(checkoutProfileId))
    return invalid("checkoutProfileId");
  if (
    typeof checkoutProfileRevision !== "number" ||
    !Number.isSafeInteger(checkoutProfileRevision) ||
    checkoutProfileRevision <= 0
  )
    return invalid("checkoutProfileRevision");
  if (
    typeof raw.profileName !== "string" ||
    raw.profileName.length === 0 ||
    raw.profileName.length > 255
  )
    return invalid("profileName");
  const before = parseValue(raw.before, "before");
  if (before === null) return invalid("before");
  const after = parseValue(raw.after, "after");
  if (after === null) return invalid("after");
  return {
    ok: true,
    value: {
      storefrontId,
      checkoutProfileId,
      checkoutProfileRevision,
      profileName: raw.profileName,
      before,
      after,
    },
  };
}

/** The storefront that the arguments of a proposal name: an id, or null. */
export function parseNamedStorefront(
  raw: unknown,
): Readonly<{ storefrontId: string | null }> | null {
  if (!isRecord(raw)) return null;
  const { storefrontId } = raw;
  return storefrontId === null ||
    (typeof storefrontId === "string" && storefrontId.length > 0)
    ? { storefrontId }
    : null;
}

export async function readActiveCheckoutProfile(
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
 * The live checkout that a proposal changes: the one of the named storefront,
 * or the only one when the request names none.
 */
export async function readCheckoutToChange(
  client: CommerceAdminClient,
  merchantId: string,
  storefrontId: string | null,
): Promise<Readonly<{ target: LiveCheckoutTarget; profile: CheckoutProfile }>> {
  const activations = await client.listCheckoutProfileActivations(merchantId);
  if (!activations.ok)
    throw new Error("checkout change proposal: Commerce unavailable");
  const activation =
    storefrontId === null
      ? activations.value.length === 1
        ? activations.value[0]
        : undefined
      : activations.value.find(
          (candidate) => candidate.storefrontId === storefrontId,
        );
  if (activation === undefined)
    throw new CheckoutChangeRequestError(
      activations.value.length === 0
        ? "No storefront has a live checkout. A person sets one up on the Checkout page first."
        : `Name the storefront: ${activations.value.map((candidate) => candidate.storefrontId).join(", ")}. Read them with commerce_payment_routes_read.`,
    );
  const profile = await readActiveCheckoutProfile(
    client,
    merchantId,
    activation,
  );
  return {
    profile,
    target: {
      storefrontId: activation.storefrontId,
      checkoutProfileId: profile.checkoutProfileId,
      checkoutProfileRevision: profile.revision,
      profileName: profile.name,
    },
  };
}

/** Who runs an approved change, and how. */
export type CheckoutChangeRun = Readonly<{
  merchantId: string;
  actionNonce: string;
  /** The person who approved the change; the engine names them. */
  actor: string;
  now: number;
  mode: "execute" | "reconcile";
}>;

/**
 * Runs the change that the approval signed, or, in `reconcile` mode, only
 * reads whether it ran. The new profile's id comes from the action, so a
 * second run finds the draft or the revision of the first and goes on from
 * there. A storefront whose live checkout changed since the proposal is
 * refused.
 */
export async function runCheckoutProfileChange(
  client: CommerceAdminClient,
  input: CheckoutChangeRun &
    Readonly<{
      target: LiveCheckoutTarget;
      /** The start of the new profile's id, and of its receipt. */
      idPrefix: string;
      change: (
        configuration: CheckoutProfileConfiguration,
      ) => CheckoutProfileConfiguration;
      /** Whether the draft can go live now; null when nothing can tell. */
      admit?: (
        configuration: CheckoutProfileConfiguration,
      ) => Promise<boolean | null>;
    }>,
): Promise<EngineChangeOutcome> {
  const { merchantId, target } = input;
  const profileId = `${input.idPrefix}_${(await sha256Hex(input.actionNonce)).slice(0, 20)}`;
  const settled = (
    activation: CommerceCheckoutProfileActivationV1,
  ): Promise<EngineChangeOutcome> =>
    settledEngineRecord(client, merchantId, {
      receiptId: `${input.idPrefix}_${activation.storefrontId}_${profileId}`,
      resourceId: profileId,
      revision: activation.checkoutProfileRevision,
      committedAt: activation.activatedAt,
    });
  const activations = await client.listCheckoutProfileActivations(merchantId);
  if (!activations.ok) return { kind: "indeterminate" };
  const live = activations.value.find(
    (candidate) => candidate.storefrontId === target.storefrontId,
  );
  if (live?.checkoutProfileId === profileId) return settled(live);
  if (
    input.mode === "reconcile" ||
    live === undefined ||
    live.checkoutProfileId !== target.checkoutProfileId ||
    live.checkoutProfileRevision !== target.checkoutProfileRevision
  )
    return { kind: "absent" };
  const at = new Date(input.now).toISOString();
  let profile = await client.readCheckoutProfile(merchantId, profileId, 1);
  if (!profile.ok) {
    if (profile.error.kind !== "http" || profile.error.status !== 404)
      return { kind: "indeterminate" };
    const base = await client.readCheckoutProfile(
      merchantId,
      target.checkoutProfileId,
      target.checkoutProfileRevision,
    );
    if (!base.ok) return { kind: "indeterminate" };
    profile = await client.createCheckoutProfileDraft({
      schemaVersion: "commerce.create-checkout-profile-draft.v1",
      merchantId,
      checkoutProfileId: profileId,
      name: base.value.name,
      configuration: input.change(base.value.configuration),
      createdAt: at,
    });
    if (!profile.ok) return failedEngineCall(profile.error);
  }
  if (profile.value.lifecycle.state === "draft") {
    const admitted = await (input.admit?.(profile.value.configuration) ?? true);
    if (admitted !== true)
      return { kind: admitted === null ? "indeterminate" : "absent" };
    profile = await client.publishCheckoutProfile({
      schemaVersion: "commerce.publish-checkout-profile.v1",
      merchantId,
      checkoutProfileId: profileId,
      expectedRevision: 1,
      publishedAt: at,
      publishedBy: input.actor,
    });
    if (!profile.ok) return failedEngineCall(profile.error);
  }
  if (profile.value.lifecycle.state !== "published") return { kind: "absent" };
  const activated = await client.activateCheckoutProfile({
    schemaVersion: "commerce.activate-checkout-profile.v1",
    merchantId,
    storefrontId: target.storefrontId,
    checkoutProfileId: profileId,
    checkoutProfileRevision: 1,
    activatedAt: at,
    activatedBy: input.actor,
  });
  return activated.ok
    ? settled(activated.value.activation)
    : failedEngineCall(activated.error);
}
