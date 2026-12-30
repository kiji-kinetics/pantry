// Shared harness for Commerce journeys: the real HTTP API and SQLite store,
// seeded by seed-local-commerce.ts at a fixed clock, with the deterministic
// payment gateway as the only provider fake. Staff use the admin client and
// buyers the storefront client, both through the HTTP API.
import type { OnlinePaymentBinding } from "@kiji-kinetics/commerce-contracts";
import type {
  GiftOption,
  OrderDetails,
} from "@kiji-kinetics/commerce-contracts/records/order-details";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  type KeyObject,
} from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
  CommerceStorefrontClient,
  DEFAULT_CHECKOUT_DESIGN,
  type CommerceApiScope,
  type CommerceBuyerCartLineV1,
  type CommerceClientResult,
  type CommerceMutationErrorV1,
  type CommerceMutationResultV1,
  type CommerceVariantV1,
} from "@kiji-kinetics/commerce-client";

import { ApiAccess } from "../src/api-access.ts";
import { FeedConsumers } from "../src/feed-consumers.ts";
import { BuyerSessionAuthority } from "../src/buyer-session.ts";
import { CommerceAuthority } from "../src/commerce-authority.ts";
import type { CommerceSigner } from "../src/commerce-authority/contracts.ts";
import { CommerceHttpApi } from "../src/http.ts";
import { EntityPlaneService } from "../src/entity-plane/service.ts";
import {
  createJapanExportShipping,
  createJapanShippingGateway,
} from "../src/plugins/japan-export/index.ts";
import { NodeCommerceDatabase } from "../src/node-database.ts";
import {
  DeterministicPaymentGateway,
  UnavailablePaymentGateway,
} from "../src/payments/provider.ts";
import { BankPayouts } from "../src/payments/bank-payouts.ts";
import {
  KomojuApi,
  KomojuPaymentAccounts,
} from "../src/payments/komoju/komoju-accounts.ts";
import { KomojuPaymentGateway } from "../src/payments/komoju/komoju-payments.ts";
import {
  SquarePaymentAccounts,
  SquarePaymentGateway,
  SquareTerminalGateway,
} from "../src/payments/square/square-payments.ts";
import { SquareApi } from "../src/payments/square/square-api.ts";
import { SquareConnections } from "../src/payments/square/square-connection.ts";
import { CustomerVault } from "../src/plugins/customers/index.ts";
import type {
  NotificationGateway,
  NotificationMessage,
  NotificationSendResult,
} from "../src/notification-gateway.ts";
import type { WebhookSender } from "../src/webhooks.ts";
import type { ArchiveStore } from "../src/archive.ts";
import type { MediaStore } from "../src/plugins/media/index.ts";
import { initializeCommerceSchema } from "../src/schema.ts";
import { postalCodesFromDisk } from "./postal-codes.ts";
import { createShippingAddressValidationService } from "../src/shipping-address-validation.ts";
import {
  LOCAL_COMMERCE_MERCHANT,
  seedLocalCommerce,
} from "../scripts/seed-local-commerce.ts";
import { FIXTURE_NOW } from "../scripts/fixture-miniflare.ts";

export const NOW = FIXTURE_NOW;
export const SERVICE_TOKEN = "catalog_editing_service_token";
export const BASE_URL = "https://commerce.test";
export const STOREFRONT = "storefront_cafe";
export const CHANNEL = "sales_channel_cafe";
export const LOCATION = "location_cafe";
export const PRODUCT = "product_loose_leaf_tea";
/**
 * The seeded café's opening lots expire then, so the alarm's `lot_expiry`
 * pass is the last work that stays due.
 */
export const CAFE_LOTS_EXPIRE = "2036-08-21T00:00:00.000Z";
export const { organisationId, merchantId } = LOCAL_COMMERCE_MERCHANT;

export type Evidence = Record<string, unknown>;

/** Staff actions shared by journeys: unique keys, receipts, the tea setup. */
export class StaffDesk {
  readonly receipts: Evidence[] = [];
  protected readonly admin: CommerceAdminClient;
  protected step = 0;

  protected readonly prefix: string;

  constructor(admin: CommerceAdminClient, prefix: string) {
    this.admin = admin;
    this.prefix = prefix;
  }

