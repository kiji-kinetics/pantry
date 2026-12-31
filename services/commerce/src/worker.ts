import {
  createPrivateKey,
  createPublicKey,
  sign as signPayload,
  type KeyObject,
} from "node:crypto";

import { isMerchantId } from "./merchant-id.ts";
import { DurableObject } from "cloudflare:workers";

import { CommerceAuthority } from "./commerce-authority.ts";
import type { CommerceSigner } from "./commerce-authority/contracts.ts";
import { DurableObjectCommerceDatabase } from "./durable-object-database.ts";
import { CommerceHttpApi } from "./http.ts";
import { isBuyerRoute, parseRoute } from "./http-routes.ts";
import {
  createSessionThroughSnapshot,
  readCatalogThroughSnapshot,
} from "./catalog-snapshots.ts";
import { migrateOutboxSignatures } from "./entity-plane/outbox-signing-migration.ts";
import { EntityPlaneService } from "./entity-plane/service.ts";
import { BuyerSessionAuthority } from "./buyer-session.ts";
import {
  UnavailablePaymentGateway,
  type PaymentProvider,
} from "./payments/provider.ts";
import { readCommerceMigrationInventory } from "./migration-inventory.ts";
import { createJapanExportShipping } from "./plugins/japan-export/index.ts";
import { initializeCommerceSchema } from "./schema.ts";
import {
  CHECKOUT_PARENT_HEADER,
  checkoutFrameDocument,
  checkoutOriginRequest,
  komojuThemeStylesheet,
} from "@kiji-kinetics/checkout/frame-origin";
import { createShippingAddressValidationService } from "./shipping-address-validation.ts";
import {
  assetPostalCodes,
  postalCodeRoute,
} from "./http/routes/postal-codes.ts";
import { errorMessage, isNormalizedText, isRecord } from "@kiji-kinetics/std";
import {
  CloudflareEmailGateway,
  type CloudflareEmailBinding,
} from "./notification-gateway.ts";
import { FetchWebhookSender, publicHttpsAddress } from "./webhooks.ts";
import { ApiAccess } from "./api-access.ts";
import { FeedConsumers } from "./feed-consumers.ts";
import {
  SquarePaymentAccounts,
  SquarePaymentGateway,
  SquareTerminalGateway,
} from "./payments/square/square-payments.ts";
import { BankPayouts } from "./payments/bank-payouts.ts";
import {
  KomojuApi,
  KomojuPaymentAccounts,
} from "./payments/komoju/komoju-accounts.ts";
import { KomojuPaymentGateway } from "./payments/komoju/komoju-payments.ts";
import { SquareApi } from "./payments/square/square-api.ts";
import { SquareConnections } from "./payments/square/square-connection.ts";
import { CustomerVault } from "./plugins/customers/index.ts";
import type { CommerceApiScope } from "@kiji-kinetics/commerce-client";
import { R2ArchiveStore, type R2BucketLike } from "./archive.ts";
import { R2MediaStore, type R2MediaBucket } from "./plugins/media/index.ts";
import { SinglePass } from "./single-pass.ts";
import { SYSTEM_SOURCES, type SystemSources } from "./system-sources.ts";
import {
  lookUpShopName,
  merchantShopNameRegistry,
  parseShopNameOwner,
  type ShopNameOwner,
} from "./shop-names.ts";

const SHOP_NAME_OWNER_KEY = "owner";

export class CommerceShopNameDO extends DurableObject {
  async claim(owner: ShopNameOwner): Promise<"claimed" | "taken"> {
    const stored = parseShopNameOwner(
      await this.ctx.storage.get(SHOP_NAME_OWNER_KEY),
    );
    if (
      stored !== undefined &&
      (stored.merchantId !== owner.merchantId ||
        stored.storefrontId !== owner.storefrontId)
    )
      return "taken";
    await this.ctx.storage.put(SHOP_NAME_OWNER_KEY, {
      merchantId: owner.merchantId,
      storefrontId: owner.storefrontId,
      currentName: owner.currentName,
    });
    return "claimed";
  }

