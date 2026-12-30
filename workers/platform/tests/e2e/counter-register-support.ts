import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import {
  CommerceAdminClient,
  type CommerceClientResult,
} from "@kiji-kinetics/commerce-client";
import {
  REGISTER_SURFACE,
  REGISTER_VIEW_COMMANDS,
  type CounterRegisterSnapshot,
  type SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { parseVaultHandle } from "@kiji-kinetics/authority/credential-vault/index";
import { createActiveConnectedIntegration } from "@kiji-kinetics/connections/data/integration-account";
import { persistProviderResourceSnapshot } from "@kiji-kinetics/connections/data/provider-resource";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import {
  openRegisterMenuSale,
  recordCounterSaleCash,
  type CounterSaleMutationTransport,
  type CounterSaleOperationTransport,
  type CounterSaleReadTransport,
} from "@kiji-kinetics/area-cafe/ui/features/terminals/counter-sale-api";
import {
  parseCounterSaleOutcome,
  type CounterSale,
} from "@kiji-kinetics/control-api/portal/counter-sale";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  commerceClient,
  commerceHeaders,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  PUBLIC_ORIGIN,
  controlReadHeaders,
} from "./hibernatable-socket-support";
import { organisationDatabase } from "./organisation-database";

/**
 * A café with a published menu and a cash counter, for the Register journeys
 * (Plan 90): an owner, an operator and a viewer, and the commerce fixture's
 * pâtisserie with a cookie and a milk tea with a milk choice.
 */

export const MENU_ID = "menu_cafe_main";
export const COOKIE_ENTRY = "menu_entry_taro_cookie";
export const DRINK_ENTRY = "menu_entry_taro_milk_tea";
export const OAT_MILK_MOD = "modifier_option_oat_milk";

export const REGISTER_BROWSER = "browser-register-operator";
export const REGISTER_SESSION = "register-session-1";

/** Café › Register as the operator's browser sends it with a message. */
export function registerObservation(basket: string): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: REGISTER_SURFACE,
    area: "cafe",
    instance: {
      browserInstanceId: REGISTER_BROWSER,
      surfaceSessionId: REGISTER_SESSION,
      epoch: 0,
    },
    title: "Register",
    path: "/portal/shop/cafe/register",
    record: null,
    capturedAt: Date.now(),
    view: [
      {
        title: "Current basket",
        facts: [{ label: "Lines", value: basket }],
        table: null,
      },
    ],
    state: null,
    commands: [...REGISTER_VIEW_COMMANDS],
    sources: [],
  };
}