  async createTea(): Promise<void> {
    await this.apply(
      this.admin.createInventoryItem({
        ...(await this.base("inventory_item")),
        inventoryItemId: "inventory_tea_tin",
        merchantCode: "TEA-TIN",
        name: "Tea tin",
        baseUnit: "each",
        category: "finished_good",
        tracking: { kind: "aggregate" },
      }),
    );
    const variants = [
      [
        "variant_tea_small_sencha",
        "Small sencha",
        "TEA-S-SENCHA",
        "Small",
        "Sencha",
        1_200,
      ],
      [
        "variant_tea_small_hojicha",
        "Small hojicha",
        "TEA-S-HOJICHA",
        "Small",
        "Hojicha",
        1_200,
      ],
      [
        "variant_tea_large_sencha",
        "Large sencha",
        "TEA-L-SENCHA",
        "Large",
        "Sencha",
        1_800,
      ],
      [
        "variant_tea_large_hojicha",
        "Large hojicha",
        "TEA-L-HOJICHA",
        "Large",
        "Hojicha",
        1_800,
      ],
    ] as const;
    for (const [
      index,
      [id, title, sku, size, leaf, price],
    ] of variants.entries()) {
      const variant = teaVariant(id, title, sku, [
        { name: "Size", value: size },
        { name: "Leaf", value: leaf },
      ]);
      await this.apply(
        this.admin.placeChannelListing({
          ...(await this.base("listing")),
          salesChannelId: CHANNEL,
          catalog:
            index === 0
              ? {
                  kind: "new_product",
                  product: {
                    id: PRODUCT,
                    revision: 1,
                    title: "Loose leaf tea",
                    description: "Leaf tea from Kyoto.",
                    handle: null,
                    productType: "",
                    vendor: "",
                    tags: [],
                    status: "active",
                    occurredAt: NOW,
                  },
                  variant,
                  consumptionPlan: teaPlan(id),
                }
              : {
                  kind: "new_variant",
                  productId: PRODUCT,
                  productRevision: 1,
                  variant,
                  consumptionPlan: teaPlan(id),
                },
          offer: teaOffer(id, price),
        }),
      );
    }
    await this.apply(
      this.admin.openInventoryPosition({
        ...(await this.base("position")),
        inventoryPositionId: "position_tea_tin_cafe",
        inventoryItemId: "inventory_tea_tin",
        inventoryItemRevision: 1,
        locationId: LOCATION,
        locationRevision: 1,
      }),
    );
    await this.apply(
      this.admin.receiveInventory({
        purchase: { kind: "unlinked" },
        ...(await this.base("receipt")),
        receiptId: "receipt_tea_opening_stock",
        receiptLineId: "receipt_line_tea_tins",
        inventoryItemId: "inventory_tea_tin",
        inventoryItemRevision: 1,
        inventoryPositionId: "position_tea_tin_cafe",
        inventoryPositionRevision: 1,
        locationId: LOCATION,
        receivedQuantity: { amount: 40, scale: 0, unit: "each" },
        lot: { kind: "not_tracked" },
        receivedAt: NOW,
      }),
    );
  }

  protected async snapshot() {
    return (await required(this.admin.readSnapshot(merchantId))).resources;
  }

  protected async base(name: string) {
    const snapshot = await required(this.admin.readSnapshot(merchantId));
    return {
      merchantId,
      expectedMerchantRevision: snapshot.merchantRevision,
      idempotencyKey: `${this.prefix}_${name}_${(this.step += 1)}`,
    };
  }

  protected editBase(key: string) {
    this.step += 1;
    return {
      merchantId,
      idempotencyKey: `${this.prefix}_${key}`,
    };
  }

  protected async apply(
    pending: Promise<CommerceClientResult<CommerceMutationResultV1>>,
  ): Promise<void> {
    const result = await this.edit(pending);
    if (result.outcome !== "applied")
      throw new Error(`Staff setup did not apply: ${JSON.stringify(result)}`);
  }

  protected async edit(
    pending: Promise<CommerceClientResult<CommerceMutationResultV1>>,
  ): Promise<CommerceMutationResultV1> {
    const result = await pending;
    const value = result.ok
      ? result.value
      : result.error.kind === "rejected"
        ? { outcome: "rejected" as const, error: result.error.error }
        : undefined;
    if (value === undefined)
      throw new Error(result.ok ? "" : result.error.message);
    this.receipts.push(
      value.outcome === "rejected"
        ? { outcome: "rejected", code: value.error.code }
        : {
            outcome: value.outcome,
            commandKind: value.receipt.commandKind,
            resource: value.receipt.resource,
            merchantRevision: value.receipt.merchantRevision,
          },
    );
    return value;
  }
}