  async owner(): Promise<ShopNameOwner | null> {
    return (
      parseShopNameOwner(await this.ctx.storage.get(SHOP_NAME_OWNER_KEY)) ??
      null
    );
  }
}

const ARCHIVE_LAST_RUN_KEY = "archive:last_run_ms";
const CUSTOMER_DATA_ROOT_KEY = "customers:data_root_v1";
const ARCHIVE_INTERVAL_MS = 24 * 60 * 60 * 1_000;
const PASSES_PER_RUN = 10;

export type Env = Readonly<{
  COMMERCE_MERCHANT: DurableObjectNamespace<CommerceMerchantDO>;
  COMMERCE_SHOP_NAME?: DurableObjectNamespace<CommerceShopNameDO>;
  COMMERCE_SERVICE_TOKEN: string;
  COMMERCE_BUYER_SESSION_SECRET: string;
  COMMERCE_SIGNING_KEY_ID: string;
  COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64: string;
  JAPAN_CARRIER_SIGNING_KEY: string;
  SHOP_SITE_ORIGIN?: string;
  CHECKOUT_ORIGIN?: string;
  CHECKOUT_ASSETS?: Readonly<{ fetch(request: Request): Promise<Response> }>;
  KIJI_SITE_ORIGINS?: string;
  NOTIFICATION_EMAIL?: CloudflareEmailBinding;
  NOTIFICATION_FROM?: string;
  BUCKET?: R2BucketLike & R2MediaBucket;
  SQUARE_OAUTH_CLIENT_ID?: string;
  SQUARE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_MAPS_EMBED_KEY?: string;
}>;

