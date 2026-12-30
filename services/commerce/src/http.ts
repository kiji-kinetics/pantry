import { commandActor } from "./command-actor.ts";
import type { CommerceFetch } from "@kiji-kinetics/commerce-client";
import { CommerceAuthority } from "./commerce-authority.ts";
import type { NotificationGateway } from "./notification-gateway.ts";
import type { WebhookSender } from "./webhooks.ts";
import type { ArchiveStore } from "./archive.ts";
import type { MediaStore } from "./plugins/media/index.ts";
import { isBuyerRoute, matchRoute } from "./http-routes.ts";
import { BuyerSessionAuthority } from "./buyer-session.ts";
import type { BuyerAccountGateway } from "./buyer-account.ts";
import { ShippingAddressValidationService } from "./shipping-address-validation.ts";
import type { PostalCodeReader } from "@kiji-kinetics/checkout/postal-codes";
import { EntityPlaneService } from "./entity-plane/service.ts";
import type { ApiAccess } from "./api-access.ts";
import type { BankPayouts } from "./payments/bank-payouts.ts";
import type { SquarePaymentAccounts } from "./payments/square/square-payments.ts";
import type { KomojuPaymentAccounts } from "./payments/komoju/komoju-accounts.ts";
import type { FeedConsumers } from "./feed-consumers.ts";
import type { ShopNameRegistry } from "./shop-names.ts";
import {
  admitAdminRequest,
  commandRequest,
  pausedPlugin,
} from "./http/admission.ts";
import type { HttpRouteContext } from "./http/context.ts";
import { buyerPreflight, fromAllowedSite } from "./http/buyer-origin.ts";
import { requireToken } from "./http/request-body.ts";
import { jsonResponse } from "./http/responses.ts";
import { customerBuyerAccountGateway } from "./http/routes/buyer-account.ts";
import { handleBuyerRoute } from "./http/routes/buyer.ts";
import { handleServiceRoute } from "./http/routes/service.ts";

type CommerceHttpApiOptions = Readonly<{
  authority: CommerceAuthority;
  now: () => string;
  buyerSessions: BuyerSessionAuthority;
  addressValidations?: ShippingAddressValidationService;
  postalCodes?: PostalCodeReader;
  serviceToken: string;
  access?: ApiAccess;
  feedConsumers?: FeedConsumers;
  squareAccounts?: SquarePaymentAccounts;
  komojuAccounts?: KomojuPaymentAccounts;
  bankPayouts?: BankPayouts;
  notifications?: NotificationGateway;
  webhooks?: WebhookSender;
  archive?: ArchiveStore;
  media?: MediaStore;
  shopNames?: ShopNameRegistry;
  firstPartyOrigins?: readonly string[];
  entityPlane?: EntityPlaneService;
}>;

export class CommerceHttpApi {
  readonly #authority: CommerceAuthority;
  readonly #now: () => string;
  readonly #buyerSessions: BuyerSessionAuthority;
  readonly #addressValidations: ShippingAddressValidationService | undefined;
  readonly #serviceToken: string;
  readonly #access: ApiAccess | undefined;
  readonly #squareAccounts: SquarePaymentAccounts | undefined;
  readonly #komojuAccounts: KomojuPaymentAccounts | undefined;
  readonly #bankPayouts: BankPayouts | undefined;
  readonly #feedConsumers: FeedConsumers | undefined;
  readonly #buyerAccounts: BuyerAccountGateway;
  readonly #entityPlane: EntityPlaneService | undefined;
  readonly #notifications: NotificationGateway | undefined;
  readonly #webhooks: WebhookSender | undefined;
  readonly #archive: ArchiveStore | undefined;
  readonly #media: MediaStore | undefined;
  readonly #shopNames: ShopNameRegistry | undefined;
  readonly #routes: HttpRouteContext;

