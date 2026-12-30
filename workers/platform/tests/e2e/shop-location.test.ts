// The location of the shop (Plan 170 phase 4) on the production Worker and
// Commerce. A café in Kagurazaka takes pickup orders, and its owner writes the
// address on the Hours & roster page. The page of a buyer then shows it. A
// wrong position is refused at its field, an admin with an old page changes
// nothing, staff and a viewer read the address and cannot change it. The map
// puts the pin in the wrong street, so the owner tells the Portal chat agent
// the position: after one prompt the agent asks for it on a card, the owner
// allows the card, and the pin is set with the address kept. The shop moves,
// and the agent of an admin writes the new address with no pin on a card that
// shows the address to that admin only. When that admin becomes an operator
// while the agent works, the agent changes nothing for them. A removal takes
// the place off the buyer's page. The page and the agent run the same
// operation (FND-12). Only the model answers from a script.
// The artifact is `output/plan-170/shop-location.json`.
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

/** The role of a person who was an admin until now. */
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
      // The admin loses the role after the model chose the call of DEMOTED
      // and before the agent runs it.
      if ((await reply.clone().text()).includes(String(OTHER_PIN.latitude)))
        await makeOperator(admin);
      return reply;
    }),
  );
  const route = `${paths.organisation}/commerce/shop-location`;
  const read = async (person: Member) =>
    (await send(`${ORIGIN}${route}`, person.session, "GET")).body;
  /** A save of the form on the Hours & roster page, or its Remove button. */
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
  /** The place that the café's page shows a buyer, or null. */
  const buyerSees = async (): Promise<ShopLocation | null> => {
    await catalogSnapshotExpires();
    return (await guestCafeCatalog(MERCHANT_ID)).shopLocation ?? null;
  };

  // 1. The shop has no location. The owner writes the address as they paste
  //    it, and the page of a buyer shows it.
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

  // 2. A wrong field is refused with its name. An admin whose page read the
  //    shop before the owner's save is told so. Staff and a viewer read the
  //    address and cannot change it. Nothing changes.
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
  // The same address again writes nothing: the revision stays.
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

  // 3. The agent has no right to change the location: it asks once, and the
  //    owner allows it. The pin then waits on one card: the agent reads the
  //    pin of the card, and not the address, which a person wrote. The owner
  //    allows the card, and the address stays. Half a position is refused
  //    before the shop gets it, and no card waits for it.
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

  // 4. The shop moves. The admin asks the agent, which needs this person's own
  //    permission. The new address clears the old pin.
  await chatThrough(fixture, admin, "GETREADY");
  const movedChat = await chatThrough(fixture, admin, "WEMOVED");
  expect(toolValue(journey.outputs.WEMOVED ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "shop_location.set",
  });
  // The card waits for the admin who asked, and not for the owner.
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  const movedCard = await allowWaitingOperation(fixture, admin, movedChat);
  // The answer names the revision that the page reads below.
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

  // 5. The admin asks for another pin and becomes an operator while the agent
  //    works. The work ends without the change, no card waits, and the page
  //    refuses this person too. An order that a buyer places now shows the
  //    new place.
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

  // 6. The owner removes the location. The buyer's page shows none, and a page
  //    that still shows the old location is refused.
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
