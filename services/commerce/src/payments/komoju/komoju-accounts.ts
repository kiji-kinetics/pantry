// The KOMOJU accounts that merchants connect with their own keys (Plan 98).
// KOMOJU has no platform product and no restricted key, so the merchant's
// secret key reaches its whole KOMOJU account. Commerce keeps it and the
// webhook secret sealed with the merchant key of the customer vault, opens
// them only for a KOMOJU call or a webhook check, and never puts them in an
// answer, a log or an error.
import type { CommerceKomojuPaymentAccountV1 } from "@kiji-kinetics/commerce-contracts/records/api-admin";
import {
  readPaymentMethods,
  type CommercePaymentMethodV1,
  type OnlinePaymentBinding,
} from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";
import type { VariantBy } from "@kiji-kinetics/type-utils";

import { merchantExists, type CommerceDatabase } from "../../database.ts";
import type { CustomerVault } from "../../plugins/customers/index.ts";
import {
  isReference,
  providerRequest,
  type ProviderResponse,
} from "../provider-http.ts";

const KOMOJU_API_ORIGIN = "https://komoju.com/api/v1";
/** The API version that this gateway was written against. */
const KOMOJU_API_VERSION = "2025-01-28";
const DEFAULT_OFFLINE_PAYMENT_DAYS = 3;
const SECRET_FIELD = "komoju.secret_key";
const WEBHOOK_SECRET_FIELD = "komoju.webhook_secret";
const KEY_LIMIT = 255;

export type KomojuOnlineBinding = VariantBy<
  OnlinePaymentBinding,
  "provider",
  "komoju_online"
>;

type KomojuEnvironment = "development" | "production";

/** KOMOJU's REST API, called with one merchant's secret key. */
export class KomojuApi {
  readonly #fetch: typeof fetch;

  constructor(options: Readonly<{ fetch?: typeof fetch }> = {}) {
    this.#fetch = options.fetch ?? fetch.bind(globalThis);
  }

  request(
    secretKey: string,
    method: "GET" | "POST",
    path: string,
    options: Readonly<{ idempotencyKey?: string; json?: unknown }> = {},
  ): Promise<ProviderResponse> {
    const headers = new Headers({
      accept: "application/json",
      authorization: `Basic ${btoa(`${secretKey}:`)}`,
      "x-komoju-api-version": KOMOJU_API_VERSION,
    });
    // KOMOJU keeps an idempotency key for 24 hours.
    if (options.idempotencyKey !== undefined)
      headers.set("x-komoju-idempotency", options.idempotencyKey);
    if (options.json !== undefined)
      headers.set("content-type", "application/json");
    return providerRequest(this.#fetch, `${KOMOJU_API_ORIGIN}${path}`, {
      method,
      headers,
      ...(options.json === undefined
        ? {}
        : { body: JSON.stringify(options.json) }),
    });
  }
}

type KomojuAccountResult<Value> =
  | Readonly<{ kind: "ok"; value: Value }>
  | Readonly<{ kind: "error"; status: 404 | 409 | 422; message: string }>;

type AccountRow = Readonly<{
  paymentProviderBindingId: string;
  environment: KomojuEnvironment;
  publishableKey: string;
  sealedSecretKey: string;
  sealedWebhookSecret: string;
  methodsJson: string;
  offlinePaymentDays: number;
  updatedAt: string;
}>;

/** What the gateway needs to call KOMOJU for one binding. */
export type KomojuCredentials = Readonly<{
  paymentProviderBindingId: string;
  publishableKey: string;
  secretKey: string;
  offlinePaymentDays: number;
}>;

export class KomojuPaymentAccounts {
  readonly #database: CommerceDatabase;
  readonly #vault: CustomerVault;
  readonly #api: KomojuApi;
  readonly #now: () => string;

  constructor(
    options: Readonly<{
      database: CommerceDatabase;
      vault: CustomerVault;
      api: KomojuApi;
      now: () => string;
    }>,
  ) {
    this.#database = options.database;
    this.#vault = options.vault;
    this.#api = options.api;
    this.#now = options.now;
  }

  get api(): KomojuApi {
    return this.#api;
  }

  /** The engine's clock, for the time that a webhook arrived. */
  now(): string {
    return this.#now();
  }

