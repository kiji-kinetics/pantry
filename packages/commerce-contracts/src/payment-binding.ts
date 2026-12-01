import type {
  CheckoutPaymentProviderBinding,
  InPersonPaymentBinding,
  OnlinePaymentBinding,
} from "./commerce-domain";
import {
  COMMERCE_PAYMENT_METHODS,
  type CommercePaymentMethodV1,
  type GmoSteraTransport,
  type PaymentEnvironment,
  type PaymentProviderAccountBinding,
  type SquareTerminalTransport,
} from "./records/commerce-records.ts";
import type { CommerceBuyerPayerV1 } from "./records/api-payment-session.ts";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";

const IDENTITY_MAX_LENGTH = 255;
const COUNTRY_PATTERN = /^[A-Z]{2}$/u;
const CURRENCY_PATTERN = /^[A-Z]{3}$/u;

type PaymentBindingParseError = Readonly<{
  code: "payment_binding_invalid";
  field: string;
}>;

type PaymentBindingParseResult<TValue> =
  | Readonly<{ ok: true; value: TValue }>
  | Readonly<{ ok: false; error: PaymentBindingParseError }>;

type CommercePayerField = keyof CommerceBuyerPayerV1;

const FULL_NAME: readonly CommercePayerField[] = [
  "familyName",
  "givenName",
  "familyNameKana",
  "givenNameKana",
  "email",
  "phone",
];

/**
 * What the provider needs from the buyer before it starts each method
 * (Plan 98): the engine refuses a start without it, and a storefront asks
 * for it.
 */
export const COMMERCE_PAYER_FIELDS: Readonly<
  Record<CommercePaymentMethodV1, readonly CommercePayerField[]>
> = {
  card: [],
  konbini: ["konbiniStore", "email"],
  bank_transfer: FULL_NAME,
  pay_easy: FULL_NAME,
  paypay: [],
  rakuten_pay: [],
  merpay: [],
  au_pay: [],
  d_barai: [],
  paidy: ["familyName", "givenName", "email"],
};

/** The first payer field that a method needs and the buyer did not give. */
export function missingPayerField(
  method: CommercePaymentMethodV1,
  payer: CommerceBuyerPayerV1 | undefined,
): CommercePayerField | undefined {
  return COMMERCE_PAYER_FIELDS[method].find(
    (field) => payer?.[field] === undefined || payer[field].trim() === "",
  );
}

export function isOnlinePaymentBinding(
  binding: CheckoutPaymentProviderBinding,
): binding is OnlinePaymentBinding {
  return binding.provider.endsWith("_online");
}

export function parseOnlinePaymentBinding(
  raw: unknown,
): PaymentBindingParseResult<OnlinePaymentBinding> {
  if (!isRecord(raw)) return invalidBinding("binding");
  const provider = readText(raw.provider, "binding.provider");
  if (!provider.ok) return provider;
  const account = parsePaymentProviderAccountBinding(raw.account);
  if (!account.ok) return account;
  switch (provider.value) {
    case "stripe_online": {
      if (!hasExactKeys(raw, ["provider", "account", "collection"])) {
        return invalidBinding("binding");
      }
      const collection = readEnum(raw.collection, "binding.collection", [
        "embedded_tokenization",
        "hosted_redirect",
      ]);
      return collection.ok
        ? {
            ok: true,
            value: {
              provider: provider.value,
              account: account.value,
              collection: collection.value,
            },
          }
        : collection;
    }
    case "gmo_pg_online": {
      if (!hasExactKeys(raw, ["provider", "account", "collection"])) {
        return invalidBinding("binding");
      }
      const collection = readEnum(raw.collection, "binding.collection", [
        "embedded_tokenization",
        "hosted_redirect",
      ]);
      return collection.ok
        ? {
            ok: true,
            value: {
              provider: provider.value,
              account: account.value,
              collection: collection.value,
            },
          }
        : collection;
    }
    case "square_online": {
      if (
        !hasExactKeys(raw, [
          "provider",
          "account",
          "applicationId",
          "locationId",
        ])
      ) {
        return invalidBinding("binding");
      }
      const applicationId = readText(
        raw.applicationId,
        "binding.applicationId",
      );
      if (!applicationId.ok) return applicationId;
      const locationId = readText(raw.locationId, "binding.locationId");
      return locationId.ok
        ? {
            ok: true,
            value: {
              provider: provider.value,
              account: account.value,
              applicationId: applicationId.value,
              locationId: locationId.value,
            },
          }
        : locationId;
    }
    case "komoju_online": {
      if (!hasExactKeys(raw, ["provider", "account", "methods"])) {
        return invalidBinding("binding");
      }
      const methods = readPaymentMethods(raw.methods);
      return methods.ok
        ? {
            ok: true,
            value: {
              provider: provider.value,
              account: account.value,
              methods: methods.value,
            },
          }
        : methods;
    }
    default:
      return invalidBinding("binding.provider");
  }
}

/** A non-empty list of distinct online methods (Plan 98). */
export function readPaymentMethods(
  raw: unknown,
  field = "binding.methods",
): PaymentBindingParseResult<CommercePaymentMethodV1[]> {
  if (!Array.isArray(raw) || raw.length === 0) return invalidBinding(field);
  const methods: CommercePaymentMethodV1[] = [];
  for (const item of raw) {
    const method = readEnum(item, field, COMMERCE_PAYMENT_METHODS);
    if (!method.ok || methods.includes(method.value))
      return invalidBinding(field);
    methods.push(method.value);
  }
  return { ok: true, value: methods };
}

