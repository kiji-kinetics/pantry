// Plan 102 phase 1: the shop hours reach the QR order page. The owner saves
// hours that exclude this moment, whenever the journey runs, on the Shop
// hours page. The commerce engine gets them: the order page's catalog
// carries them, and a buyer's pickup is refused with the next opening. A
// save of the same hours sends them again, and the engine writes nothing.
// The owner opens the shop all day today, and the buyer orders. A shop with
// no merchant saves its hours with no order page. When the engine refuses
// Pantry, the hours stay saved and the answer says that the order page did
// not get them. Product code saves, sends and refuses; the journey only
// chooses the hours and reads what a person and a buyer see.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CommerceStorefrontClient } from "@kiji-kinetics/commerce-client";
import {
  addShopDays,
  parseShopHoursView,
  shopLocalTime,
  type ShopHours,
  type ShopHoursView,
} from "@kiji-kinetics/control-api";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { writeArtifact } from "./bake-support";
import { publishCafeMenu, required } from "./cafe-order-support";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { providerClient } from "./pi-sdk-effect-support";
import { saveShopHours } from "./operation-support";

const TIME_ZONE = "Asia/Tokyo";
const STOREFRONT = "storefront_cafe";
const COOKIE = {
  kind: "menu" as const,
  menuId: "menu_cafe_main",
  menuEntryId: "item_cookie",
  modifierOptionIds: [],
  quantity: 1,
};

it(
  "sends each save of the shop hours to the QR order page, which takes no pickup while the shop is closed",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const owner = await commerceClient(`hours-page-${crypto.randomUUID()}`);
    const organisationId = await commerceWorkspace(owner, "Order page café");
    await ensureCreatedOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const merchantId = `merchant_hours_page_${crypto.randomUUID().replaceAll("-", "")}`;
    await connectCommerceFixture(
      organisationId,
      owner.identity.userId,
      merchantId,
    );
    const admin = providerClient();
    await required(
      admin.provisionDemo({
        schemaVersion: "commerce.provision-demo.v2",
        externalReference: organisationId,
        merchantId,
        profile: "cafe_patisserie",
        createdAt: new Date().toISOString(),
      }),
    );
    await publishCafeMenu(merchantId);
    const buyer = new Buyer(merchantId);

    // No hours yet: the order page takes a pickup, as before.
    const first = await read(organisationId, owner.session);
    expect(first.hours).toBeNull();
    expect((await buyer.tryPickup("before-hours")).kind).toBe("quoted");

    // The owner saves hours that exclude this moment in Tokyo.
    const now = shopLocalTime(TIME_ZONE, Date.now());
    const opensAt = now.minute < 720 ? 13 * 60 : 60;
    const hours: ShopHours = {
      timeZone: TIME_ZONE,
      week: Array.from({ length: 7 }, () => ({
        closed: false,
        opensAtMinute: opensAt,
        closesAtMinute: opensAt + 60,
      })),
      specialDays: [],
    };
    const saved = await save(organisationId, owner.session, first, hours);
    expect(saved.orderPage).toBe("updated");
    const engineHours = await required(admin.readShopHours(merchantId));
    expect(engineHours).toMatchObject({ revision: 1, hours });
    await expect
      .poll(async () => (await buyer.catalog()).shopHours, {
        timeout: 5_000,
        interval: 250,
      })
      .toEqual(hours);

    // A buyer is refused, with the next opening on the shop's clock.
    const closed = await buyer.tryPickup("while-closed");
    expect(closed).toEqual({
      kind: "refused",
      error: {
        code: "shop_closed",
        nextOpening: {
          date: now.minute < 720 ? now.date : addShopDays(now.date, 1),
          minute: opensAt,
        },
      },
    });

    // A save of the same hours sends them again; the engine has them.
    const again = await save(organisationId, owner.session, saved, hours);
    expect(again.orderPage).toBe("unchanged");
    expect((await required(admin.readShopHours(merchantId))).revision).toBe(1);

    // The owner opens the shop all day today. The buyer orders.
    const today = shopLocalTime(TIME_ZONE, Date.now()).date;
    const openToday: ShopHours = {
      ...hours,
      specialDays: [
        {
          date: today,
          closed: false,
          opensAtMinute: 0,
          closesAtMinute: 1440,
          reason: "Open all day",
        },
      ],
    };
    const opened = await save(organisationId, owner.session, again, openToday);
    expect(opened.orderPage).toBe("updated");
    expect((await required(admin.readShopHours(merchantId))).hours).toEqual(
      openToday,
    );
    expect((await buyer.tryPickup("after-opening")).kind).toBe("quoted");

    // The engine refuses Pantry: the hours stay saved, and the answer says
    // that the order page did not get them.
    await required(admin.closeMerchant(merchantId));
    const lateOpening: ShopHours = {
      ...openToday,
      week: openToday.week.map((day) => ({ ...day, closesAtMinute: 1440 })),
    };
    const refused = await save(
      organisationId,
      owner.session,
      opened,
      lateOpening,
    );
    expect(refused.orderPage).toBe("failed");
    expect((await read(organisationId, owner.session)).hours).toEqual(
      lateOpening,
    );

    // A shop with no merchant keeps its hours, and has no order page.
    const plain = await commerceClient(`hours-plain-${crypto.randomUUID()}`);
    const plainShop = await commerceWorkspace(plain, "Café with no shop");
    const noShop = await save(
      plainShop,
      plain.session,
      await read(plainShop, plain.session),
      hours,
    );
    expect(noShop.orderPage).toBe("no_shop");
    expect((await read(plainShop, plain.session)).hours).toEqual(hours);

    await writeArtifact("plan-102/shop-hours-order-page.json", {
      timeZone: TIME_ZONE,
      closedWindow: { opensAtMinute: opensAt, closesAtMinute: opensAt + 60 },
      orderPage: {
        firstSave: saved.orderPage,
        sameHoursAgain: again.orderPage,
        openedToday: opened.orderPage,
        engineRefused: refused.orderPage,
        noMerchant: noShop.orderPage,
      },
      refusedWhileClosed: closed,
      engineRevisionAfterSameHours: 1,
    });
  },
);

