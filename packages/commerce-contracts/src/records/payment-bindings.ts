import { Type, type Static } from "typebox";
import {
  OpenObject,
  PositiveInteger,
  SafeInteger,
  StrictObject,
} from "@kiji-kinetics/contract-schema";
import { identityTextSchema } from "./commerce-fields.ts";
import { countryCodeTextSchema, currencyCodeTextSchema } from "./fields.ts";
import { integrationAccountIdSchema } from "./identifiers.ts";
import { currencyCodeSchema } from "./money.ts";

const countryCodeSchema = Type.String();

const paymentEnvironmentSchema = Type.Union([
  Type.Literal("development"),
  Type.Literal("production"),
]);
export type PaymentEnvironment = Static<typeof paymentEnvironmentSchema>;

export const paymentProviderAccountBindingSchema = OpenObject({
  integrationAccountId: integrationAccountIdSchema,
  providerAccountId: Type.String(),
  environment: paymentEnvironmentSchema,
  capabilityRevision: SafeInteger,
  country: countryCodeSchema,
  currency: currencyCodeSchema,
});
export type PaymentProviderAccountBinding = Static<
  typeof paymentProviderAccountBindingSchema
>;

const paymentAccountRecordSchema = StrictObject({
  integrationAccountId: identityTextSchema,
  providerAccountId: identityTextSchema,
  environment: paymentEnvironmentSchema,
  capabilityRevision: PositiveInteger,
  country: countryCodeTextSchema,
  currency: currencyCodeTextSchema,
});

const gmoPgOnlineCollectionSchema = Type.Union([
  Type.Literal("embedded_tokenization"),
  Type.Literal("hosted_redirect"),
]);

export const commercePaymentMethodSchema = Type.Union([
  Type.Literal("card"),
  Type.Literal("konbini"),
  Type.Literal("bank_transfer"),
  Type.Literal("pay_easy"),
  Type.Literal("paypay"),
  Type.Literal("rakuten_pay"),
  Type.Literal("merpay"),
  Type.Literal("au_pay"),
  Type.Literal("d_barai"),
  Type.Literal("paidy"),
]);
export type CommercePaymentMethodV1 = Static<
  typeof commercePaymentMethodSchema
>;

export const COMMERCE_PAYMENT_METHODS = [
  "card",
  "konbini",
  "bank_transfer",
  "pay_easy",
  "paypay",
  "rakuten_pay",
  "merpay",
  "au_pay",
  "d_barai",
  "paidy",
] as const satisfies readonly CommercePaymentMethodV1[];
type MissingPaymentMethod = Exclude<
  CommercePaymentMethodV1,
  (typeof COMMERCE_PAYMENT_METHODS)[number]
>;
const allPaymentMethodsListed: [MissingPaymentMethod] extends [never]
  ? true
  : never = true;
void allPaymentMethodsListed;

export const commerceKonbiniStoreSchema = Type.Union([
  Type.Literal("seven_eleven"),
  Type.Literal("lawson"),
  Type.Literal("family_mart"),
  Type.Literal("ministop"),
  Type.Literal("daily_yamazaki"),
  Type.Literal("seicomart"),
]);
export type CommerceKonbiniStoreV1 = Static<typeof commerceKonbiniStoreSchema>;

const komojuMethodsSchema = Type.Array(commercePaymentMethodSchema, {
  minItems: 1,
  maxItems: 10,
  uniqueItems: true,
});

export const onlinePaymentBindingSchema = Type.Union([
  StrictObject({
    provider: Type.Literal("gmo_pg_online"),
    account: paymentAccountRecordSchema,
    collection: gmoPgOnlineCollectionSchema,
  }),
  StrictObject({
    provider: Type.Literal("square_online"),
    account: paymentAccountRecordSchema,
    applicationId: identityTextSchema,
    locationId: identityTextSchema,
  }),
  StrictObject({
    provider: Type.Literal("komoju_online"),
    account: paymentAccountRecordSchema,
    methods: komojuMethodsSchema,
  }),
]);
export type OnlinePaymentBinding = Static<typeof onlinePaymentBindingSchema>;

const squareServerTerminalTransportSchema = Type.Literal("server_terminal");
const squarePosAppTransportSchema = Type.Literal("client_app_handoff");
const squareTerminalTransportSchema = Type.Union([
  squareServerTerminalTransportSchema,
  squarePosAppTransportSchema,
]);
export type SquareTerminalTransport = Static<
  typeof squareTerminalTransportSchema
>;

const gmoSteraTransportSchema = Type.Literal("lan_gateway");
export type GmoSteraTransport = Static<typeof gmoSteraTransportSchema>;

export const inPersonTerminalTransportSchema = Type.Union([
  squareTerminalTransportSchema,
  gmoSteraTransportSchema,
]);
export type InPersonTerminalTransport = Static<
  typeof inPersonTerminalTransportSchema
>;

export const inPersonPaymentBindingSchema = Type.Union([
  StrictObject({
    provider: Type.Literal("square_terminal"),
    account: paymentAccountRecordSchema,
    locationId: identityTextSchema,
    deviceId: identityTextSchema,
    transport: squareServerTerminalTransportSchema,
  }),
  StrictObject({
    provider: Type.Literal("square_terminal"),
    account: paymentAccountRecordSchema,
    locationId: identityTextSchema,
    transport: squarePosAppTransportSchema,
  }),
  StrictObject({
    provider: Type.Literal("gmo_stera"),
    account: paymentAccountRecordSchema,
    locationId: identityTextSchema,
    gatewayId: identityTextSchema,
    deviceSourceKey: identityTextSchema,
    transport: gmoSteraTransportSchema,
  }),
]);
export type InPersonPaymentBinding = Static<
  typeof inPersonPaymentBindingSchema
>;

export const checkoutPaymentProviderBindingSchema = Type.Union([
  onlinePaymentBindingSchema,
  inPersonPaymentBindingSchema,
]);
export type CheckoutPaymentProviderBinding = Static<
  typeof checkoutPaymentProviderBindingSchema
>;

export const inPersonPaymentMethodSchema = Type.Union([
  Type.Literal("card"),
  Type.Literal("felica"),
  Type.Literal("qr_code"),
]);
export type InPersonPaymentMethod = Static<typeof inPersonPaymentMethodSchema>;