export async function setupRegisterShop(tag: string) {
  const owner = await commerceClient(`${tag}-owner-${crypto.randomUUID()}`);
  const staff = await commerceClient(`${tag}-staff-${crypto.randomUUID()}`);
  const viewer = await commerceClient(`${tag}-viewer-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, `Register ${tag}`);
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const db = organisationDatabase(organisationId);
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, `person_${tag}_operator`, "Barista"),
    db
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, 'operator', 'active', ?, NULL)",
      )
      .bind(
        organisationId,
        staff.identity.userId,
        `person_${tag}_operator`,
        now,
      ),
    db
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, `person_${tag}_viewer`, "Viewer"),
    db
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, 'viewer', 'active', ?, NULL)",
      )
      .bind(
        organisationId,
        viewer.identity.userId,
        `person_${tag}_viewer`,
        now,
      ),
  ]);

  const { merchantId, locationId } = await openRegisterCounter(
    tag,
    organisationId,
    owner.identity.userId,
  );
  return {
    organisationId,
    merchantId,
    locationId,
    base: controlBase(organisationId),
    owner,
    staff,
    viewer,
  };
}

/**
 * The commerce engine of a café in an Organisation: the fixture's
 * pâtisserie, the published café menu and a cash counter.
 */
export async function openRegisterCounter(
  tag: string,
  organisationId: string,
  ownerUserId: string,
): Promise<Readonly<{ merchantId: string; locationId: string }>> {
  const merchantId = `merchant_${tag}_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(organisationId, ownerUserId, merchantId);

  const admin = new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  await required(
    admin.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: organisationId,
      merchantId,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    }),
  );
  const stock = await required(admin.readStockSnapshot(merchantId));
  const locationId = stock.commerce.resources.locations[0]?.id;
  const channelId = stock.commerce.resources.salesChannels[0]?.id;
  if (!locationId || !channelId) {
    throw new Error("Expected demo location and sales channel");
  }
  const offerForTitle = (title: string) => {
    const product = stock.commerce.resources.products.find(
      (p) => p.title === title,
    );
    const variant = stock.commerce.resources.variants.find(
      (v) => v.productId === product?.id,
    );
    const offer = stock.commerce.resources.offers.find(
      (o) => o.variantId === variant?.id && o.salesChannelId === channelId,
    );
    const plan = stock.consumptionPlans.find(
      (c) => c.variantId === variant?.id,
    );
    if (!offer || !plan) {
      throw new Error(`Missing offer or consumption plan for ${title}`);
    }
    return { offer, plan };
  };
  const cookieItem = offerForTitle("Taro Cookie");
  const drinkItem = offerForTitle("Taro Milk Tea");
  const milkGroup = stock.foodService.resources.modifierGroupRevisions.find(
    (g) => g.modifierGroupId === "modifier_group_milk",
  );
  if (!milkGroup) throw new Error("Missing seeded modifier_group_milk");

  const menuPublished = await required(
    admin.publishMenu({
      merchantId,
      expectedMerchantRevision: stock.commerce.merchantRevision,
      idempotencyKey: `publish_menu_${tag}`,
      menu: {
        menuId: MENU_ID,
        name: "Café menu",
        salesChannelId: channelId,
        scope: { kind: "location", locationId },
        validity: { kind: "always" },
        sections: [
          { sectionId: "section_pastries", name: "Pastries", position: 0 },
          { sectionId: "section_drinks", name: "Drinks", position: 1 },
        ],
        entries: [
          {
            menuEntryId: COOKIE_ENTRY,
            sectionId: "section_pastries",
            offerId: cookieItem.offer.id,
            offerRevision: cookieItem.offer.revision,
            consumptionPlanId: cookieItem.plan.consumptionPlanId,
            consumptionPlanRevision: cookieItem.plan.revision,
            modifierGroupRevisions: [],
          },
          {
            menuEntryId: DRINK_ENTRY,
            sectionId: "section_drinks",
            offerId: drinkItem.offer.id,
            offerRevision: drinkItem.offer.revision,
            consumptionPlanId: drinkItem.plan.consumptionPlanId,
            consumptionPlanRevision: drinkItem.plan.revision,
            modifierGroupRevisions: [
              {
                modifierGroupId: milkGroup.modifierGroupId,
                revision: milkGroup.revision,
              },
            ],
          },
        ],
      },
    }),
  );
  expect(menuPublished.outcome).toBe("applied");

  await publishCashCounter(admin, {
    merchantId,
    organisationId,
    locationId,
    channelId,
    configurationId: `pos_cfg_${tag}`,
    publishedBy: ownerUserId,
  });
  return { merchantId, locationId };
}

/**
 * Publishes a policy of a counter that sells the published café menu and
 * takes cash, with consumption tax included: the first, at 10%, unless the
 * journey gives the tax and the revision that it replaces.
 */
export async function publishCashCounter(
  admin: CommerceAdminClient,
  counter: Readonly<{
    merchantId: string;
    organisationId: string;
    locationId: string;
    channelId: string;
    configurationId: string;
    publishedBy: string;
  }>,
  policy: Readonly<{ basisPoints: number; expectedRevision: number | null }> = {
    basisPoints: 1_000,
    expectedRevision: null,
  },
): Promise<void> {
  await required(
    admin.publishPointOfSaleConfiguration({
      schemaVersion: "commerce.publish-point-of-sale-configuration.v1",
      merchantId: counter.merchantId,
      expectedRevision: policy.expectedRevision,
      publishedAt: new Date().toISOString(),
      publishedBy: counter.publishedBy,
      configuration: {
        configurationId: counter.configurationId,
        organisationId: counter.organisationId,
        pantryLocationId: counter.locationId,
        salesChannelId: counter.channelId,
        currency: "JPY",
        supportedItems: [],
        catalogScope: {
          kind: "published_menu",
          menuId: MENU_ID,
          maxQuantityPerLine: 20,
        },
        cashEnabled: true,
        quoteTtlSeconds: 900,
        tax: {
          kind: "percentage",
          basisPoints: policy.basisPoints,
          inclusion: "included",
        },
        pickupReadyLeadTimeSeconds: 0,
        afterSalePolicy: {
          cancellationPolicyId: "cancellation_counter",
          refundPolicyId: "refund_counter",
          refundGovernance: { kind: "approval_required" },
        },
        presentationPolicy: {
          locale: "ja-JP",
          merchantDisplayName: "Kiji Patisserie",
          termsPolicyId: "terms_counter",
          privacyPolicyId: "privacy_counter",
          supportContact: "support@example.test",
        },
      },
    }),
  );
}

