import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import type { ShopLocation } from "@kiji-kinetics/commerce-client";

import {
  catalogSnapshotExpires,
  guestCafeCatalog,
} from "./cafe-menu-journey-support";
import {
  guestBuyer,
  placePickupOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { chatDirect, startChat } from "./chat-journey-support";
import {
  chatThrough,
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";
import { connectCommerceFixture } from "./commerce-support";
import { send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  workKind,
  type Member,
} from "./memory-support";
import { toolValue } from "./bake-support";
import { network } from "./network";
import {
  activityCounts,
  allowWaitingOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_shop_location";
const ORIGIN = "https://localhost";
const ADDRESS = "東京都新宿区神楽坂1-2-3\nきじビル 1F";
const NEW_ADDRESS = "東京都新宿区神楽坂6-7-8";
const PIN = { latitude: 35.701618, longitude: 139.740004 };
const OTHER_PIN = { latitude: 34.5, longitude: 135.5 };

const KEEP = {
  address: null,
  latitude: null,
  longitude: null,
  expectedRevision: null,
};

const MANAGE_LOCATION = {
  capabilityIds: ["commerce.shop_location.manage"],
  entityTypeReads: ["product"],
};

const SCRIPTS: Record<string, ChatScript> = {
  SETPIN: {
    tool: "shop_location_set",
    args: { ...KEEP, change: "set", ...PIN },
    ask: MANAGE_LOCATION,
  },
  HALFPIN: {
    tool: "shop_location_set",
    args: { ...KEEP, change: "set", latitude: PIN.latitude },
  },
  WHEREISIT: { tool: "shop_location_read", args: {} },
  DEMOTED: {
    tool: "shop_location_set",
    args: { ...KEEP, change: "set", ...OTHER_PIN },
  },
  WEMOVED: {
    tool: "shop_location_set",
    args: { ...KEEP, change: "clear_position", address: NEW_ADDRESS },
    ask: MANAGE_LOCATION,
  },
};

it(
  "shows buyers where the shop is as an admin or the chat agent sets it, and refuses a wrong field, an old page and a person without the right",
  { timeout: 480_000 },
  shopLocationJourney,
);

async function makeOperator(person: Member): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = 'operator' WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(person.organisationId, person.userId)
    .run();
}

async function shopLocationJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, viewer, paths } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "shop-location-staff",
    "operator",
  );
  await connectCommerceFixture(owner.organisationId, owner.userId, MERCHANT_ID);
  const demo = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: owner.organisationId,
    merchantId: MERCHANT_ID,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!demo.ok) throw new Error(JSON.stringify(demo.error));
  await publishCafeMenu(MERCHANT_ID);
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0 };
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", async (sent) => {
      const reply = await replyToModel(journey, SCRIPTS, sent);
      if ((await reply.clone().text()).includes(String(OTHER_PIN.latitude)))
        await makeOperator(admin);
      return reply;
    }),
  );
  const route = `${paths.organisation}/commerce/shop-location`;
  const read = async (person: Member) =>
    (await send(`${ORIGIN}${route}`, person.session, "GET")).body;
  const save = (
    person: Member,
    expectedRevision: number,
    location: ShopLocation | null,
  ) => {
    const position = location?.position ?? null;
    return operate(fixture, person, "shop_location.set", {
      change:
        location === null
          ? "remove"
          : position === null
            ? "clear_position"
            : "set",
      address: location?.address ?? null,
      latitude: position?.latitude ?? null,
      longitude: position?.longitude ?? null,
      expectedRevision,
    });
  };
  const buyerSees = async (): Promise<ShopLocation | null> => {
    await catalogSnapshotExpires();
    return (await guestCafeCatalog(MERCHANT_ID)).shopLocation ?? null;
  };

  expect(await read(viewer)).toMatchObject({
    shopLocation: { revision: 0, location: null },
  });
  expect(await buyerSees()).toBeNull();
  const typed = `  ${ADDRESS.replace("\n", " \r\n")}  `;
  expect(
    await save(owner, 0, { address: typed, position: null }),
  ).toMatchObject({
    status: 200,
    body: { outcome: { changed: true, revision: 1, hasLocation: true } },
  });
  expect(await read(owner)).toMatchObject({
    shopLocation: {
      revision: 1,
      location: { address: ADDRESS, position: null },
    },
  });
  const afterAddress = await buyerSees();
  expect(afterAddress).toEqual({ address: ADDRESS, position: null });

  const swapped = { latitude: PIN.longitude, longitude: PIN.latitude };
  expect(
    await save(owner, 1, { address: ADDRESS, position: swapped }),
  ).toMatchObject({
    status: 422,
    body: {
      error: "shop_location_invalid",
      detail: { field: "position.latitude" },
    },
  });
  expect(
    await save(owner, 1, { address: "1\n2\n3\n4\n5", position: null }),
  ).toMatchObject({
    status: 422,
    body: { error: "shop_location_invalid", detail: { field: "address" } },
  });
  expect(
    await save(owner, 1, { address: ADDRESS, position: null }),
  ).toMatchObject({
    status: 200,
    body: { outcome: { changed: false, revision: 1 } },
  });
  expect(
    await save(admin, 0, { address: "Another street", position: null }),
  ).toMatchObject({ status: 409, body: { error: "shop_location_changed" } });
  for (const person of [staff, viewer])
    expect(
      (await save(person, 1, { address: "Another street", position: null }))
        .body,
    ).toMatchObject({ error: "organisation_role_insufficient" });
  const unchanged = {
    shopLocation: {
      revision: 1,
      location: { address: ADDRESS, position: null },
    },
  };
  expect(await read(staff)).toMatchObject(unchanged);
  expect(await read(viewer)).toMatchObject(unchanged);

  await chatThrough(fixture, owner, "GETREADY");
  const pinChat = await chatThrough(
    fixture,
    owner,
    "SETPIN",
    "Read product records and change the location of the shop",
  );
  const pinCard = toolValue(journey.outputs.SETPIN ?? "");
  expect(pinCard).toMatchObject({
    kind: "operation_staged",
    operation: "shop_location.set",
    facts: [
      { label: "Address", before: null, after: null },
      {
        label: "Pin on the map",
        before: "the map finds the address",
        after: `${String(PIN.latitude)}, ${String(PIN.longitude)}`,
      },
    ],
  });
  expect(journey.outputs.SETPIN).not.toContain("神楽坂");
  const [waiting] = await waitingOperations(fixture, owner);
  expect(waiting?.facts[0]).toMatchObject({ before: ADDRESS, after: ADDRESS });
  expect(await buyerSees()).toEqual({ address: ADDRESS, position: null });
  const pinned = await allowWaitingOperation(fixture, owner, pinChat);
  expect(pinned.body).toMatchObject({
    outcome: { changed: true, revision: 2, hasLocation: true },
  });
  await chatDirect(fixture, owner, "HALFPIN");
  expect(journey.outputs.HALFPIN).toContain("latitude and longitude together");
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  await chatDirect(fixture, owner, "WHEREISIT");
  const agentRead = journey.outputs.WHEREISIT?.replaceAll("\\", "") ?? "";
  expect(agentRead).toContain(String(PIN.latitude));
  const afterPin = await buyerSees();
  expect(afterPin).toEqual({ address: ADDRESS, position: PIN });

  await chatThrough(fixture, admin, "GETREADY");
  const movedChat = await chatThrough(fixture, admin, "WEMOVED");
  expect(toolValue(journey.outputs.WEMOVED ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "shop_location.set",
  });
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  const movedCard = await allowWaitingOperation(fixture, admin, movedChat);
  expect(movedCard.body).toMatchObject({
    outcome: { changed: true, revision: 3, hasLocation: true },
  });
  const moved = {
    shopLocation: {
      revision: 3,
      location: { address: NEW_ADDRESS, position: null },
    },
  };
  expect(await read(staff)).toMatchObject(moved);

  const refusedChat = await startChat(fixture, admin, "DEMOTED");
  await expect
    .poll(() => workKind(admin, refusedChat), { timeout: 60_000 })
    .toBe("failed");
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(
    (await save(admin, 3, { address: ADDRESS, position: PIN })).body,
  ).toMatchObject({ error: "organisation_role_insufficient" });
  expect(await read(staff)).toMatchObject(moved);
  const order = await placePickupOrder(
    MERCHANT_ID,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu" as const,
        menuId: "menu_cafe_main",
        menuEntryId: "item_taro",
        modifierOptionIds: [],
        quantity: 1,
      },
    ],
    { key: "moved", email: "buyer-private@example.test" },
  );
  const orderPage = await required(
    guestBuyer().recoverOrder(
      MERCHANT_ID,
      CAFE_STOREFRONT_ID,
      order.checkoutId,
      order.orderRecovery.token,
    ),
  );
  const onOrder = orderPage.shopLocation;
  expect(onOrder).toEqual({ address: NEW_ADDRESS, position: null });

  expect(await save(owner, 3, null)).toMatchObject({
    status: 200,
    body: { outcome: { changed: true, revision: 4, hasLocation: false } },
  });
  const afterRemoval = await buyerSees();
  expect(afterRemoval).toBeNull();
  expect(
    await save(owner, 3, { address: ADDRESS, position: null }),
  ).toMatchObject({ status: 409, body: { error: "shop_location_changed" } });

  const receipts = await activityCounts(fixture, "agent");
  expect(receipts).toEqual(
    expect.arrayContaining([
      { operation: "shop_location.set", status: "done", n: 2 },
    ]),
  );
  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-170/shop-location.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          buyerSees: { afterAddress, afterPin, onOrder, afterRemoval },
          afterRoleLoss: moved.shopLocation,
          receipts,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}
