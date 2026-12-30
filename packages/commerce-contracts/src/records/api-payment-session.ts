import { Type, type Static } from "typebox";
import { PositiveInteger } from "@kiji-kinetics/contract-schema";
import { boundedTextSchema, utcTimestampSchema } from "./fields.ts";
import {
  commerceMutationErrorV1Schema,
  commerceMutationReceiptV1Schema,
} from "./api-mutations.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";
import { wireMoneySchema } from "./api-common.ts";
import {
  commerceKonbiniStoreSchema,
  commercePaymentMethodSchema,
} from "./payment-bindings.ts";

declare const URL: new (input: string) => {
  protocol: string;
  hostname: string;
};

const text = boundedTextSchema(255);

const timestampSchema = Type.Refine(text, isTimestamp, timestampError);

function isTimestamp(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

function timestampError(): string {
  return "must be a timestamp";
}

const urlSchema = Type.Codec(
  Type.Refine(boundedTextSchema(2048), isPaymentUrl, paymentUrlError),
)
  .Decode(normalizedUrl)
  .Encode(sameText);

function isPaymentUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.hostname === "localhost";
  } catch {
    return false;
  }
}

function paymentUrlError(): string {
  return "must use HTTPS";
}

function normalizedUrl(value: string): string {
  return new URL(value).toString();
}

function sameText(value: string): string {
  return value;
}

const commercePaymentMoneyV1Schema = ReadonlyStrictObject({
  amountMinor: PositiveInteger,
  currency: Type.String({ pattern: "^[A-Z]{3}$" }),
});
export type CommercePaymentMoneyV1 = Static<
  typeof commercePaymentMoneyV1Schema
>;

const commercePaymentClientConfirmationV1Schema = Type.Union([
  ReadonlyStrictObject({ kind: Type.Literal("provider_ui_completed") }),
  ReadonlyStrictObject({
    kind: Type.Literal("square_source_token"),
    sourceToken: boundedTextSchema(512),
  }),
]);
export type CommercePaymentClientConfirmationV1 = Static<
  typeof commercePaymentClientConfirmationV1Schema
>;

const commercePaymentPublicConfigurationV1Schema = Type.Union([
  ReadonlyStrictObject({
    provider: Type.Literal("gmo_pg_online"),
    shopId: text,
  }),
  ReadonlyStrictObject({
    provider: Type.Literal("square_online"),
    applicationId: text,
    locationId: text,
    environment: Type.Union([
      Type.Literal("development"),
      Type.Literal("production"),
    ]),
  }),
  ReadonlyStrictObject({
    provider: Type.Literal("komoju_online"),
    publishableKey: boundedTextSchema(256),
    sessionId: text,
  }),
]);
export type CommercePaymentPublicConfigurationV1 = Static<
  typeof commercePaymentPublicConfigurationV1Schema
>;

const commercePaymentPublicSessionV1Schema = Type.Union([
  ReadonlyStrictObject({
    kind: Type.Literal("embedded_public_session"),
    providerSessionReference: text,
    publicConfiguration: commercePaymentPublicConfigurationV1Schema,
    expiresAt: timestampSchema,
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("hosted_redirect"),
    providerSessionReference: text,
    redirectUrl: urlSchema,
    returnUrl: urlSchema,
    expiresAt: timestampSchema,
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("voucher"),
    providerSessionReference: text,
    payBy: timestampSchema,
    instructionsUrl: Type.Union([urlSchema, Type.Null()]),
    codes: Type.Array(
      ReadonlyStrictObject({
        stores: Type.Array(commerceKonbiniStoreSchema, { maxItems: 6 }),
        paymentCode: Type.Union([text, Type.Null()]),
        confirmationCode: Type.Union([text, Type.Null()]),
      }),
      { maxItems: 6 },
    ),
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("bank_details"),
    providerSessionReference: text,
    payBy: Type.Union([timestampSchema, Type.Null()]),
    instructionsUrl: Type.Union([urlSchema, Type.Null()]),
    bankName: text,
    branchName: text,
    accountType: text,
    accountNumber: text,
    accountHolder: text,
  }),
]);
export type CommercePaymentPublicSessionV1 = Static<
  typeof commercePaymentPublicSessionV1Schema
>;

const commercePaymentSessionResultV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.payment-session-result.v1"),
    kind: Type.Literal("ready"),
    paymentAttemptId: text,
    session: commercePaymentPublicSessionV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.payment-session-result.v1"),
    kind: Type.Literal("unavailable"),
    reason: text,
    retryAfter: timestampSchema,
  }),
]);
export type CommercePaymentSessionResultV1 = Static<
  typeof commercePaymentSessionResultV1Schema
>;

