import type { CommerceClientError } from "@kiji-kinetics/commerce-client";

import type { Env } from "@kiji-kinetics/kernel/env";
import {
  resolveMerchantControlContext,
  type MerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { CommercePaymentMethodV1 } from "@kiji-kinetics/commerce-contracts";
import { isPaymentMethod } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { hasExactKeys } from "@kiji-kinetics/std";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";

/**
 * The payment accounts of an organisation's merchant (Plan 80 step 5): an
 * owner or an admin reads which Square and KOMOJU accounts take its
 * payments in Commerce, and connects the shop's own KOMOJU account with its
 * keys (Plan 98).
 */
export type CommercePaymentAccountControlRoute =
  | Readonly<{ kind: "commercePaymentAccounts"; organisationIdRaw: string }>
  | Readonly<{ kind: "commerceKomojuAccount"; organisationIdRaw: string }>;

/** The payment binding of the shop's KOMOJU account, which routes name. */
const KOMOJU_PAYMENT_BINDING_ID = "payment_binding_komoju";

export function matchCommercePaymentAccountControlRoute(
  pathname: string,
): CommercePaymentAccountControlRoute | null {
  const komoju =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/payment-accounts\/komoju$/u.exec(
      pathname,
    );
  if (komoju !== null)
    return {
      kind: "commerceKomojuAccount",
      organisationIdRaw: decode(komoju[1]),
    };
  const accounts =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/payment-accounts$/u.exec(
      pathname,
    );
  return accounts === null
    ? null
    : {
        kind: "commercePaymentAccounts",
        organisationIdRaw: decode(accounts[1]),
      };
}

export async function handleCommercePaymentAccountControlRoute(
  request: Request,
  env: Env,
  route: CommercePaymentAccountControlRoute,
): Promise<Response> {
  const reading = route.kind === "commercePaymentAccounts";
  const method = reading ? "GET" : "PUT";
  if (request.method !== method) return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    !reading,
  );
  if (!authorized.ok) return authorized.response;
  const merchant = await resolveMerchantControlContext(env, authorized);
  if (merchant instanceof Response) return merchant;
  if (!reading) return connectKomojuAccount(request, merchant);
  const listed = await merchant.client.listPaymentAccounts(merchant.merchantId);
  return listed.ok
    ? controlJson({ ok: true, accounts: listed.value.accounts })
    : commerceErrorResponse(listed.error);
}

/**
 * Passes the shop's KOMOJU keys to Commerce, which seals them. The keys are
 * in this request only: Pantry stores, logs and answers none of them, and
 * the answer is the account with its webhook URL. KOMOJU has no restricted
 * key, so the secret key reaches the whole KOMOJU account.
 */
async function connectKomojuAccount(
  request: Request,
  merchant: MerchantControlContext,
): Promise<Response> {
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("komoju_account_invalid", 422);
  const input = parseKomojuAccountInput(body.value);
  if (input === null) return controlError("komoju_account_invalid", 422);
  const connected = await merchant.client.connectKomojuAccount(
    merchant.merchantId,
    { paymentProviderBindingId: KOMOJU_PAYMENT_BINDING_ID, ...input },
  );
  if (connected.ok) return controlJson({ ok: true, account: connected.value });
  // Commerce names the field of a refusal, never its value.
  if (connected.error.kind === "http" && connected.error.status === 422)
    return controlJson(
      {
        ok: false,
        error: "komoju_account_invalid",
        detail: connected.error.message,
      },
      422,
    );
  return commerceErrorResponse(connected.error);
}

type KomojuAccountInput = Readonly<{
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
  methods: CommercePaymentMethodV1[];
  offlinePaymentDays: number;
}>;

// Only the shape here; Commerce checks the keys, the methods and the days.
function parseKomojuAccountInput(
  raw: Readonly<Record<string, unknown>>,
): KomojuAccountInput | null {
  const {
    publishableKey,
    secretKey,
    webhookSecret,
    methods,
    offlinePaymentDays,
  } = raw;
  if (
    !hasExactKeys(raw, [
      "publishableKey",
      "secretKey",
      "webhookSecret",
      "methods",
      "offlinePaymentDays",
    ]) ||
    typeof publishableKey !== "string" ||
    typeof secretKey !== "string" ||
    typeof webhookSecret !== "string" ||
    !Array.isArray(methods) ||
    !methods.every(isPaymentMethod) ||
    typeof offlinePaymentDays !== "number"
  )
    return null;
  return {
    publishableKey,
    secretKey,
    webhookSecret,
    methods,
    offlinePaymentDays,
  };
}

function commerceErrorResponse(error: CommerceClientError): Response {
  // Commerce refuses an account that another binding holds; the owner
  // cannot fix it here.
  if (error.kind === "http" && (error.status === 409 || error.status === 422))
    return controlJson(
      { ok: false, error: "payment_account_refused", detail: error.message },
      409,
    );
  return controlError("commerce_unavailable", 503);
}

function decode(value: string | undefined): string {
  if (value === undefined)
    throw new Error("Payment account route capture is missing");
  return decodeURIComponent(value);
}