  /**
   * Connects or replaces the KOMOJU account of a payment binding. The keys
   * must be a publishable key and a secret key of the same mode. Nothing is
   * sent to KOMOJU; the first payment proves the keys.
   */
  link(
    merchantId: string,
    body: unknown,
    origin: string,
  ): KomojuAccountResult<CommerceKomojuPaymentAccountV1> {
    const input = parseLink(body);
    if (input.kind === "error") return input;
    if (!merchantExists(this.#database, merchantId))
      return { kind: "error", status: 404, message: "Merchant not found" };
    const owner = this.#database
      .prepare(
        `SELECT payment_provider_binding_id AS bindingId FROM komoju_payment_account
         WHERE merchant_id = ? AND publishable_key = ?`,
      )
      .get<Readonly<{ bindingId: string }>>(merchantId, input.publishableKey);
    if (
      owner !== undefined &&
      owner.bindingId !== input.paymentProviderBindingId
    )
      return {
        kind: "error",
        status: 409,
        message: "This KOMOJU account has another payment binding",
      };
    const now = this.#now();
    this.#database
      .prepare(
        `INSERT INTO komoju_payment_account (
           merchant_id, payment_provider_binding_id, environment, publishable_key,
           sealed_secret_key, sealed_webhook_secret, methods_json,
           offline_payment_days, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (merchant_id, payment_provider_binding_id) DO UPDATE SET
           environment = excluded.environment,
           publishable_key = excluded.publishable_key,
           sealed_secret_key = excluded.sealed_secret_key,
           sealed_webhook_secret = excluded.sealed_webhook_secret,
           methods_json = excluded.methods_json,
           offline_payment_days = excluded.offline_payment_days,
           updated_at = excluded.updated_at`,
      )
      .run(
        merchantId,
        input.paymentProviderBindingId,
        input.environment,
        input.publishableKey,
        this.#vault.sealForMerchant(merchantId, SECRET_FIELD, input.secretKey),
        this.#vault.sealForMerchant(
          merchantId,
          WEBHOOK_SECRET_FIELD,
          input.webhookSecret,
        ),
        JSON.stringify(input.methods),
        input.offlinePaymentDays,
        now,
        now,
      );
    const row = this.#row(merchantId, input.paymentProviderBindingId);
    if (row === undefined) throw new Error("KOMOJU account vanished");
    return { kind: "ok", value: summary(merchantId, row, origin) };
  }

  list(
    merchantId: string,
    origin: string,
  ): readonly CommerceKomojuPaymentAccountV1[] {
    return this.#database
      .prepare(
        `${ACCOUNT_SELECT} WHERE merchant_id = ? ORDER BY payment_provider_binding_id`,
      )
      .all<AccountRow>(merchantId)
      .map((row) => summary(merchantId, row, origin));
  }

  /** The checkout payment binding of a connected account. */
  activeBinding(
    merchantId: string,
    paymentProviderBindingId: string,
  ): KomojuOnlineBinding | null {
    const row = this.#row(merchantId, paymentProviderBindingId);
    return row === undefined ? null : komojuBinding(row);
  }

  /** The keys of the account that a binding names, or none. */
  credentials(
    merchantId: string,
    binding: KomojuOnlineBinding,
  ): KomojuCredentials | undefined {
    const row = this.#database
      .prepare(
        `${ACCOUNT_SELECT} WHERE merchant_id = ? AND publishable_key = ?`,
      )
      .get<AccountRow>(merchantId, binding.account.providerAccountId);
    if (row === undefined) return undefined;
    const secretKey = this.#vault.openForMerchant(
      merchantId,
      SECRET_FIELD,
      row.sealedSecretKey,
    );
    if (typeof secretKey !== "string")
      throw new Error("A sealed KOMOJU key is not text");
    return {
      paymentProviderBindingId: row.paymentProviderBindingId,
      publishableKey: row.publishableKey,
      secretKey,
      offlinePaymentDays: row.offlinePaymentDays,
    };
  }

  /** The secret that signs the webhooks of a binding, or none. */
  webhookSecret(
    merchantId: string,
    paymentProviderBindingId: string,
  ): string | undefined {
    const row = this.#row(merchantId, paymentProviderBindingId);
    if (row === undefined) return undefined;
    const secret = this.#vault.openForMerchant(
      merchantId,
      WEBHOOK_SECRET_FIELD,
      row.sealedWebhookSecret,
    );
    if (typeof secret !== "string")
      throw new Error("A sealed KOMOJU webhook secret is not text");
    return secret;
  }

  /** The binding that a KOMOJU payment of an attempt was made under. */
  bindingOfPayment(
    merchantId: string,
    paymentAttemptId: string,
  ): string | undefined {
    return this.#database
      .prepare(
        `SELECT payment_provider_binding_id AS bindingId FROM komoju_payment
         WHERE merchant_id = ? AND payment_attempt_id = ?`,
      )
      .get<Readonly<{ bindingId: string }>>(merchantId, paymentAttemptId)
      ?.bindingId;
  }

  /**
   * One payment of a binding's KOMOJU account, read with its secret key; none
   * when the binding has no account.
   */
  async readPayment(
    merchantId: string,
    paymentProviderBindingId: string,
    paymentId: string,
  ): Promise<ProviderResponse | undefined> {
    const binding = this.activeBinding(merchantId, paymentProviderBindingId);
    const account =
      binding === null ? undefined : this.credentials(merchantId, binding);
    return account === undefined
      ? undefined
      : this.#api.request(
          account.secretKey,
          "GET",
          `/payments/${encodeURIComponent(paymentId)}`,
        );
  }

  #row(
    merchantId: string,
    paymentProviderBindingId: string,
  ): AccountRow | undefined {
    return this.#database
      .prepare(
        `${ACCOUNT_SELECT} WHERE merchant_id = ? AND payment_provider_binding_id = ?`,
      )
      .get<AccountRow>(merchantId, paymentProviderBindingId);
  }
}