  constructor(options: CommerceHttpApiOptions) {
    this.#authority = options.authority;
    this.#now = options.now;
    this.#buyerSessions = options.buyerSessions;
    this.#addressValidations = options.addressValidations;
    this.#serviceToken = requireToken(options.serviceToken);
    this.#access = options.access;
    this.#squareAccounts = options.squareAccounts;
    this.#komojuAccounts = options.komojuAccounts;
    this.#bankPayouts = options.bankPayouts;
    this.#feedConsumers = options.feedConsumers;
    this.#buyerAccounts = customerBuyerAccountGateway(
      options.authority,
      options.buyerSessions,
      options.addressValidations,
    );
    this.#entityPlane = options.entityPlane;
    this.#notifications = options.notifications;
    this.#webhooks = options.webhooks;
    this.#archive = options.archive;
    this.#media = options.media;
    this.#shopNames = options.shopNames;
    this.#routes = {
      authority: this.#authority,
      buyerSessions: this.#buyerSessions,
      addressValidations: this.#addressValidations,
      postalCodes: options.postalCodes,
      serviceToken: this.#serviceToken,
      access: this.#access,
      squareAccounts: this.#squareAccounts,
      komojuAccounts: this.#komojuAccounts,
      bankPayouts: this.#bankPayouts,
      feedConsumers: this.#feedConsumers,
      buyerAccounts: this.#buyerAccounts,
      entityPlane: this.#entityPlane,
      notifications: this.#notifications,
      webhooks: this.#webhooks,
      archive: this.#archive,
      media: this.#media,
      shopNames: this.#shopNames,
      firstPartyOrigins: options.firstPartyOrigins ?? [],
    };
  }

  nextArchiveDueAt(merchantIds: readonly string[]): number | null {
    if (this.#archive === undefined) return null;
    const due = merchantIds
      .map((merchantId) => this.#authority.nextArchiveDueAt(merchantId))
      .filter((time): time is number => time !== null);
    return due.length === 0 ? null : Math.min(...due);
  }

  async runArchive(merchantIds: readonly string[]): Promise<number> {
    if (this.#archive === undefined) return 0;
    let moved = 0;
    for (const merchantId of merchantIds) {
      const run = await this.#authority.runArchive(merchantId, this.#archive);
      moved += run.orders + run.events;
    }
    return moved;
  }

  async deliverWebhooks(): Promise<string | null> {
    if (this.#webhooks === undefined) return null;
    return (await this.#authority.dispatchWebhooks(this.#webhooks))
      .nextAttemptAt;
  }

  async reconcileRefunds(): Promise<string | null> {
    return this.#authority.reconcilePendingRefunds();
  }

  expireLapsedCheckouts(): string | null {
    return this.#authority.expireLapsedCheckouts();
  }

  async runDueWork(): Promise<string | null> {
    const passes: readonly DueWorkPass[] = [
      { name: "refunds_due", run: () => this.reconcileRefunds() },
      {
        name: "terminal_sales_due",
        run: () => this.#authority.reconcilePendingTerminalSales(),
      },
      {
        name: "payment_due",
        run: () => this.#authority.reconcileDuePayments(),
      },
      {
        name: "lapsed_checkouts",
        run: async () => this.expireLapsedCheckouts(),
      },
      {
        name: "lot_expiry",
        run: async () => this.#authority.expireLapsedLots(),
      },
    ];
    const next: string[] = [];
    for (const pass of passes) {
      try {
        const due = await pass.run();
        if (due !== null) next.push(due);
      } catch (error) {
        console.warn(
          "commerce.due_work_pass_failed",
          pass.name,
          error instanceof Error ? error.message : String(error),
        );
        next.push(new Date(Date.parse(this.#now()) + 60_000).toISOString());
      }
    }
    return next.sort()[0] ?? null;
  }

  async deliverNotifications(): Promise<number> {
    return this.#notifications === undefined
      ? 0
      : this.#authority.deliverNotifications(this.#notifications);
  }

  readonly fetch: CommerceFetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init);
    return this.handle(request);
  };

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS")
      return buyerPreflight(this.#routes, request, url.pathname);
    const matched = matchRoute(url.pathname, request.method);
    if (matched === undefined) {
      return jsonResponse(404, { message: "Route not found" });
    }
    const { route, definition } = matched;
    if (isBuyerRoute(route))
      return fromAllowedSite(
        this.#routes,
        request,
        route,
        async () =>
          pausedPlugin(this.#routes, route) ??
          handleBuyerRoute(this.#routes, request, route),
      );
    const admitted = admitAdminRequest(this.#routes, request, route);
    if (admitted instanceof Response) return admitted;
    const paused = pausedPlugin(this.#routes, route);
    if (paused !== undefined) return paused;
    return commandActor.run(admitted, async () => {
      if (definition.command === undefined)
        return handleServiceRoute(this.#routes, request, url, route);
      const command = await commandRequest(
        this.#routes,
        request,
        route,
        definition.command,
      );
      return command instanceof Response
        ? command
        : handleServiceRoute(this.#routes, command, url, route);
    });
  }
}

type DueWorkPass = Readonly<{
  name: string;
  run: () => Promise<string | null>;
}>;
