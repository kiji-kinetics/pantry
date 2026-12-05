// Plan 108 phase 1: a modifier group changes by a new revision, and a guest
// sees the change only after a menu publication pins it. The shop raises oat
// milk from +¥100 to +¥120. Before the publication, a guest and the Register
// still see +¥100, and the guest pays it. The café menu publication of the
// Portal then pins the new revision; the next guest pays +¥120, and the first
// order keeps its price. A second write that names the old revision is
// refused.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  CommerceStorefrontClient,
  type CommerceBuyerMenuV1,
} from "@kiji-kinetics/commerce-client";
import type { CounterRegisterSnapshot } from "@kiji-kinetics/control-api";
import {
  CAFE_STOREFRONT_ID,
  planCafeMenu,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { placePickupOrder } from "./cafe-order-support";
import {
  COOKIE_ENTRY,
  DRINK_ENTRY,
  MENU_ID,
  OAT_MILK_MOD,
  extractRegister,
  setupRegisterShop,
} from "./counter-register-support";
import { send } from "./device-fleet-support";
import { providerClient } from "./pi-sdk-effect-support";

declare module "vitest" {
  interface TaskMeta {
    modifierRevisions?: Record<string, unknown>;
  }
}

const MILK = "modifier_group_milk";

it(
  "keeps the pinned revision of a changed option until a publication, and keeps the price of an earlier order",
  { timeout: 240_000 },
  async ({ task }) => {
    const { merchantId, base, staff } =
      await setupRegisterShop("modifier-revisions");
    const admin = providerClient();
    const stockSnapshot = async () => {
      const read = await admin.readStockSnapshot(merchantId);
      if (!read.ok) throw new Error(JSON.stringify(read.error));
      return read.value;
    };
    const first = await stockSnapshot();
    const milk = first.foodService.resources.modifierGroupRevisions.find(
      (group) => group.modifierGroupId === MILK,
    );
    if (milk === undefined) throw new Error("No seeded milk group");
    const oatAt = async (amountMinor: number, expectedRevision: number) =>
      admin.createModifierGroupRevision({
        merchantId,
        expectedMerchantRevision: (await stockSnapshot()).commerce
          .merchantRevision,
        idempotencyKey: `milk_${crypto.randomUUID()}`,
        expectedRevision,
        modifierGroupRevision: {
          modifierGroupId: MILK,
          name: milk.name,
          minimumSelections: milk.minimumSelections,
          maximumSelections: milk.maximumSelections,
          options: milk.options.map((option) => ({
            modifierOptionId: option.modifierOptionId,
            name: option.name,
            priceDelta:
              option.modifierOptionId === OAT_MILK_MOD
                ? { amountMinor, currency: option.priceDelta.currency }
                : option.priceDelta,
            requirementAdjustments: option.requirementAdjustments,
          })),
        },
      });

    // 1. The shop raises oat milk to +¥120 as revision 2. A second editor
    //    who still has revision 1 is refused.
    expect(milk.revision).toBe(1);
    const raised = await oatAt(120, 1);
    expect(raised.ok && raised.value.outcome, JSON.stringify(raised)).toBe(
      "applied",
    );
    const stale = await oatAt(150, 1);
    expect(stale.ok && stale.value.outcome).toBe("rejected");
    expect(JSON.stringify(stale)).toContain("stale_resource_revision");

    // 2. No publication yet: a guest and the Register still see +¥100, and
    //    the guest pays it.
    const before = oatAsGuestSees(await guestMenu(merchantId));
    expect(before).toEqual({ revision: 1, oat: 100 });
    expect(oatAtRegister(await register(base, staff.session))).toEqual({
      revision: 1,
      oat: 100,
    });
    const earlier = await orderOatLatte(merchantId, "before-publication");

    // 3. The café menu publication of the Portal pins the new revision.
    const now = await stockSnapshot();
    const storefront = await admin.readStorefront(
      merchantId,
      CAFE_STOREFRONT_ID,
    );
    if (!storefront.ok || storefront.value.fulfillment.kind !== "pickup")
      throw new Error("No café storefront");
    const productOf = (title: string): string => {
      const product = now.commerce.resources.products.find(
        (candidate) => candidate.title === title,
      );
      if (product === undefined) throw new Error(`No product ${title}`);
      return product.id;
    };
    const plan = planCafeMenu(
      {
        title: "Café menu",
        sections: [
          { id: "section_pastries", title: "Pastries", order: 0 },
          { id: "section_drinks", title: "Drinks", order: 1 },
        ],
        items: [
          {
            id: COOKIE_ENTRY,
            productId: productOf("Taro Cookie"),
            displayName: "Taro Cookie",
            description: "",
            placement: { sectionId: "section_pastries", order: 0 },
          },
          {
            id: DRINK_ENTRY,
            productId: productOf("Taro Milk Tea"),
            displayName: "Taro Milk Tea",
            description: "",
            placement: { sectionId: "section_drinks", order: 0 },
          },
        ],
      },
      now,
      {
        salesChannelId: storefront.value.salesChannelId,
        locationId: storefront.value.fulfillment.locationId,
      },
    );
    if (plan.kind !== "ready") throw new Error(`Menu is ${plan.kind}`);
    const published = await admin.publishMenu({
      merchantId,
      expectedMerchantRevision: now.commerce.merchantRevision,
      idempotencyKey: `menu_${crypto.randomUUID()}`,
      menu: plan.menu,
      ...(plan.expectedMenuRevision === undefined
        ? {}
        : { expectedMenuRevision: plan.expectedMenuRevision }),
    });
    expect(
      published.ok && published.value.outcome,
      JSON.stringify(published),
    ).toBe("applied");

    // 4. After the publication, the next guest and the Register see +¥120,
    //    and the guest pays ¥20 more than the first guest.
    await catalogSnapshotExpires();
    const after = oatAsGuestSees(await guestMenu(merchantId));
    expect(after).toEqual({ revision: 2, oat: 120 });
    expect(oatAtRegister(await register(base, staff.session))).toEqual({
      revision: 2,
      oat: 120,
    });
    const later = await orderOatLatte(merchantId, "after-publication");

    // 5. Before tax, the later order costs ¥20 more. The first order keeps
    //    the price that it was sold at.
    const orders = await admin.readSnapshot(merchantId);
    if (!orders.ok) throw new Error(JSON.stringify(orders.error));
    const order = (orderId: string) => {
      const found = orders.value.resources.orders.find(
        (candidate) => candidate.id === orderId,
      );
      if (found === undefined) throw new Error(`No order ${orderId}`);
      return found.totals;
    };
    const kept = order(earlier.orderId);
    const raisedOrder = order(later.orderId);
    expect(raisedOrder.subtotal.amountMinor - kept.subtotal.amountMinor).toBe(
      20,
    );
    expect(kept.total.amountMinor).toBe(earlier.total.amountMinor);

    task.meta.modifierRevisions = {
      guestBefore: before,
      guestAfter: after,
      earlierSubtotal: kept.subtotal,
      laterSubtotal: raisedOrder.subtotal,
    };
  },
);

/** The café menu that a guest's catalog read gives. */
async function guestMenu(merchantId: string): Promise<CommerceBuyerMenuV1> {
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const session = await buyer.createSession(merchantId, CAFE_STOREFRONT_ID, {
    schemaVersion: "commerce.create-buyer-session.v1",
    buyer: { kind: "guest" },
  });
  if (!session.ok) throw new Error(JSON.stringify(session.error));
  const catalog = await buyer.readCatalog(
    merchantId,
    CAFE_STOREFRONT_ID,
    session.value.token,
  );
  if (!catalog.ok) throw new Error(JSON.stringify(catalog.error));
  const menu = catalog.value.menus.find(
    (candidate) => candidate.menuId === MENU_ID,
  );
  if (menu === undefined) throw new Error("The guest sees no café menu");
  return menu;
}

/** The milk revision and the oat milk price that a guest sees on the drink. */
function oatAsGuestSees(menu: CommerceBuyerMenuV1) {
  const group = menu.entries
    .find((entry) => entry.menuEntryId === DRINK_ENTRY)
    ?.modifierGroups.find((candidate) => candidate.modifierGroupId === MILK);
  const oat = group?.options.find(
    (option) => option.modifierOptionId === OAT_MILK_MOD,
  );
  return { revision: group?.revision, oat: oat?.priceDelta.amountMinor };
}

async function register(
  base: string,
  session: Parameters<typeof send>[1],
): Promise<CounterRegisterSnapshot> {
  const answer = await send(
    `${base}/commerce/counter-register`,
    session,
    "GET",
  );
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return extractRegister(answer.body);
}

/** The milk revision and the oat milk price that the Register shows. */
function oatAtRegister(snapshot: CounterRegisterSnapshot) {
  const group = snapshot.menu?.sections
    .flatMap((section) => section.entries)
    .find((entry) => entry.menuEntryId === DRINK_ENTRY)
    ?.modifierGroups.find((candidate) => candidate.modifierGroupId === MILK);
  const oat = group?.options.find(
    (option) => option.modifierOptionId === OAT_MILK_MOD,
  );
  return { revision: group?.revision, oat: oat?.priceDeltaMinor };
}

function orderOatLatte(merchantId: string, key: string) {
  return placePickupOrder(
    merchantId,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: MENU_ID,
        menuEntryId: DRINK_ENTRY,
        modifierOptionIds: [OAT_MILK_MOD],
        quantity: 1,
      },
    ],
    { key, email: "buyer-private@example.test" },
  );
}

/** Commerce serves a buyer catalog from a snapshot for a few seconds. */
function catalogSnapshotExpires(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 6_000));
}