const commerceInPersonCollectionSessionV1Schema = Type.Union([
  ReadonlyStrictObject({
    kind: Type.Literal("server_terminal_checkout"),
    providerCheckoutReference: text,
    deviceId: text,
    expiresAt: timestampSchema,
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("gateway_terminal_checkout"),
    gatewayId: text,
    deviceSourceKey: text,
    expiresAt: timestampSchema,
  }),
  ReadonlyStrictObject({
    kind: Type.Literal("client_app_handoff"),
    app: Type.Literal("square_point_of_sale"),
    clientId: text,
    locationId: text,
    amountMinor: PositiveInteger,
    currency: text,
    tenderTypes: Type.Array(
      Type.Union([Type.Literal("CREDIT_CARD"), Type.Literal("PAYPAY")]),
      { minItems: 1, maxItems: 2 },
    ),
    handoffReference: text,
    note: text,
    expiresAt: timestampSchema,
  }),
]);
export type CommerceInPersonCollectionSessionV1 = Static<
  typeof commerceInPersonCollectionSessionV1Schema
>;

const commerceInPersonCollectionResultV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.in-person-collection-result.v1"),
    kind: Type.Literal("ready"),
    paymentAttemptId: text,
    session: commerceInPersonCollectionSessionV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.in-person-collection-result.v1"),
    kind: Type.Literal("unavailable"),
    reason: text,
    retryAfter: timestampSchema,
  }),
]);
export type CommerceInPersonCollectionResultV1 = Static<
  typeof commerceInPersonCollectionResultV1Schema
>;

const commercePaymentRefundResultV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.payment-refund-result.v1"),
    kind: Type.Literal("refunded"),
    providerRefundReference: text,
    money: commercePaymentMoneyV1Schema,
    refundedAt: timestampSchema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.payment-refund-result.v1"),
    kind: Type.Literal("processing"),
    reconciliationIdentity: text,
    reconcileAfter: timestampSchema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.payment-refund-result.v1"),
    kind: Type.Literal("rejected"),
    reason: boundedTextSchema(512),
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.payment-refund-result.v1"),
    kind: Type.Literal("indeterminate"),
    reconciliationIdentity: text,
    reconcileAfter: timestampSchema,
  }),
]);
export type CommercePaymentRefundResultV1 = Static<
  typeof commercePaymentRefundResultV1Schema
>;

const commerceBuyerPayerV1Schema = ReadonlyStrictObject({
  familyName: Type.Optional(text),
  givenName: Type.Optional(text),
  familyNameKana: Type.Optional(text),
  givenNameKana: Type.Optional(text),
  email: Type.Optional(text),
  phone: Type.Optional(boundedTextSchema(32)),
  konbiniStore: Type.Optional(commerceKonbiniStoreSchema),
});
export type CommerceBuyerPayerV1 = Static<typeof commerceBuyerPayerV1Schema>;

const createCommerceBuyerPaymentSessionV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.create-buyer-payment-session.v1"),
  idempotencyKey: text,
  checkoutRevision: PositiveInteger,
  quoteDigest: text,
  returnUrl: urlSchema,
  method: Type.Optional(commercePaymentMethodSchema),
  payer: Type.Optional(commerceBuyerPayerV1Schema),
});
export type CreateCommerceBuyerPaymentSessionV1 = Static<
  typeof createCommerceBuyerPaymentSessionV1Schema
>;

const reconcileCommerceBuyerPaymentV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.reconcile-buyer-payment.v1"),
  idempotencyKey: text,
  checkoutRevision: PositiveInteger,
  quoteDigest: text,
  confirmation: commercePaymentClientConfirmationV1Schema,
});
export type ReconcileCommerceBuyerPaymentV1 = Static<
  typeof reconcileCommerceBuyerPaymentV1Schema
>;

const commerceBuyerPaymentSessionV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.buyer-payment-session.v1"),
    state: Type.Literal("ready"),
    checkoutId: text,
    checkoutRevision: PositiveInteger,
    paymentAttemptId: text,
    session: commercePaymentPublicSessionV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.buyer-payment-session.v1"),
    state: Type.Literal("unavailable"),
    checkoutId: text,
    retryAfter: timestampSchema,
  }),
]);
export type CommerceBuyerPaymentSessionV1 = Static<
  typeof commerceBuyerPaymentSessionV1Schema
>;

const cancelCommerceBuyerPaymentV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.cancel-buyer-payment.v1"),
  paymentAttemptId: text,
});
export type CancelCommerceBuyerPaymentV1 = Static<
  typeof cancelCommerceBuyerPaymentV1Schema
>;

const commerceBuyerPaymentCancellationV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.buyer-payment-cancellation.v1"),
    state: Type.Union([Type.Literal("cancelled"), Type.Literal("placed")]),
    checkoutId: text,
    paymentAttemptId: text,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.buyer-payment-cancellation.v1"),
    state: Type.Literal("unavailable"),
    checkoutId: text,
    paymentAttemptId: text,
    retryAfter: timestampSchema,
  }),
]);
export type CommerceBuyerPaymentCancellationV1 = Static<
  typeof commerceBuyerPaymentCancellationV1Schema
>;

