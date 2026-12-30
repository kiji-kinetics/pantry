import { env } from "cloudflare:workers";
import { expect } from "vitest";
import {
  CommerceEntityPlaneClient,
  configurePatisserieMenu,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { BakeBoard } from "@kiji-kinetics/kitchen-control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { reconcileFeed } from "./bake-support";
import {
  placePickupOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { connectCommerceFixture } from "./commerce-support";
import type { Member } from "./memory-support";
import { providerClient } from "./pi-sdk-effect-support";

export const PATISSERIE_TIME_ZONE = "Asia/Tokyo";

export async function openPatisserie(
  organisationId: string,
  owner: Member,
  merchantId: string,
  stockDays = 14,
): Promise<void> {
  await connectCommerceFixture(organisationId, owner.userId, merchantId);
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
  await publishCafeMenu(merchantId, {
    kind: "schedule",
    timeZone: PATISSERIE_TIME_ZONE,
    slots: [
      {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        startsAt: "00:00",
        endsAt: "24:00",
      },
    ],
  });
  await configurePatisserieMenu(admin, merchantId, new Date(), stockDays, {
    entityPlane: {
      client: new CommerceEntityPlaneClient({
        baseUrl: "http://commerce.test",
        serviceToken: "commerce-e2e-token",
        fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
      }),
      organisationId,
      principalId: owner.userId,
    },
  });
  const opened = new Date().toISOString();
  const online = await required(
    admin.createLocation({
      merchantId,
      expectedMerchantRevision: (
        await required(admin.readStockSnapshot(merchantId))
      ).commerce.merchantRevision,
      idempotencyKey: "sell_outs_online_location",
      location: {
        id: "location_online_orders",
        revision: 1,
        name: "Online orders",
        kind: "fulfillment_center",
        lifecycle: { state: "active", activeAt: opened },
        occurredAt: opened,
      },
    }),
  );
  expect(online.outcome).not.toBe("rejected");
  await reconcileFeed();
}

export function orderFromMenu(
  merchantId: string,
  key: string,
  slug: string,
  quantity: number,
) {
  return placePickupOrder(
    merchantId,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: "menu_cafe_main",
        menuEntryId: `menu_entry_patisserie_${slug}`,
        modifierOptionIds: [],
        quantity,
      },
    ],
    { key, email: "sell-outs@example.test" },
  );
}

export function variantOf(
  snapshot: CommerceStockSnapshot,
  title: string,
): string {
  const product = snapshot.commerce.resources.products.find(
    (candidate) => candidate.title === title,
  );
  const variant = snapshot.commerce.resources.variants.find(
    (candidate) => candidate.productId === product?.id,
  );
  if (variant === undefined) throw new Error(`No variant of ${title}`);
  return variant.id;
}

export function countedProduct(
  board: BakeBoard,
  name: string,
): BakeBoard["products"][number] {
  const product = board.products.find((candidate) => candidate.name === name);
  if (product === undefined)
    throw new Error(
      `No counted ${name}: ${board.products.map((item) => item.name).join(", ")}`,
    );
  return product;
}