const ACCOUNT_SELECT = `SELECT
  payment_provider_binding_id AS paymentProviderBindingId,
  environment,
  publishable_key AS publishableKey,
  sealed_secret_key AS sealedSecretKey,
  sealed_webhook_secret AS sealedWebhookSecret,
  methods_json AS methodsJson,
  offline_payment_days AS offlinePaymentDays,
  updated_at AS updatedAt
FROM komoju_payment_account`;

type LinkInput = Readonly<{
  kind: "ok";
  paymentProviderBindingId: string;
  environment: KomojuEnvironment;
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
  methods: CommercePaymentMethodV1[];
  offlinePaymentDays: number;
}>;

// Each refusal names the field, never its value.
function parseLink(
  body: unknown,
): LinkInput | Readonly<{ kind: "error"; status: 422; message: string }> {
  const keys = [
    "paymentProviderBindingId",
    "publishableKey",
    "secretKey",
    "webhookSecret",
    "methods",
    "offlinePaymentDays",
  ];
  if (!isRecord(body) || Object.keys(body).some((key) => !keys.includes(key)))
    return invalid(
      "A KOMOJU account needs paymentProviderBindingId, publishableKey, secretKey, webhookSecret and methods",
    );
  if (!isReference(body.paymentProviderBindingId))
    return invalid("paymentProviderBindingId is not a binding id");
  const { publishableKey, secretKey, webhookSecret } = body;
  if (
    !isKeyText(publishableKey) ||
    !isKeyText(secretKey) ||
    !isKeyText(webhookSecret)
  )
    return invalid(
      "publishableKey, secretKey and webhookSecret must be text without spaces",
    );
  if (publishableKey.startsWith("sk_") || secretKey.startsWith("pk_"))
    return invalid(
      "The KOMOJU publishable key and secret key are in the wrong fields",
    );
  if (!publishableKey.startsWith("pk_") || !secretKey.startsWith("sk_"))
    return invalid("publishableKey must start with pk_ and secretKey with sk_");
  const live = publishableKey.includes("_live_");
  if (live !== secretKey.includes("_live_"))
    return invalid(
      "The KOMOJU keys are not of the same mode: one is live and one is test",
    );
  const methods = readPaymentMethods(body.methods, "methods");
  if (!methods.ok)
    return invalid(
      "methods must name each KOMOJU method once: card, konbini, bank_transfer, pay_easy, paypay, rakuten_pay, merpay, au_pay, d_barai or paidy",
    );
  const days = body.offlinePaymentDays ?? DEFAULT_OFFLINE_PAYMENT_DAYS;
  if (
    typeof days !== "number" ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 30
  )
    return invalid("offlinePaymentDays must be a whole number from 1 to 30");
  return {
    kind: "ok",
    paymentProviderBindingId: body.paymentProviderBindingId,
    environment: live ? "production" : "development",
    publishableKey,
    secretKey,
    webhookSecret,
    methods: methods.value,
    offlinePaymentDays: days,
  };
}

function isKeyText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= KEY_LIMIT &&
    /^[\x21-\x7e]+$/u.test(value)
  );
}

function invalid(
  message: string,
): Readonly<{ kind: "error"; status: 422; message: string }> {
  return { kind: "error", status: 422, message };
}

function storedMethods(row: AccountRow): CommercePaymentMethodV1[] {
  const methods = readPaymentMethods(JSON.parse(row.methodsJson));
  if (!methods.ok) throw new Error("Stored KOMOJU methods are not valid");
  return methods.value;
}

function komojuBinding(row: AccountRow): KomojuOnlineBinding {
  return {
    provider: "komoju_online",
    account: {
      integrationAccountId: `commerce_komoju_${row.paymentProviderBindingId}`,
      // KOMOJU names no account id to a merchant's key; the public key
      // names the account and its mode.
      providerAccountId: row.publishableKey,
      environment: row.environment,
      capabilityRevision: 1,
      country: "JP",
      currency: "JPY",
    },
    methods: storedMethods(row),
  };
}

function summary(
  merchantId: string,
  row: AccountRow,
  origin: string,
): CommerceKomojuPaymentAccountV1 {
  return {
    provider: "komoju",
    paymentProviderBindingId: row.paymentProviderBindingId,
    environment: row.environment,
    publishableKey: row.publishableKey,
    methods: storedMethods(row),
    offlinePaymentDays: row.offlinePaymentDays,
    country: "JP",
    currency: "JPY",
    state: "active",
    webhookUrl: `${origin}/v1/providers/komoju/webhooks/${encodeURIComponent(merchantId)}/${encodeURIComponent(row.paymentProviderBindingId)}`,
    updatedAt: row.updatedAt,
  };
}
