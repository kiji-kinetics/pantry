import type { CheckoutProfile } from "@kiji-kinetics/commerce-contracts";
import type { CommerceClientError } from "@kiji-kinetics/commerce-client";

import type { Env } from "@kiji-kinetics/kernel/env";
import {
  resolveMerchantControlContext,
  type MerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Variant } from "@kiji-kinetics/type-utils";
import { sha256Hex } from "@kiji-kinetics/std";
import { readCheckoutProfileRecords } from "../../checkout-profile-records";

/**
 * The reads of the Checkout page. Each change of a checkout profile is an
 * operation (FND-12, `areas/commerce/server/operations/checkout-profiles.ts`).
 */
export type CheckoutProfileControlRoute =
  | Readonly<{ kind: "checkoutProfiles"; organisationIdRaw: string }>
  | Readonly<{
      kind: "checkoutProfileRevision";
      organisationIdRaw: string;
      checkoutProfileIdRaw: string;
      revisionRaw: string;
    }>;

export function matchCheckoutProfileControlRoute(
  pathname: string,
): CheckoutProfileControlRoute | null {
  const revision = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/checkout-profiles\/([^/]+)\/revisions\/([^/]+)$/u,
  );
  if (revision !== null) {
    return {
      kind: "checkoutProfileRevision",
      organisationIdRaw: decode(revision[0]),
      checkoutProfileIdRaw: decode(revision[1]),
      revisionRaw: decode(revision[2]),
    };
  }
  const profiles = match(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/checkout-profiles$/u,
  );
  return profiles === null
    ? null
    : { kind: "checkoutProfiles", organisationIdRaw: decode(profiles[0]) };
}

export async function handleCheckoutProfileControlRoute(
  request: Request,
  env: Env,
  route: CheckoutProfileControlRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  switch (route.kind) {
    case "checkoutProfiles":
      return handleProfileList(request, env, route.organisationIdRaw);
    case "checkoutProfileRevision":
      return handleProfileRevision(request, env, route);
  }
}

async function handleProfileList(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const context = await resolveCheckoutProfileReadContext(
    request,
    env,
    organisationIdRaw,
  );
  if (context instanceof Response) return context;
  const records = await readCheckoutProfileRecords(
    context.client,
    context.merchantId,
  );
  if (!records.ok) return checkoutProfileErrorResponse(records.error);
  return controlJson({
    ok: true,
    profiles: await Promise.all(records.value.profiles.map(profileSummary)),
    activations: records.value.activations,
    storefrontIds: records.value.storefrontIds,
    paymentBindings: records.value.paymentBindings,
  });
}

async function handleProfileRevision(
  request: Request,
  env: Env,
  route: Variant<CheckoutProfileControlRoute, "checkoutProfileRevision">,
): Promise<Response> {
  const revision = parseRevision(route.revisionRaw);
  if (revision === null)
    return controlError("checkout_profile_revision_invalid", 422);
  const context = await resolveCheckoutProfileReadContext(
    request,
    env,
    route.organisationIdRaw,
  );
  if (context instanceof Response) return context;
  const profile = await context.client.readCheckoutProfile(
    context.merchantId,
    route.checkoutProfileIdRaw,
    revision,
  );
  return profile.ok
    ? controlJson({ ok: true, profile: await profileSummary(profile.value) })
    : checkoutProfileErrorResponse(profile.error);
}

async function resolveCheckoutProfileReadContext(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<MerchantControlContext | Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  return resolveMerchantControlContext(env, authorized);
}

async function profileSummary(profile: CheckoutProfile): Promise<
  Readonly<{
    profile: CheckoutProfile;
    configurationDigest: string;
  }>
> {
  return {
    profile,
    configurationDigest: await sha256Hex(JSON.stringify(profile.configuration)),
  };
}

function checkoutProfileErrorResponse(error: CommerceClientError): Response {
  if (error.kind === "http" && error.status === 404)
    return controlError("checkout_profile_not_found", 404);
  return controlError("commerce_unavailable", 503);
}

function parseRevision(raw: string): number | null {
  if (!/^[1-9][0-9]*$/u.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function match(pathname: string, pattern: RegExp): readonly string[] | null {
  const captures = pattern.exec(pathname);
  return captures === null ? null : captures.slice(1);
}

function decode(value: string | undefined): string {
  if (value === undefined)
    throw new Error("Checkout profile route capture is missing");
  return decodeURIComponent(value);
}