async function read(
  organisationId: string,
  session: IssuedControlSession,
): Promise<ShopHoursView> {
  const response = await send(
    `${controlBase(organisationId)}/shop-hours`,
    session,
    "GET",
  );
  const view = parseShopHoursView(response.body);
  if (view === null) throw new Error(JSON.stringify(response.body));
  return view;
}

/** A save of the Shop hours page, from the view that it read. */
async function save(
  organisationId: string,
  session: IssuedControlSession,
  view: ShopHoursView,
  hours: ShopHours,
): Promise<ShopHoursView> {
  const response = await saveShopHours(
    { organisationId },
    { session },
    { hours, specialDaysFrom: view.specialDaysFrom },
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const { outcome } = response.body as { outcome: { orderPage: string } };
  const saved = parseShopHoursView({
    ...(await read(organisationId, session)),
    orderPage: outcome.orderPage,
  });
  if (saved === null) throw new Error(JSON.stringify(response.body));
  return saved;
}

/** A buyer on the shop's QR order page, with a cookie in the cart. */
class Buyer {
  readonly #merchantId: string;
  readonly #client = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });

  constructor(merchantId: string) {
    this.#merchantId = merchantId;
  }

  async catalog() {
    return required(
      this.#client.readCatalog(
        this.#merchantId,
        STOREFRONT,
        await this.#session(),
      ),
    );
  }

  async tryPickup(key: string) {
    const token = await this.#session();
    const cart = await required(
      this.#client.createCart(this.#merchantId, STOREFRONT, token, {
        schemaVersion: "commerce.create-buyer-cart.v1",
        idempotencyKey: `cart-${key}`,
        lines: [COOKIE],
      }),
    );
    const checkout = await this.#client.createPickupCheckout(
      this.#merchantId,
      STOREFRONT,
      token,
      {
        schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
        idempotencyKey: `checkout-${key}`,
        cartId: cart.cartId,
        cartRevision: cart.revision,
        buyer: {
          kind: "guest",
          contact: { kind: "email", email: "buyer@example.test" },
        },
      },
    );
    if (checkout.ok) return { kind: "quoted" } as const;
    if (checkout.error.kind !== "rejected")
      throw new Error(checkout.error.message);
    return { kind: "refused", error: checkout.error.error } as const;
  }

  async #session(): Promise<string> {
    return (
      await required(
        this.#client.createSession(this.#merchantId, STOREFRONT, {
          schemaVersion: "commerce.create-buyer-session.v1",
          buyer: { kind: "guest" },
        }),
      )
    ).token;
  }
}