/**
 * One paid cash sale of menu entries, rung up and settled with the Portal's
 * own Register calls: the exact total in cash. The sale waits for pickup.
 */
export async function sellForCash(
  session: IssuedControlSession,
  organisationId: string,
  locationId: string,
  menuEntryIds: readonly string[],
): Promise<CounterSale> {
  const portal = portalCounterTransports(session);
  const opened = await openRegisterMenuSale(
    organisationId,
    {
      pantryLocationId: locationId,
      tenderMode: "cash",
      lines: menuEntryIds.map((menuEntryId) => ({
        menuId: MENU_ID,
        menuEntryId,
        modifierOptionIds: [],
        quantity: 1,
      })),
    },
    portal.operate,
  );
  if (opened.quote === null) throw new Error("The sale has no quote");
  const paid = await recordCounterSaleCash(
    organisationId,
    opened,
    opened.quote.amount,
    portal.operate,
  );
  expect(paid.state).toBe("complete");
  return paid;
}

/** One key of the Register in a sale, as `counter_sale.open` takes it. */
export function menuLine(
  menuEntryId: string,
  modifierOptionIds: readonly string[],
  quantity: number,
) {
  return {
    kind: "menu" as const,
    menuId: MENU_ID,
    menuEntryId,
    modifierOptionIds: [...modifierOptionIds],
    quantity,
  };
}

/** A new id of a counter sale, as the Register makes one for each sale. */
export function newCheckoutId(): string {
  return `checkout_counter_${crypto.randomUUID()}`;
}

type CounterStep =
  | "counter_sale.open"
  | "counter_sale.cash"
  | "counter_sale.cancel"
  | "counter_sale.reconcile"
  | "counter_sale.manual_cash_refund"
  | "counter_receipt.print";

/**
 * One step of a counter sale that is an operation (FND-12), as a page sends
 * it. The same key is the same press a second time.
 */
export function counterStep(
  session: IssuedControlSession,
  organisationId: string,
  step: CounterStep,
  input: unknown,
  key?: string,
) {
  return send(
    `${controlBase(organisationId)}/operations/${step}`,
    session,
    "POST",
    { input },
    key,
  );
}

/** Rings up one sale of Register keys. */
export function openSale(
  session: IssuedControlSession,
  organisationId: string,
  sale: Readonly<{
    pantryLocationId: string;
    checkoutId: string;
    tenderMode: "terminal" | "cash";
    lines: readonly ReturnType<typeof menuLine>[];
  }>,
) {
  const { tenderMode, ...rest } = sale;
  return counterStep(session, organisationId, "counter_sale.open", {
    ...rest,
    tender: tenderMode,
  });
}

/** Takes cash for the total that `sale` shows. */
export function takeCash(
  session: IssuedControlSession,
  organisationId: string,
  sale: Pick<CounterSale, "checkoutId" | "quote">,
  cashReceivedMinor: number,
) {
  return counterStep(session, organisationId, "counter_sale.cash", {
    checkoutId: sale.checkoutId,
    cashReceivedMinor,
    quoteDigest: sale.quote?.quoteDigest ?? null,
  });
}

/** The sale in the answer of a step. */
export function saleOf(body: unknown): CounterSale {
  if (!isRecord(body) || !isRecord(body.outcome))
    throw new Error(`The step gave no sale: ${JSON.stringify(body)}`);
  return parseCounterSaleOutcome(body.outcome);
}

export function extractRegister(body: unknown): CounterRegisterSnapshot {
  if (!isRecord(body) || body.ok !== true || !isRecord(body.register)) {
    throw new Error(`Invalid register payload: ${JSON.stringify(body)}`);
  }
  return body.register as unknown as CounterRegisterSnapshot;
}