export class Buyer {
  readonly #client: CommerceStorefrontClient;
  readonly #name: string;
  readonly #token: string;
  readonly #signedIn: boolean;
  #cart: Readonly<{ cartId: string; revision: number }> | undefined;
  /** Discount codes this buyer enters at checkout. */
  discountCodes: readonly string[] = [];
  /** The market this buyer shops in, if not the shop's own currency. */
  marketId: string | undefined;
  /** Gift card codes this buyer enters at checkout. */
  giftCardCodes: readonly string[] = [];
  /** Whether a signed-in buyer pays with store credit. */
  storeCredit = false;
  /** The pickup time this buyer chooses; the lead time applies without one. */
  pickupAt: string | undefined;
  /** The gift that this buyer makes of the order (Plan 190). */
  orderDetails: OrderDetails | undefined;
  /** The order this buyer placed last, with its recovery token. */
  lastPlacement:
    | Readonly<{ orderId: string; checkoutId: string; recoveryToken: string }>
    | undefined;
  #step = 0;

  constructor(
    client: CommerceStorefrontClient,
    name: string,
    token: string,
    signedIn = false,
  ) {
    this.#client = client;
    this.#name = name;
    this.#token = token;
    this.#signedIn = signedIn;
  }

  /** The buyer session's bearer token, for calls the helpers do not make. */
  get token(): string {
    return this.#token;
  }