const checkoutPaymentFields = {
  schemaVersion: Type.Literal("commerce.buyer-checkout-payment.v1"),
  checkoutId: text,
  amountDue: wireMoneySchema,
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: Type.Union([Type.String(), Type.Null()]),
      quantity: PositiveInteger,
      lineTotal: wireMoneySchema,
    }),
  ),
  charges: ImmutableArray(
    ReadonlyStrictObject({
      kind: Type.Union([
        Type.Literal("tax"),
        Type.Literal("shipping"),
        Type.Literal("duty"),
        Type.Literal("stored_value"),
      ]),
      amount: wireMoneySchema,
    }),
  ),
};

const payableCheckoutFields = {
  ...checkoutPaymentFields,
  checkoutRevision: PositiveInteger,
  quoteDigest: text,
  quoteExpiresAt: timestampSchema,
  methods: ImmutableArray(
    ReadonlyStrictObject({
      method: commercePaymentMethodSchema,
      provider: Type.Union([
        Type.Literal("square_online"),
        Type.Literal("komoju_online"),
        Type.Literal("gmo_pg_online"),
      ]),
    }),
  ),
};

const commerceBuyerCheckoutPaymentV1Schema = Type.Union([
  ReadonlyStrictObject({
    ...payableCheckoutFields,
    state: Type.Literal("open"),
  }),
  ReadonlyStrictObject({
    ...payableCheckoutFields,
    state: Type.Literal("paying"),
    paymentAttemptId: text,
    method: commercePaymentMethodSchema,
    received: Type.Boolean(),
  }),
  ReadonlyStrictObject({
    ...checkoutPaymentFields,
    state: Type.Literal("placed"),
    orderId: text,
    placedAt: timestampSchema,
    orderRecovery: ReadonlyStrictObject({
      token: boundedTextSchema(4096),
      expiresAt: timestampSchema,
    }),
  }),
  ReadonlyStrictObject({
    ...checkoutPaymentFields,
    state: Type.Literal("ended"),
    reason: Type.Union([
      Type.Literal("expired"),
      Type.Literal("declined"),
      Type.Literal("payment_received"),
    ]),
  }),
]);
export type CommerceBuyerCheckoutPaymentV1 = Static<
  typeof commerceBuyerCheckoutPaymentV1Schema
>;

const refreshCommerceBuyerPaymentV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.refresh-buyer-payment.v1"),
  paymentAttemptId: text,
});
export type RefreshCommerceBuyerPaymentV1 = Static<
  typeof refreshCommerceBuyerPaymentV1Schema
>;

const commerceBuyerPaymentRefreshV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.buyer-payment-refresh.v1"),
  answer: Type.Union([
    Type.Literal("waiting"),
    Type.Literal("no_payment"),
    Type.Literal("ended"),
    Type.Literal("settled"),
    Type.Literal("unavailable"),
  ]),
  payment: commerceBuyerCheckoutPaymentV1Schema,
});
export type CommerceBuyerPaymentRefreshV1 = Static<
  typeof commerceBuyerPaymentRefreshV1Schema
>;

const commerceInPersonCheckoutPaymentCollectionV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal(
      "commerce.in-person-checkout-payment-collection.v1",
    ),
    outcome: Type.Literal("ready"),
    mutationOutcome: Type.Union([
      Type.Literal("applied"),
      Type.Literal("replayed"),
    ]),
    receipt: commerceMutationReceiptV1Schema,
    paymentAttemptId: text,
    session: commerceInPersonCollectionSessionV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal(
      "commerce.in-person-checkout-payment-collection.v1",
    ),
    outcome: Type.Literal("unavailable"),
    mutationOutcome: Type.Union([
      Type.Literal("applied"),
      Type.Literal("replayed"),
    ]),
    receipt: commerceMutationReceiptV1Schema,
    retryAfter: utcTimestampSchema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal(
      "commerce.in-person-checkout-payment-collection.v1",
    ),
    outcome: Type.Literal("rejected"),
    error: commerceMutationErrorV1Schema,
  }),
]);

export const parseCreateCommerceBuyerPaymentSessionV1 = wireRecordParser(
  createCommerceBuyerPaymentSessionV1Schema,
);
export const parseReconcileCommerceBuyerPaymentV1 = wireRecordParser(
  reconcileCommerceBuyerPaymentV1Schema,
);
export const parseCommerceBuyerPaymentSessionV1 = wireRecordParser(
  commerceBuyerPaymentSessionV1Schema,
);
export const parseCancelCommerceBuyerPaymentV1 = wireRecordParser(
  cancelCommerceBuyerPaymentV1Schema,
);
export const parseCommerceBuyerPaymentCancellationV1 = wireRecordParser(
  commerceBuyerPaymentCancellationV1Schema,
);
export const parseCommerceBuyerCheckoutPaymentV1 = wireRecordParser(
  commerceBuyerCheckoutPaymentV1Schema,
);
export const parseRefreshCommerceBuyerPaymentV1 = wireRecordParser(
  refreshCommerceBuyerPaymentV1Schema,
);
export const parseCommerceBuyerPaymentRefreshV1 = wireRecordParser(
  commerceBuyerPaymentRefreshV1Schema,
);
export const parseCommerceInPersonCheckoutPaymentCollectionV1 =
  wireRecordParser(commerceInPersonCheckoutPaymentCollectionV1Schema);