async function required<T>(
  promise: Promise<CommerceClientResult<T>>,
): Promise<T> {
  const result = await promise;
  if (!result.ok) {
    throw new Error(`Commerce call failed: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

/** Square's sandbox device that approves each payment. */
export const SQUARE_SANDBOX_APPROVING_DEVICE =
  "9fa747a2-25ff-48ee-b078-04381f7c828f";

/**
 * The café's Square sandbox account with one location that takes yen, as a
 * connection and a refresh of its resources leave them.
 */
export async function connectSquareSandbox(
  organisationId: OrganisationId,
  userId: UserId,
): Promise<
  Readonly<{ integrationAccountId: string; providerLocationId: string }>
> {
  const handle = parseVaultHandle("vault:square:register-sandbox");
  if (!handle.ok) throw new Error("Invalid vault handle");
  const db = organisationDatabase(organisationId);
  const now = Date.now();
  const providerLocationId = "LSANDBOXCAFE01";
  const connected = await createActiveConnectedIntegration(db, {
    organisationId,
    provider: "square",
    providerSubjectId: "MLSANDBOXCAFE01",
    environment: "development",
    authMode: "shared_pantry_app",
    authority: { kind: "connection_credential", credentialRef: handle.value },
    grantedScopes: [
      "PAYMENTS_READ",
      "PAYMENTS_WRITE",
      "DEVICE_CREDENTIAL_MANAGEMENT",
    ],
    createdByUserId: userId,
    providerAccountId: "MLSANDBOXCAFE01",
    accountKind: "merchant_account",
    displayName: "Square sandbox café",
    capabilities: ["payments.read", "payments.collect_in_person"],
    audiencePolicy: { kind: "operator" },
    retentionPolicy: { kind: "organisation_default" },
    now,
  });
  const integrationAccountId = connected.account.integrationAccountId;
  await persistProviderResourceSnapshot({
    db,
    organisationId,
    integrationAccountId,
    provider: "square",
    environment: "development",
    resources: [
      {
        canonicalResourceId: `square:location:${providerLocationId}`,
        providerResourceId: providerLocationId,
        providerAccountId: "MLSANDBOXCAFE01",
        displayLabel: "Sandbox café",
        accessState: "accessible",
        providerRevision: `square-location:${providerLocationId}:JP:JPY:payments-enabled`,
        resourceKind: "payment_location",
      },
    ],
    now,
  });
  return { integrationAccountId, providerLocationId };
}

/**
 * The Register's own calls, as the Portal sends them: the request key that the
 * Register makes for each press, the session's cookie and CSRF token, and no
 * configuration version. A refused call throws with the Platform's answer.
 */
export function portalCounterTransports(
  session: IssuedControlSession,
): Readonly<{
  mutate: CounterSaleMutationTransport;
  /** A step of a sale that is an operation (FND-12), as the Register sends it. */
  operate: CounterSaleOperationTransport;
  read: CounterSaleReadTransport;
}> {
  return {
    operate: async (organisationId, operation, input, key) => {
      const path = `/v1/control/organisations/${organisationId}/operations/${operation}`;
      const headers = commerceHeaders(session);
      headers.set("idempotency-key", key);
      const response = await exports.default.fetch(`${PUBLIC_ORIGIN}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ input }),
      });
      const answer = (await response.json()) as Readonly<{
        outcome?: Readonly<Record<string, unknown>>;
      }>;
      if (!response.ok || answer.outcome === undefined)
        throw new Error(
          `${operation}: ${response.status} ${JSON.stringify(answer)}`,
        );
      return answer.outcome;
    },
    mutate: async (path, method, body, key) => {
      const headers = commerceHeaders(session);
      headers.set("idempotency-key", key);
      const response = await exports.default.fetch(`${PUBLIC_ORIGIN}${path}`, {
        method,
        headers,
        body: JSON.stringify(body),
      });
      const answer: unknown = await response.json();
      if (!response.ok)
        throw new Error(
          `${method} ${path}: ${response.status} ${JSON.stringify(answer)}`,
        );
      return answer;
    },
    read: async (path) => {
      const response = await exports.default.fetch(`${PUBLIC_ORIGIN}${path}`, {
        headers: controlReadHeaders(session),
      });
      const answer: unknown = await response.json();
      if (!response.ok)
        throw new Error(
          `GET ${path}: ${response.status} ${JSON.stringify(answer)}`,
        );
      return answer;
    },
  };
}