/** The methods that a binding takes: a Stripe or Square card, or KOMOJU's list. */
export function paymentBindingMethods(
  binding: OnlinePaymentBinding,
): readonly CommercePaymentMethodV1[] {
  return binding.provider === "komoju_online" ? binding.methods : ["card"];
}

export function parseInPersonPaymentBinding(
  raw: unknown,
): PaymentBindingParseResult<InPersonPaymentBinding> {
  if (!isRecord(raw)) return invalidBinding("binding");
  const provider = readText(raw.provider, "binding.provider");
  if (!provider.ok) return provider;
  const account = parsePaymentProviderAccountBinding(raw.account);
  if (!account.ok) return account;
  const locationId = readText(raw.locationId, "binding.locationId");
  if (!locationId.ok) return locationId;
  switch (provider.value) {
    case "square_terminal": {
      const transport = readEnum(raw.transport, "binding.transport", [
        "server_terminal",
        "client_app_handoff",
      ] satisfies readonly SquareTerminalTransport[]);
      if (!transport.ok) return transport;
      // The Square Point of Sale app takes the payment on whichever iPad is
      // signed in to the location, so the binding names no device.
      if (transport.value === "client_app_handoff") {
        return hasExactKeys(raw, [
          "provider",
          "account",
          "locationId",
          "transport",
        ])
          ? {
              ok: true,
              value: {
                provider: provider.value,
                account: account.value,
                locationId: locationId.value,
                transport: transport.value,
              },
            }
          : invalidBinding("binding");
      }
      if (
        !hasExactKeys(raw, [
          "provider",
          "account",
          "locationId",
          "deviceId",
          "transport",
        ])
      ) {
        return invalidBinding("binding");
      }
      const deviceId = readText(raw.deviceId, "binding.deviceId");
      return deviceId.ok
        ? {
            ok: true,
            value: {
              provider: provider.value,
              account: account.value,
              locationId: locationId.value,
              deviceId: deviceId.value,
              transport: transport.value,
            },
          }
        : deviceId;
    }
    case "gmo_stera": {
      if (
        !hasExactKeys(raw, [
          "provider",
          "account",
          "locationId",
          "gatewayId",
          "deviceSourceKey",
          "transport",
        ])
      ) {
        return invalidBinding("binding");
      }
      const gatewayId = readText(raw.gatewayId, "binding.gatewayId");
      if (!gatewayId.ok) return gatewayId;
      const deviceSourceKey = readText(
        raw.deviceSourceKey,
        "binding.deviceSourceKey",
      );
      if (!deviceSourceKey.ok) return deviceSourceKey;
      const transport = readEnum(raw.transport, "binding.transport", [
        "lan_gateway",
      ] satisfies readonly GmoSteraTransport[]);
      return transport.ok
        ? {
            ok: true,
            value: {
              provider: provider.value,
              account: account.value,
              locationId: locationId.value,
              gatewayId: gatewayId.value,
              deviceSourceKey: deviceSourceKey.value,
              transport: transport.value,
            },
          }
        : transport;
    }
    default:
      return invalidBinding("binding.provider");
  }
}

export function parsePaymentProviderAccountBinding(
  raw: unknown,
): PaymentBindingParseResult<PaymentProviderAccountBinding> {
  if (!isRecord(raw)) return invalidBinding("binding.account");
  if (
    !hasExactKeys(raw, [
      "integrationAccountId",
      "providerAccountId",
      "environment",
      "capabilityRevision",
      "country",
      "currency",
    ])
  )
    return invalidBinding("binding.account");
  const integrationAccountId = readText(
    raw.integrationAccountId,
    "binding.account.integrationAccountId",
  );
  if (!integrationAccountId.ok) return integrationAccountId;
  const providerAccountId = readText(
    raw.providerAccountId,
    "binding.account.providerAccountId",
  );
  if (!providerAccountId.ok) return providerAccountId;
  const environment = readEnum(raw.environment, "binding.account.environment", [
    "development",
    "production",
  ] satisfies readonly PaymentEnvironment[]);
  if (!environment.ok) return environment;
  if (
    !Number.isSafeInteger(raw.capabilityRevision) ||
    Number(raw.capabilityRevision) <= 0
  ) {
    return invalidBinding("binding.account.capabilityRevision");
  }
  if (typeof raw.country !== "string" || !COUNTRY_PATTERN.test(raw.country)) {
    return invalidBinding("binding.account.country");
  }
  if (
    typeof raw.currency !== "string" ||
    !CURRENCY_PATTERN.test(raw.currency)
  ) {
    return invalidBinding("binding.account.currency");
  }
  return {
    ok: true,
    value: {
      integrationAccountId: integrationAccountId.value,
      providerAccountId: providerAccountId.value,
      environment: environment.value,
      capabilityRevision: Number(raw.capabilityRevision),
      country: raw.country,
      currency: raw.currency,
    },
  };
}

function readText(
  raw: unknown,
  field: string,
): PaymentBindingParseResult<string> {
  return typeof raw === "string" &&
    raw.length > 0 &&
    raw.length <= IDENTITY_MAX_LENGTH &&
    raw.trim() === raw
    ? { ok: true, value: raw }
    : invalidBinding(field);
}

function readEnum<const TValue extends string>(
  raw: unknown,
  field: string,
  values: readonly TValue[],
): PaymentBindingParseResult<TValue> {
  if (typeof raw !== "string") return invalidBinding(field);
  for (const value of values) {
    if (raw === value) return { ok: true, value };
  }
  return invalidBinding(field);
}

function invalidBinding(field: string): PaymentBindingParseResult<never> {
  return { ok: false, error: { code: "payment_binding_invalid", field } };
}