export class CommerceMerchantDO extends DurableObject<Env> {
  readonly #database: DurableObjectCommerceDatabase;
  readonly #env: Env;
  readonly #access: ApiAccess;
  #api: Promise<CommerceHttpApi> | undefined;
  readonly #webhookPass = new SinglePass(PASSES_PER_RUN, () => this.#wakeSoon());
  readonly #dueWorkPass = new SinglePass(PASSES_PER_RUN, () => this.#wakeSoon());

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#database = new DurableObjectCommerceDatabase(ctx.storage);
    this.#env = env;
    initializeCommerceSchema(this.#database, this.now());
    this.#access = new ApiAccess({
      database: this.#database,
      operatorToken: env.COMMERCE_SERVICE_TOKEN,
      now: () => this.now(),
    });
  }

  #refused(
    request: Request,
    merchantId: string,
    access: CommerceApiScope | "operator",
  ): Response | undefined {
    const decision = this.#access.authorize(request, merchantId, access);
    return decision.kind === "allowed"
      ? undefined
      : jsonResponse(decision.status, {
          message: "Unauthorized",
          code: decision.code,
        });
  }

  protected now(): string {
    return new Date(this.sources().nowMs()).toISOString();
  }

  protected sources(): SystemSources {
    return SYSTEM_SOURCES;
  }

  protected webhookAddressAllowed(url: string): boolean {
    return publicHttpsAddress(url);
  }

  protected paymentGateways(): Readonly<{
    paymentGateway: PaymentProvider;
  }> {
    return { paymentGateway: new UnavailablePaymentGateway(() => this.now()) };
  }

  async #migrateOutboxSignatures(signer: CommerceSigner): Promise<void> {
    const key = "entity_plane_outbox_signing_migration_v2";
    const stored = await this.ctx.storage.get<unknown>(key);
    if (stored === "complete") return;
    let cursor = typeof stored === "string" ? stored : null;
    while (true) {
      const batch = migrateOutboxSignatures(
        this.#database,
        signer,
        cursor,
        this.now(),
      );
      console.info("commerce.outbox_signing_migration", batch);
      await this.ctx.storage.put(
        key,
        batch.kind === "complete" ? "complete" : batch.afterDeliveryId,
      );
      if (batch.kind === "complete") return;
      cursor = batch.afterDeliveryId;
    }
  }

  async fetch(request: Request): Promise<Response> {
    const commandReceiptLookup = parseCommandReceiptLookup(request);
    if (commandReceiptLookup !== undefined) {
      return this.#readMutationReceipt(request, commandReceiptLookup);
    }
    if (isMigrationInventoryRequest(request)) {
      const merchantId = parseMerchantId(new URL(request.url).pathname);
      if (merchantId === undefined)
        return jsonResponse(404, { message: "Route not found" });
      const refusal = this.#refused(request, merchantId, "operator");
      if (refusal !== undefined) return refusal;
      const inventory = readCommerceMigrationInventory(
        this.#database,
        merchantId,
      );
      return inventory === undefined
        ? jsonResponse(404, { message: "Merchant not found" })
        : jsonResponse(200, inventory);
    }
    const api = await this.#initializedApi();
    const response = await api.handle(request);
    this.ctx.waitUntil(api.deliverNotifications().catch(() => 0));
    this.ctx.waitUntil(this.#webhookPass.run(() => this.#deliverWebhooks(api)));
    this.ctx.waitUntil(this.#dueWorkPass.run(() => this.#runDueWork(api)));
    return response;
  }

  async alarm(): Promise<void> {
    await this.#deliverQueuedWork();
  }

  async #deliverQueuedWork(): Promise<void> {
    try {
      const api = await this.#initializedApi();
      await api.deliverNotifications().catch(() => 0);
      await this.#webhookPass.run(() => this.#deliverWebhooks(api));
      await this.#dueWorkPass.run(() => this.#runDueWork(api));
      await this.#archiveDue(api);
    } catch (error) {
      console.warn("commerce.alarm_delivery_failed", errorMessage(error));
    }
  }

  async #archiveDue(api: CommerceHttpApi): Promise<void> {
    if (this.#env.BUCKET === undefined) return;
    const merchantIds = this.#database
      .prepare("SELECT merchant_id AS merchantId FROM merchant")
      .all<Readonly<{ merchantId: string }>>()
      .map((row) => row.merchantId);
    let due = api.nextArchiveDueAt(merchantIds);
    if (due !== null && due <= this.sources().nowMs()) {
      let last = await this.ctx.storage.get<number>(ARCHIVE_LAST_RUN_KEY);
      if (
        last === undefined ||
        this.sources().nowMs() - last >= ARCHIVE_INTERVAL_MS
      ) {
        try {
          await api.runArchive(merchantIds);
        } catch (error) {
          console.warn("commerce.archive_failed", errorMessage(error));
        }
        last = this.sources().nowMs();
        await this.ctx.storage.put(ARCHIVE_LAST_RUN_KEY, last);
        due = api.nextArchiveDueAt(merchantIds);
      }
      if (due !== null) due = Math.max(due, last + ARCHIVE_INTERVAL_MS);
    }
    if (due !== null) await this.#wakeBy(due);
  }

  async #runDueWork(api: CommerceHttpApi): Promise<void> {
    let next: string | null;
    try {
      next = await api.runDueWork();
    } catch (error) {
      console.warn("commerce.due_work_failed", errorMessage(error));
      return;
    }
    if (next === null) return;
    await this.#wakeBy(
      Math.max(Date.parse(next), this.sources().nowMs() + 60_000),
    );
  }

  async #deliverWebhooks(api: CommerceHttpApi): Promise<void> {
    let next: string | null;
    try {
      next = await api.deliverWebhooks();
    } catch {
      return;
    }
    if (next === null) return;
    await this.#wakeBy(
      Math.max(Date.parse(next), this.sources().nowMs() + 1_000),
    );
  }

  #wakeSoon(): Promise<void> {
    return this.#wakeBy(this.sources().nowMs() + 1_000);
  }

  async #wakeBy(at: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  async #readMutationReceipt(
    request: Request,
    lookup: CommandReceiptLookup,
  ): Promise<Response> {
    const refusal = this.#refused(request, lookup.merchantId, "orders:read");
    if (refusal !== undefined) return refusal;
    const row = this.#database
      .prepare(
        `SELECT receipt_json AS receiptJson
       FROM command_receipt
       WHERE merchant_id = ? AND idempotency_key = ?`,
      )
      .get<{ readonly receiptJson: string }>(
        lookup.merchantId,
        lookup.idempotencyKey,
      );
    if (row === undefined) return jsonResponse(200, null);
    try {
      return jsonResponse(200, JSON.parse(row.receiptJson));
    } catch {
      return jsonResponse(500, {
        message: "Stored command receipt is invalid",
      });
    }
  }

  #initializedApi(): Promise<CommerceHttpApi> {
    if (this.#api === undefined)
      this.#api = this.ctx.blockConcurrencyWhile(this.#createApi.bind(this));
    return this.#api;
  }

  async #customerDataRoot(): Promise<string> {
    const stored = await this.ctx.storage.get<string>(CUSTOMER_DATA_ROOT_KEY);
    if (stored !== undefined) return stored;
    const root = Buffer.from(this.sources().randomBytes(32)).toString(
      "base64url",
    );
    await this.ctx.storage.put(CUSTOMER_DATA_ROOT_KEY, root);
    return root;
  }

  async #createApi(): Promise<CommerceHttpApi> {
    const signer = new Ed25519WorkerSigner(this.#env);
    await this.#migrateOutboxSignatures(signer);
    const now = (): string => this.now();
    const sources = this.sources();
    const shipping = createJapanExportShipping(
      this.#env.JAPAN_CARRIER_SIGNING_KEY,
    );
    const customerDataRoot = await this.#customerDataRoot();
    const squareConnections = new SquareConnections({
      database: this.#database,
      vault: new CustomerVault(customerDataRoot),
      api: new SquareApi({ fetch: sources.fetch }),
      ...(this.#env.SQUARE_OAUTH_CLIENT_ID === undefined ||
      this.#env.SQUARE_OAUTH_CLIENT_SECRET === undefined
        ? {}
        : {
            oauth: {
              clientId: this.#env.SQUARE_OAUTH_CLIENT_ID,
              clientSecret: this.#env.SQUARE_OAUTH_CLIENT_SECRET,
            },
          }),
      now,
    });
    const squareAccounts = new SquarePaymentAccounts({
      database: this.#database,
      connections: squareConnections,
      now,
    });
    const komojuAccounts = new KomojuPaymentAccounts({
      database: this.#database,
      vault: new CustomerVault(customerDataRoot),
      api: new KomojuApi({ fetch: sources.fetch }),
      now,
    });
    const gateways = this.paymentGateways();
    const shopMapKey = this.#env.GOOGLE_MAPS_EMBED_KEY?.trim() ?? "";
    const authority = new CommerceAuthority({
      database: this.#database,
      signer,
      ...gateways,
      paymentGateway: new KomojuPaymentGateway({
        accounts: komojuAccounts,
        database: this.#database,
        fallback: new SquarePaymentGateway({
          accounts: squareAccounts,
          database: this.#database,
          fallback: gateways.paymentGateway,
          now,
        }),
        now,
      }),
      inPersonCollectionGateway: new SquareTerminalGateway({
        accounts: squareAccounts,
        database: this.#database,
        now,
      }),
      now,
      shippingGateway: shipping.gateway,
      customerDataRoot,
      shipping,
      webhookAddressAllowed: (url) => this.webhookAddressAllowed(url),
      ...(shopMapKey === "" ? {} : { shopMapKey }),
    });
    const postalCodes = assetPostalCodes(this.#env.CHECKOUT_ASSETS);
    return new CommerceHttpApi({
      authority,
      now,
      buyerSessions: new BuyerSessionAuthority({
        secret: this.#env.COMMERCE_BUYER_SESSION_SECRET,
        now,
        newSessionId: sources.newId,
      }),
      addressValidations: createShippingAddressValidationService(
        this.#database,
        now,
        postalCodes,
      ),
      ...(postalCodes === undefined ? {} : { postalCodes }),
      serviceToken: this.#env.COMMERCE_SERVICE_TOKEN,
      access: this.#access,
      feedConsumers: new FeedConsumers({ database: this.#database, now }),
      squareAccounts,
      komojuAccounts,
      bankPayouts: new BankPayouts({
        database: this.#database,
        square: squareAccounts,
        now,
      }),
      webhooks: new FetchWebhookSender(sources.fetch),
      ...(this.#env.COMMERCE_SHOP_NAME === undefined
        ? {}
        : {
            shopNames: merchantShopNameRegistry(
              this.ctx.storage,
              this.#env.COMMERCE_SHOP_NAME,
              (event, detail) => console.warn(event, detail),
            ),
          }),
      firstPartyOrigins: (this.#env.KIJI_SITE_ORIGINS ?? "")
        .split(" ")
        .filter((origin) => origin.length > 0),
      ...(this.#env.BUCKET === undefined
        ? {}
        : {
            archive: new R2ArchiveStore(this.#env.BUCKET),
            media: new R2MediaStore(this.#env.BUCKET),
          }),
      ...(this.#env.NOTIFICATION_EMAIL === undefined ||
      this.#env.NOTIFICATION_FROM === undefined
        ? {}
        : {
            notifications: new CloudflareEmailGateway(
              this.#env.NOTIFICATION_EMAIL,
              this.#env.NOTIFICATION_FROM,
            ),
          }),
      entityPlane: new EntityPlaneService({
        database: this.#database,
        now,
        signer,
      }),
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse(200, { ok: true, service: "commerce" });
    }
    const checkoutHost =
      env.CHECKOUT_ORIGIN !== undefined &&
      url.host === new URL(env.CHECKOUT_ORIGIN).host;
    const buyerPreflight =
      request.method === "OPTIONS" && url.pathname.startsWith("/v1/public/");
    if (checkoutHost && !isBuyerRequest(request) && !buyerPreflight)
      return checkoutFrame(request, url, env);
    if (
      !url.pathname.startsWith("/v1/") &&
      request.method === "GET" &&
      env.SHOP_SITE_ORIGIN !== undefined
    ) {
      return Response.redirect(
        `${env.SHOP_SITE_ORIGIN}${url.pathname}${url.search}`,
        301,
      );
    }
    if (
      url.pathname.startsWith("/v1/providers/komoju/webhooks/") &&
      request.method === "POST"
    )
      return komojuWebhook(request, env);
    const shopName = /^\/v1\/public\/shop-names\/([^/]+)$/u.exec(url.pathname);
    if (shopName !== null && request.method === "GET")
      return readShopName(env, shopName[1] ?? "");
    const buyerRoute = parseRoute(url.pathname, request.method);
    if (buyerPreflight || namesASite(request, url))
      return merchantObjectAnswer(request, url, env);
    if (buyerRoute?.kind === "read_postal_code")
      return postalCodeRoute(assetPostalCodes(env.CHECKOUT_ASSETS), buyerRoute);
    if (
      buyerRoute?.kind === "read_buyer_catalog" ||
      buyerRoute?.kind === "search_buyer_catalog" ||
      buyerRoute?.kind === "create_buyer_session"
    ) {
      const options = {
        sessionSecret: env.COMMERCE_BUYER_SESSION_SECRET,
        serviceToken: env.COMMERCE_SERVICE_TOKEN,
        merchantObject: env.COMMERCE_MERCHANT.getByName(
          merchantObjectName(buyerRoute.merchantId),
        ),
      };
      return buyerRoute.kind === "create_buyer_session"
        ? createSessionThroughSnapshot(request, buyerRoute, options)
        : readCatalogThroughSnapshot(request, buyerRoute, options);
    }
    if (
      !isBuyerRequest(request) &&
      (url.pathname.startsWith("/v1/public/") ||
        !request.headers.get("authorization")?.startsWith("Bearer "))
    ) {
      return jsonResponse(401, { message: "Unauthorized" });
    }
    return merchantObjectAnswer(request, url, env);
  },
};

async function merchantObjectAnswer(
  request: Request,
  url: URL,
  env: Pick<Env, "COMMERCE_MERCHANT">,
): Promise<Response> {
  const merchantId = parseMerchantId(url.pathname);
  return merchantId === undefined
    ? jsonResponse(404, { message: "Route not found" })
    : env.COMMERCE_MERCHANT.getByName(merchantObjectName(merchantId)).fetch(
        request,
      );
}

export async function checkoutFrame(
  request: Request,
  url: URL,
  env: Pick<
    Env,
    "COMMERCE_MERCHANT" | "COMMERCE_SERVICE_TOKEN" | "CHECKOUT_ASSETS"
  >,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return jsonResponse(404, { message: "Route not found" });
  const asked = checkoutOriginRequest(url);
  switch (asked.kind) {
    case "script":
      return env.CHECKOUT_ASSETS === undefined
        ? jsonResponse(404, { message: "Route not found" })
        : env.CHECKOUT_ASSETS.fetch(request);
    case "komoju_theme":
      return komojuThemeStylesheet(asked.theme);
    case "document": {
      if (!isMerchantId(asked.merchantId))
        return jsonResponse(404, { message: "Route not found" });
      const read = await env.COMMERCE_MERCHANT.getByName(
        merchantObjectName(asked.merchantId),
      ).fetch(
        new Request(
          `https://commerce.internal/v1/internal/merchants/${encodeURIComponent(asked.merchantId)}/storefronts/${encodeURIComponent(asked.storefrontId)}/frame-ancestors`,
          {
            headers: { authorization: `Bearer ${env.COMMERCE_SERVICE_TOKEN}` },
          },
        ),
      );
      const body: unknown = read.ok ? await read.json() : undefined;
      return isRecord(body) &&
        Array.isArray(body.origins) &&
        body.origins.every((origin) => typeof origin === "string")
        ? checkoutFrameDocument(body.origins)
        : jsonResponse(404, { message: "Route not found" });
    }
    case "other":
      return jsonResponse(404, { message: "Route not found" });
  }
}

function namesASite(request: Request, url: URL): boolean {
  if (!isBuyerRequest(request)) return false;
  if (request.headers.has(CHECKOUT_PARENT_HEADER)) return true;
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  try {
    return new URL(origin).host !== url.host;
  } catch {
    return true;
  }
}

async function readShopName(env: Env, raw: string): Promise<Response> {
  if (env.COMMERCE_SHOP_NAME === undefined)
    return jsonResponse(503, { message: "Shop names are unavailable" });
  let name: string;
  try {
    name = decodeURIComponent(raw);
  } catch {
    return jsonResponse(404, { message: "Shop not found" });
  }
  const found = await lookUpShopName(env.COMMERCE_SHOP_NAME, name);
  if (found === undefined)
    return jsonResponse(404, { message: "Shop not found" });
  const response = jsonResponse(200, found);
  response.headers.set("cache-control", "public, max-age=30");
  return response;
}

class Ed25519WorkerSigner implements CommerceSigner {
  readonly keyId: string;
  readonly publicKeyB64: string;
  readonly #privateKey: KeyObject;

  constructor(env: Env) {
    this.keyId = requireText(
      env.COMMERCE_SIGNING_KEY_ID,
      "COMMERCE_SIGNING_KEY_ID",
    );
    this.#privateKey = createPrivateKey({
      key: Buffer.from(
        requireText(
          env.COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64,
          "COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64",
        ),
        "base64url",
      ),
      format: "der",
      type: "pkcs8",
    });
    const publicJwk = createPublicKey(this.#privateKey).export({
      format: "jwk",
    });
    if (
      publicJwk.kty !== "OKP" ||
      publicJwk.crv !== "Ed25519" ||
      publicJwk.x === undefined
    ) {
      throw new Error("Commerce signing key must be Ed25519");
    }
    this.publicKeyB64 = publicJwk.x;
  }

  sign(payload: Uint8Array): string {
    return signPayload(null, payload, this.#privateKey).toString("base64url");
  }
}

export async function komojuWebhook(
  request: Request,
  env: Pick<Env, "COMMERCE_MERCHANT" | "COMMERCE_SERVICE_TOKEN">,
): Promise<Response> {
  const match = /^\/v1\/providers\/komoju\/webhooks\/([^/]+)\/([^/]+)$/u.exec(
    new URL(request.url).pathname,
  );
  const merchantId = parsePathSegment(match?.[1] ?? "");
  const bindingId = parsePathSegment(match?.[2] ?? "");
  if (
    merchantId === undefined ||
    bindingId === undefined ||
    !isMerchantId(merchantId)
  )
    return jsonResponse(404, { message: "Route not found" });
  const signature = request.headers.get("x-komoju-signature");
  try {
    return await env.COMMERCE_MERCHANT.getByName(
      merchantObjectName(merchantId),
    ).fetch(
      new Request(
        `https://commerce.internal/v1/internal/merchants/${encodeURIComponent(merchantId)}/komoju-webhooks/${encodeURIComponent(bindingId)}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${env.COMMERCE_SERVICE_TOKEN}`,
            ...(signature === null ? {} : { "x-komoju-signature": signature }),
          },
          body: await request.text(),
        },
      ),
    );
  } catch (error) {
    console.warn("commerce.komoju_webhook_failed", errorMessage(error));
    return jsonResponse(500, { message: "Settlement failed" });
  }
}

function merchantObjectName(merchantId: string): string {
  return `${merchantId}:g2`;
}

function parseMerchantId(pathname: string): string | undefined {
  const match = pathname.match(
    /^\/v1\/(?:admin|public|internal)\/merchants\/([^/]+)(?:\/|$)/u,
  );
  if (match?.[1] === undefined) return undefined;
  try {
    const merchantId = decodeURIComponent(match[1]);
    return isMerchantId(merchantId) ? merchantId : undefined;
  } catch {
    return undefined;
  }
}

type CommandReceiptLookup = Readonly<{
  merchantId: string;
  idempotencyKey: string;
}>;

function parseCommandReceiptLookup(
  request: Request,
): CommandReceiptLookup | undefined {
  if (request.method !== "GET") return undefined;
  const match = new URL(request.url).pathname.match(
    /^\/v1\/admin\/merchants\/([^/]+)\/command-receipts\/([^/]+)$/u,
  );
  if (match?.[1] === undefined || match[2] === undefined) return undefined;
  const merchantId = parsePathSegment(match[1]);
  const idempotencyKey = parsePathSegment(match[2]);
  return merchantId === undefined || idempotencyKey === undefined
    ? undefined
    : { merchantId, idempotencyKey };
}

function parsePathSegment(value: string): string | undefined {
  try {
    const decoded = decodeURIComponent(value);
    return decoded.length > 0 &&
      decoded === decoded.trim() &&
      !decoded.includes("/")
      ? decoded
      : undefined;
  } catch {
    return undefined;
  }
}

function isBuyerRequest(request: Request): boolean {
  const route = parseRoute(new URL(request.url).pathname, request.method);
  return route !== undefined && isBuyerRoute(route);
}

function isMigrationInventoryRequest(request: Request): boolean {
  if (request.method !== "GET") return false;
  return /^\/v1\/admin\/merchants\/[^/]+\/migration-inventory$/u.test(
    new URL(request.url).pathname,
  );
}

function requireText(value: string, field: string): string {
  if (!isNormalizedText(value))
    throw new Error(`${field} must be normalized text`);
  return value;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