  /** A buyer session made from a signed-in customer's access token. */
  static async signedIn(
    client: CommerceStorefrontClient,
    name: string,
    customerAccessToken: string,
  ): Promise<Buyer> {
    const session = await required(
      client.createSession(merchantId, STOREFRONT, {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "identified_customer", customerAccessToken },
      }),
    );
    return new Buyer(client, name, session.token, true);
  }

  static async start(
    client: CommerceStorefrontClient,
    name: string,
  ): Promise<Buyer> {
    const session = await required(
      client.createSession(merchantId, STOREFRONT, {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      }),
    );
    return new Buyer(client, name, session.token);
  }

  async tryCart(
    lines: readonly CommerceBuyerCartLineV1[],
  ): Promise<CommerceMutationErrorV1 | undefined> {
    const result = await this.#client.createCart(
      merchantId,
      STOREFRONT,
      this.#token,
      {
        schemaVersion: "commerce.create-buyer-cart.v1",
        idempotencyKey: this.#key("cart"),
        lines,
      },
    );
    return result.ok ? undefined : rejectionOf(result);
  }

  async fillCart(lines: readonly CommerceBuyerCartLineV1[]): Promise<void> {
    const cart =
      this.#cart === undefined
        ? await required(
            this.#client.createCart(merchantId, STOREFRONT, this.#token, {
              schemaVersion: "commerce.create-buyer-cart.v1",
              idempotencyKey: this.#key("cart"),
              lines,
            }),
          )
        : await required(
            this.#client.replaceCart(
              merchantId,
              STOREFRONT,
              this.#cart.cartId,
              this.#token,
              {
                schemaVersion: "commerce.replace-buyer-cart.v1",
                idempotencyKey: this.#key("cart"),
                cartRevision: this.#cart.revision,
                lines,
              },
            ),
          );
    this.#cart = { cartId: cart.cartId, revision: cart.revision };
  }

  async tryCheckout(): Promise<CommerceMutationErrorV1 | undefined> {
    const result = await this.#checkout();
    return result.ok ? undefined : rejectionOf(result);
  }

  /** The quoted checkout, or the refusal of the cart or the checkout. */
  async tryQuote(lines: readonly CommerceBuyerCartLineV1[]) {
    const cart = await this.#client.createCart(
      merchantId,
      STOREFRONT,
      this.#token,
      {
        schemaVersion: "commerce.create-buyer-cart.v1",
        idempotencyKey: this.#key("cart"),
        lines,
      },
    );
    if (!cart.ok) return { kind: "refused", error: rejectionOf(cart) } as const;
    this.#cart = { cartId: cart.value.cartId, revision: cart.value.revision };
    const result = await this.#checkout();
    return result.ok
      ? ({ kind: "quoted", checkout: result.value } as const)
      : ({ kind: "refused", error: rejectionOf(result) } as const);
  }

  async quote(lines: readonly CommerceBuyerCartLineV1[]) {
    await this.fillCart(lines);
    return required(this.#checkout());
  }

  async buyCart(): Promise<string> {
    return this.pay(await required(this.#checkout()));
  }

  async buyLines(lines: readonly CommerceBuyerCartLineV1[]): Promise<string> {
    return this.pay(await this.quote(lines));
  }

  /** Starts the payment only, as a buyer who is still on the payment page. */
  async startPayment(checkout: Quoted): Promise<void> {
    const session = await required(this.#paymentSession(checkout));
    if (session.state !== "ready")
      throw new Error(`${this.#name} payment is not ready`);
  }

  async tryPay(checkout: Quoted): Promise<CommerceMutationErrorV1 | undefined> {
    const session = await this.#paymentSession(checkout);
    return session.ok ? undefined : rejectionOf(session);
  }

  async refreshAndPay(
    checkout: Quoted,
    lines: readonly CommerceBuyerCartLineV1[],
  ): Promise<string> {
    return this.pay(await this.refresh(checkout, lines));
  }

  /** `pickupAt`: a new pickup time; null: as soon as possible. */
  async refresh(
    checkout: Quoted,
    lines: readonly CommerceBuyerCartLineV1[],
    pickupAt?: string | null,
  ): Promise<Quoted> {
    return required(
      this.#refresh(
        checkout,
        lines,
        pickupAt === undefined ? {} : { pickupAt },
      ),
    );
  }

  /** A refresh that names the codes of the new quote: the quote, or why not. */
  async refreshCodes(
    checkout: Quoted,
    lines: readonly CommerceBuyerCartLineV1[],
    discountCodes: readonly string[],
  ) {
    return this.refreshWith(checkout, lines, { discountCodes });
  }

  /** A refresh that names what changes: the quote, or why not. */
  async refreshWith(
    checkout: Quoted,
    lines: readonly CommerceBuyerCartLineV1[],
    change: QuoteChange,
  ) {
    const refreshed = await this.#refresh(checkout, lines, change);
    return refreshed.ok ? refreshed.value : rejectionOf(refreshed);
  }

  #refresh(
    checkout: Quoted,
    lines: readonly CommerceBuyerCartLineV1[],
    change: QuoteChange,
  ) {
    return this.#client.refreshPickupCheckout(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      this.#token,
      {
        schemaVersion: "commerce.refresh-buyer-pickup-checkout.v1",
        idempotencyKey: this.#key("refresh"),
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        lines,
        ...change,
      },
    );
  }

  async pay(checkout: Quoted): Promise<string> {
    const session = await required(this.#paymentSession(checkout));
    if (session.state !== "ready")
      throw new Error(`${this.#name} payment is not ready`);
    const placed = await required(
      this.#client.reconcilePayment(
        merchantId,
        STOREFRONT,
        checkout.checkoutId,
        this.#token,
        {
          schemaVersion: "commerce.reconcile-buyer-payment.v1",
          idempotencyKey: this.#paymentKey(checkout),
          checkoutRevision: checkout.revision,
          quoteDigest: checkout.quote.quoteDigest,
          confirmation: { kind: "provider_ui_completed" },
        },
      ),
    );
    if (placed.state !== "placed")
      throw new Error(`${this.#name} payment ended ${placed.state}`);
    this.lastPlacement = {
      orderId: placed.orderId,
      checkoutId: placed.checkoutId,
      recoveryToken: placed.orderRecovery.token,
    };
    return placed.orderId;
  }

  #checkout() {
    if (this.#cart === undefined) throw new Error(`${this.#name} has no cart`);
    return this.#client.createPickupCheckout(
      merchantId,
      STOREFRONT,
      this.#token,
      {
        schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
        idempotencyKey: this.#key("checkout"),
        cartId: this.#cart.cartId,
        cartRevision: this.#cart.revision,
        buyer: this.#signedIn
          ? { kind: "identified_customer" }
          : {
              kind: "guest",
              contact: { kind: "email", email: `${this.#name}@example.test` },
            },
        ...(this.discountCodes.length === 0
          ? {}
          : { discountCodes: this.discountCodes }),
        ...(this.marketId === undefined ? {} : { marketId: this.marketId }),
        ...(this.giftCardCodes.length === 0
          ? {}
          : { giftCardCodes: this.giftCardCodes }),
        ...(this.storeCredit ? { storeCredit: true } : {}),
        ...(this.pickupAt === undefined ? {} : { pickupAt: this.pickupAt }),
        ...(this.orderDetails === undefined
          ? {}
          : { orderDetails: this.orderDetails }),
      },
    );
  }

  /** Places a checkout that gift cards and store credit pay in full. */
  async placeStoredValue(checkout: Quoted) {
    return this.#client.placeStoredValueCheckout(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      this.#token,
      {
        schemaVersion: "commerce.place-buyer-stored-value-checkout.v1",
        idempotencyKey: this.#paymentKey(checkout),
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
      },
    );
  }

  #paymentSession(checkout: Quoted) {
    return this.#client.createPaymentSession(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      this.#token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: this.#paymentKey(checkout),
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        returnUrl: `${BASE_URL}/store/cafe`,
      },
    );
  }

  #paymentKey(checkout: Quoted): string {
    return `${this.#name}_payment_${checkout.revision}`;
  }

  #key(name: string): string {
    return `${this.#name}_${name}_${(this.#step += 1)}`;
  }
}

export type Quoted = Awaited<ReturnType<Buyer["quote"]>>;

/** What a refresh can name; a field that it does not name stays. */
type QuoteChange = Readonly<{
  pickupAt?: string | null;
  discountCodes?: readonly string[];
  orderDetails?: OrderDetails | null;
}>;

/** A fake email provider: it only records what Commerce sends. */
export class EmailOutbox implements NotificationGateway {
  readonly sent: NotificationMessage[] = [];

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    this.sent.push(message);
    return { kind: "sent", providerMessageId: `email_${this.sent.length}` };
  }
}

const CUSTOMER_DATA_ROOT = "journey_customer_data_root_secret_32b";

type LabelPurchase = Parameters<
  ReturnType<typeof createJapanShippingGateway>["purchaseLabel"]
>[0];

export async function startBackend(
  options: Readonly<{
    customers?: boolean;
    /** A clock the journey can move; the default stays at NOW. */
    now?: () => string;
    webhooks?: WebhookSender;
    archive?: ArchiveStore;
    /** The storefront's payment account; the default is a card in JPY. */
    paymentBinding?: OnlinePaymentBinding;
    /**
     * Square online inside Commerce: payments of a connected Square
     * location run here, and any other payment fails, as with Platform
     * stopped. `fetch` stands in for Square's API.
     */
    square?: Readonly<{
      fetch?: typeof fetch;
      oauth?: Readonly<{ clientId: string; clientSecret: string }>;
    }>;
    /**
     * KOMOJU inside Commerce: payments of a merchant's own KOMOJU account run
     * here, and any other payment fails, as with Platform stopped. `fetch`
     * stands in for KOMOJU's API.
     */
    komoju?: Readonly<{
      fetch: typeof fetch;
      /**
       * Cards go to the deterministic test gateway, under its own binding,
       * so one checkout can route a card there and konbini to KOMOJU.
       */
      testCard?: boolean;
    }>;
    media?: MediaStore;
    /** Kiji's own pages, which may embed the payment frame of every shop. */
    firstPartyOrigins?: readonly string[];
    /** The Google Maps Embed API key of the platform. */
    shopMapKey?: string;
    /** Records each label that the shop buys from the carrier. */
    labels?: LabelPurchase[];
  }> = {},
) {
  const directory = mkdtempSync(join(tmpdir(), "commerce-catalog-editing-"));
  const database = new NodeCommerceDatabase(
    join(directory, "commerce.sqlite3"),
  );
  initializeCommerceSchema(database, NOW);
  const now = options.now ?? (() => NOW);
  const carrier = createJapanShippingGateway("catalog-editing-carrier-key");
  const squareAccounts =
    options.square === undefined
      ? undefined
      : new SquarePaymentAccounts({
          database,
          connections: new SquareConnections({
            database,
            vault: new CustomerVault(CUSTOMER_DATA_ROOT),
            api: new SquareApi({
              fetch: options.square.fetch ?? globalThis.fetch,
            }),
            ...(options.square.oauth === undefined
              ? {}
              : { oauth: options.square.oauth }),
            now,
          }),
          now,
        });
  const komojuAccounts =
    options.komoju === undefined
      ? undefined
      : new KomojuPaymentAccounts({
          database,
          vault: new CustomerVault(CUSTOMER_DATA_ROOT),
          api: new KomojuApi({ fetch: options.komoju.fetch }),
          now,
        });
  // The Worker's chain: each gateway claims only its own bindings, and the
  // journeys with no provider take the test gateway.
  const endGateway =
    squareAccounts !== undefined ||
    (komojuAccounts !== undefined && options.komoju?.testCard !== true)
      ? new UnavailablePaymentGateway(now)
      : new DeterministicPaymentGateway(now, options.paymentBinding);
  const providerGateway =
    squareAccounts === undefined
      ? endGateway
      : new SquarePaymentGateway({
          accounts: squareAccounts,
          database,
          fallback: endGateway,
          now,
        });
  const authority = new CommerceAuthority({
    ...(options.shopMapKey === undefined
      ? {}
      : { shopMapKey: options.shopMapKey }),
    database,
    signer: new JourneySigner(),
    paymentGateway:
      komojuAccounts === undefined
        ? providerGateway
        : new KomojuPaymentGateway({
            accounts: komojuAccounts,
            database,
            fallback: providerGateway,
            now,
          }),
    ...(squareAccounts === undefined
      ? {}
      : {
          inPersonCollectionGateway: new SquareTerminalGateway({
            accounts: squareAccounts,
            database,
            now,
          }),
        }),
    now,
    shippingGateway: {
      ...carrier,
      purchaseLabel: (label) => {
        options.labels?.push(label);
        return carrier.purchaseLabel(label);
      },
    },
    shipping: createJapanExportShipping("catalog-editing-carrier-key"),
    ...(options.customers === true
      ? { customerDataRoot: CUSTOMER_DATA_ROOT }
      : {}),
  });
  const emails = new EmailOutbox();
  let sessions = 0;
  const access = new ApiAccess({ database, operatorToken: SERVICE_TOKEN, now });
  const api = new CommerceHttpApi({
    now,
    authority,
    entityPlane: new EntityPlaneService({
      database,
      signer: new JourneySigner(),
      now,
    }),
    buyerSessions: new BuyerSessionAuthority({
      secret: "catalog_editing_buyer_session_secret",
      now,
      newSessionId: () => `session_catalog_editing_${(sessions += 1)}`,
    }),
    addressValidations: createShippingAddressValidationService(
      database,
      now,
      postalCodesFromDisk,
    ),
    postalCodes: postalCodesFromDisk,
    serviceToken: SERVICE_TOKEN,
    access,
    feedConsumers: new FeedConsumers({ database, now }),
    ...(squareAccounts === undefined ? {} : { squareAccounts }),
    ...(komojuAccounts === undefined ? {} : { komojuAccounts }),
    bankPayouts: new BankPayouts({
      database,
      ...(squareAccounts === undefined ? {} : { square: squareAccounts }),
      now,
    }),
    ...(options.customers === true ? { notifications: emails } : {}),
    ...(options.webhooks === undefined ? {} : { webhooks: options.webhooks }),
    ...(options.archive === undefined ? {} : { archive: options.archive }),
    ...(options.media === undefined ? {} : { media: options.media }),
    ...(options.firstPartyOrigins === undefined
      ? {}
      : { firstPartyOrigins: options.firstPartyOrigins }),
  });
  // The Worker sends queued email after each response; so does this fetch.
  const databasePath = join(directory, "commerce.sqlite3");
  const fetch: typeof api.fetch = async (input, init) => {
    const response = await api.handle(new Request(input, init));
    await api.deliverNotifications();
    await api.deliverWebhooks();
    return response;
  };
  const admin = new CommerceAdminClient({
    baseUrl: BASE_URL,
    serviceToken: SERVICE_TOKEN,
    fetch,
  });
  const buyer = new CommerceStorefrontClient({
    baseUrl: BASE_URL,
    fetch,
  });
  await seedLocalCommerce(admin, buyer);
  return {
    admin,
    buyer,
    /** Raw HTTP, for what a browser fetches without a client (images). */
    fetch,
    emails,
    database,
    databasePath,
    /** What the Worker's alarm does: post the webhooks that are due. */
    dispatchWebhooks: () => api.deliverWebhooks(),
    /** What the Worker's alarm does: read due pending refunds again. */
    reconcileRefunds: () => api.reconcileRefunds(),
    /** What the Worker's alarm does: refunds again, and lapsed holds. */
    runDueWork: () => api.runDueWork(),
    close: () => {
      authority.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

/** The pickup times that a new buyer session is offered (Plan 104). */
export async function pickupTimes(buyer: CommerceStorefrontClient) {
  const session = await required(
    buyer.createSession(merchantId, STOREFRONT, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  return required(buyer.readPickupTimes(merchantId, STOREFRONT, session.token));
}

export async function catalogFor(client: CommerceStorefrontClient) {
  const session = await required(
    client.createSession(merchantId, STOREFRONT, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  return required(client.readCatalog(merchantId, STOREFRONT, session.token));
}

export type CafeMenuValidity = Parameters<
  CommerceAdminClient["publishMenu"]
>[0]["menu"]["validity"];

/** Publishes the café menu again, with other serving hours. */
export async function republishCafeMenu(
  admin: CommerceAdminClient,
  idempotencyKey: string,
  validity: CafeMenuValidity,
) {
  const snapshot = await required(admin.readStockSnapshot(merchantId));
  const menu = snapshot.foodService.resources.menus
    .filter((candidate) => candidate.menuId === "menu_cafe_main")
    .sort((left, right) => right.revision - left.revision)[0];
  if (menu === undefined) throw new Error("The café has no menu");
  return required(
    admin.publishMenu({
      merchantId,
      expectedMerchantRevision: snapshot.commerce.merchantRevision,
      idempotencyKey,
      expectedMenuRevision: menu.revision,
      menu: {
        menuId: menu.menuId,
        name: menu.name,
        salesChannelId: menu.salesChannelId,
        scope: menu.scope,
        validity,
        sections: menu.sections.map((section) => ({
          sectionId: section.sectionId,
          name: section.name,
          position: section.position,
        })),
        entries: menu.entries.map((entry) => ({
          menuEntryId: entry.menuEntryId,
          sectionId: entry.sectionId,
          offerId: entry.offerId,
          offerRevision: entry.offerRevision,
          consumptionPlanId: entry.consumptionPlanId,
          consumptionPlanRevision: entry.consumptionPlanRevision,
          modifierGroupRevisions: [...entry.modifierGroupRevisions],
        })),
      },
    }),
  );
}

export function teaListings(catalog: Awaited<ReturnType<typeof catalogFor>>) {
  return catalog.listings
    .filter((listing) => listing.productId === PRODUCT)
    .sort((left, right) => left.variantId.localeCompare(right.variantId));
}

export function latteEntry(catalog: Awaited<ReturnType<typeof catalogFor>>) {
  return catalog.menus
    .find((menu) => menu.menuId === "menu_cafe_main")
    ?.entries.find((entry) => entry.menuEntryId === "menu_entry_sesame_latte");
}

export function teaVariant(
  id: string,
  title: string,
  sku: string,
  options: CommerceVariantV1["options"],
): CommerceVariantV1 {
  return {
    id,
    revision: 1,
    productId: PRODUCT,
    sku,
    title,
    options,
    media: [],
    barcode: null,
    status: "active",
    occurredAt: NOW,
  };
}

export function teaPlan(variantId: string) {
  return {
    consumptionPlanId: `plan_${variantId}`,
    variantId,
    revision: 1,
    scope: { kind: "location" as const, locationId: LOCATION },
    mode: {
      kind: "direct" as const,
      components: [
        {
          inventoryItemId: "inventory_tea_tin",
          quantity: { amount: 1, scale: 0, unit: "each" as const },
        },
      ],
      commitOn: "fulfillment_completed" as const,
    },
    lifecycle: "active" as const,
  };
}

export function teaOffer(variantId: string, priceMinor: number) {
  return {
    id: variantId.replace("variant_", "offer_"),
    revision: 1,
    variantId,
    salesChannelId: CHANNEL,
    price: jpy(priceMinor),
    compareAtPrice: null,
    availability: { state: "available" as const },
    lifecycle: { state: "listed" as const, listedAt: NOW },
    occurredAt: NOW,
  };
}

export function catalogLine(variantId: string): CommerceBuyerCartLineV1 {
  return { kind: "catalog", variantId, quantity: 1 };
}

export function jpy(amountMinor: number) {
  return { amountMinor, currency: "JPY" };
}

export function usd(amountMinor: number) {
  return { amountMinor, currency: "USD" };
}

export function rejectedWith(error: Partial<CommerceMutationErrorV1>) {
  return { outcome: "rejected", error };
}

export function rejectionOf(
  result: CommerceClientResult<unknown>,
): CommerceMutationErrorV1 | undefined {
  if (result.ok) return undefined;
  if (result.error.kind === "rejected") return result.error.error;
  throw new Error(result.error.message);
}

export async function required<T>(
  pending: Promise<CommerceClientResult<T>>,
): Promise<T> {
  const result = await pending;
  if (!result.ok)
    throw new Error(
      result.error.kind === "rejected"
        ? JSON.stringify(result.error.error)
        : result.error.message,
    );
  return result.value;
}

/** The token of an app that the operator installs on the café. */
export async function installApp(
  admin: CommerceAdminClient,
  appId: string,
  scopes: readonly CommerceApiScope[],
): Promise<string> {
  const installed = await required(
    admin.installApp(merchantId, appId, {
      scopes,
      externalReference: organisationId,
    }),
  );
  return installed.token;
}

/**
 * The owner publishes a checkout design that offers `gift`, and makes it the
 * live design of the storefront. A buyer session from before it ends.
 */
export async function offerGift(
  admin: CommerceAdminClient,
  storefrontId: string,
  gift: GiftOption,
): Promise<void> {
  const { profile } = await required(
    admin.readActiveCheckoutProfile(merchantId, storefrontId),
  );
  const { presentationPolicy } = profile.configuration;
  const checkoutProfileId = `checkout_profile_${storefrontId}_gift_${gift}`;
  const draft = await required(
    admin.createCheckoutProfileDraft({
      schemaVersion: "commerce.create-checkout-profile-draft.v1",
      merchantId,
      checkoutProfileId,
      name: `Gift ${gift}`,
      configuration: {
        ...profile.configuration,
        presentationPolicy: {
          ...presentationPolicy,
          design: {
            ...(presentationPolicy.design ?? DEFAULT_CHECKOUT_DESIGN),
            gift,
          },
        },
      },
      createdAt: NOW,
    }),
  );
  const published = await required(
    admin.publishCheckoutProfile({
      schemaVersion: "commerce.publish-checkout-profile.v1",
      merchantId,
      checkoutProfileId,
      expectedRevision: draft.revision,
      publishedAt: NOW,
      publishedBy: "staff_owner",
    }),
  );
  await required(
    admin.activateCheckoutProfile({
      schemaVersion: "commerce.activate-checkout-profile.v1",
      merchantId,
      storefrontId,
      checkoutProfileId,
      checkoutProfileRevision: published.revision,
      activatedAt: NOW,
      activatedBy: "staff_owner",
    }),
  );
}

/**
 * The attributes of each order whose name matches, as the Orders page reads
 * them from the entity plane.
 */
export async function orderAttributes(
  fetcher: typeof fetch,
  names: RegExp,
): Promise<Record<string, Record<string, string | boolean>>> {
  const graph = new CommerceEntityPlaneClient({
    baseUrl: BASE_URL,
    serviceToken: SERVICE_TOKEN,
    fetch: fetcher,
  });
  const result = await graph.query(merchantId, {
    kind: "entity_type_page",
    entityTypeId: { origin: "system", typeId: "order" },
    filter: { kind: "all" },
    sorts: [],
    pagination: { limit: 20, cursor: null },
    traversal: { maxDepth: 0, resultLimit: 20 },
  });
  if (!result.ok) throw new Error(result.error.message);
  return Object.fromEntries(
    result.value.entities.map((order) => [
      order.reference.entityId,
      Object.fromEntries(
        order.attributes.flatMap(({ attributeId, value }) =>
          names.test(attributeId) &&
          (value.kind === "date" ||
            value.kind === "short_text" ||
            value.kind === "boolean")
            ? [[attributeId, value.value]]
            : [],
        ),
      ),
    ]),
  );
}

export function writeEvidence(
  variable: string,
  name: string,
  evidence: Evidence,
): void {
  const root = process.env[variable];
  if (root === undefined) return;
  mkdirSync(root, { recursive: true });
  const body = `${JSON.stringify(evidence, null, 2)}\n`;
  writeFileSync(join(root, `${name}.json`), body);
  writeFileSync(
    join(root, `${name}.sha256`),
    `${createHash("sha256").update(body).digest("hex")}\n`,
  );
}

export function journeySigningKey(keyId: string): Buffer {
  return Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"),
    createHash("sha256").update(keyId).digest(),
  ]);
}

/** A fixed Ed25519 key, so receipts and signatures repeat. */
export class JourneySigner implements CommerceSigner {
  readonly keyId = "key_catalog_editing";
  readonly publicKeyB64: string;
  readonly #privateKey: KeyObject;

  constructor() {
    this.#privateKey = createPrivateKey({
      key: journeySigningKey(this.keyId),
      format: "der",
      type: "pkcs8",
    });
    this.publicKeyB64 = String(
      createPublicKey(this.#privateKey).export({ format: "jwk" }).x,
    );
  }

  sign(payload: Uint8Array): string {
    return sign(null, payload, this.#privateKey).toString("base64url");
  }
}
