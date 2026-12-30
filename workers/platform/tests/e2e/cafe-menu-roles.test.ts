import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { toolValue } from "./bake-support";
import {
  catalogSnapshotExpires,
  guestCafeMenu,
  readMenuDraftAs,
} from "./cafe-menu-journey-support";
import { chatAtRegister, chatDirect } from "./chat-journey-support";
import {
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";
import { controlBase } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_cafe_menu_roles";
const MENU_ID = "menu_cafe_main";
const ITEMS = ["Taro Milk Tea", "Ginger Milk Tea"] as const;
const NEW_PRICE = 640;

it(
  "lets an operator ask for a menu publication and a menu price, and an owner or an admin decide each one",
  { timeout: 480_000 },
  cafeMenuRolesJourney,
);

async function cafeMenuRolesJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
  const staff = await joinMember(
    organisationId,
    "menu-roles-first",
    "operator",
  );
  const barista = await joinMember(
    organisationId,
    "menu-roles-second",
    "operator",
  );
  await openDemoShop(owner, MERCHANT_ID);
  await grantToRoles(
    owner,
    [
      CAPABILITY_KEYS.commerceMenuDraftEdit,
      CAPABILITY_KEYS.commerceMenuDraftRead,
      CAPABILITY_KEYS.commerceProductPriceChange,
    ],
    ["owner", "admin", "operator"],
  );
  const scripts: Record<string, ChatScript> = {};
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0 };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts),
    ),
  );
  const base = controlBase(organisationId);
  const liveMenu = async () => {
    const stock = await providerClient().readStockSnapshot(MERCHANT_ID);
    if (!stock.ok) throw new Error(JSON.stringify(stock.error));
    return stock.value.foodService.resources.menus.find(
      (menu) => menu.menuId === MENU_ID,
    );
  };
  const publish = (person: Member, documentRevision: number) =>
    operate(fixture, person, "cafe_menu.publish", {
      documentRevision,
      hours: { kind: "keep" },
    });

  const stock = await providerClient().readStockSnapshot(MERCHANT_ID);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const drafted = await operate(fixture, owner, "menu_draft.edit", {
    edits: ITEMS.map((title) => ({
      kind: "add_item",
      productId:
        stock.value.commerce.resources.products.find(
          (product) => product.title === title,
        )?.id ?? "",
      title,
      description: "",
      sectionId: "section_main",
    })),
  });
  expect(drafted.status, JSON.stringify(drafted.body)).toBe(200);
  const { revision } = await readMenuDraftAs(base, owner.session);
  expect(await liveMenu()).toBeUndefined();

  const asked = await publish(staff, revision);
  expect(asked.status, JSON.stringify(asked.body)).toBe(202);
  expect(asked.body).toMatchObject({ decision: { level: 3 } });
  expect((await publish(staff, revision)).status).toBe(202);
  expect(await liveMenu()).toBeUndefined();

  const [pageCard, ...others] = await waitingOperations(fixture, admin);
  expect(others).toEqual([]);
  expect(pageCard).toMatchObject({
    operation: "cafe_menu.publish",
    level: 3,
    facts: [
      { label: { en: "Items on the menu" }, before: "0", after: "2" },
      {
        label: { en: "New on the menu" },
        after: ITEMS.join(", "),
        written: true,
      },
    ],
  });
  if (pageCard === undefined) throw new Error("No card of the publication");
  expect((await waitingOperations(fixture, owner)).map(({ id }) => id)).toEqual(
    [pageCard.id],
  );
  for (const person of [staff, barista, viewer])
    expect(await waitingOperations(fixture, person)).toEqual([]);

  const refusedAnswers: number[] = [];
  for (const person of [barista, staff, viewer]) {
    const answer = await decideOperation(fixture, person, pageCard, "allow");
    expect(answer.status).not.toBe(200);
    expect(answer.status).not.toBe(202);
    refusedAnswers.push(answer.status);
  }
  expect(await liveMenu()).toBeUndefined();

  await setRole(fixture, staff, "viewer");
  const stopped = await decideOperation(fixture, admin, pageCard, "allow");
  expect(stopped.status, JSON.stringify(stopped.body)).toBe(409);
  expect(stopped.body).toMatchObject({ error: "operation_asker_role_lost" });
  expect(await liveMenu()).toBeUndefined();
  expect(await waitingOperations(fixture, owner)).toEqual([]);

  scripts.PUBLISH = {
    tool: "cafe_menu_publish",
    args: { documentRevision: revision, hours: { kind: "keep" } },
  };
  await chatAtRegister(fixture, barista, "PUBLISH");
  const staged = toolValue(journey.outputs.PUBLISH ?? "");
  expect(staged).toMatchObject({
    kind: "operation_staged",
    operation: "cafe_menu.publish",
    waitsFor: "a person with the admin role or higher",
    facts: [
      { label: "Items on the menu", before: "0", after: "2" },
      { label: "New on the menu", before: null, after: null },
    ],
  });
  expect(journey.outputs.PUBLISH).toContain(
    "Only a person with the admin role or higher can allow it",
  );
  expect(journey.outputs.PUBLISH).not.toContain(ITEMS[0]);
  expect(await waitingOperations(fixture, barista)).toEqual([]);
  expect(await liveMenu()).toBeUndefined();

  const [agentCard] = await waitingOperations(fixture, admin);
  if (agentCard === undefined) throw new Error("No card of the agent");
  expect(agentCard.id).not.toBe(pageCard.id);
  const published = await decideOperation(fixture, admin, agentCard, "allow");
  expect(published.status, JSON.stringify(published.body)).toBe(200);
  expect(published.body).toMatchObject({
    outcome: { menuId: MENU_ID, revision: 1, entries: 2 },
  });
  await catalogSnapshotExpires();
  const guestMenu = await guestCafeMenu(MERCHANT_ID);
  expect(guestMenu.entries.map((entry) => entry.name).sort()).toEqual(
    [...ITEMS].sort(),
  );

  const pressed = await publish(admin, revision);
  expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
  expect(pressed.body).toMatchObject({ outcome: { revision: 2, entries: 2 } });
  expect((await liveMenu())?.revision).toBe(2);
  expect(await waitingOperations(fixture, owner)).toEqual([]);

  const tea = (await liveMenu())?.entries.find(
    (entry) => entry.menuEntryId !== "",
  );
  if (tea === undefined) throw new Error("The menu has no item");
  const priceNow = async (): Promise<number> => {
    const read = await providerClient().readStockSnapshot(MERCHANT_ID);
    if (!read.ok) throw new Error(JSON.stringify(read.error));
    const offer = read.value.commerce.resources.offers.find(
      (candidate) => candidate.id === tea.offerId,
    );
    if (offer === undefined) throw new Error("The item has no offer");
    return Number(offer.price.amountMinor);
  };
  const before = await priceNow();
  expect(before).not.toBe(NEW_PRICE);
  scripts.PRICE = {
    tool: "menu_item_price_change",
    args: {
      itemId: tea.menuEntryId,
      priceMinor: NEW_PRICE,
      deal: false,
      expectedPriceMinor: null,
    },
  };
  await chatAtRegister(fixture, barista, "PRICE");
  expect(toolValue(journey.outputs.PRICE ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "menu_item_price.change",
    waitsFor: "a person with the admin role or higher",
  });
  expect(await priceNow()).toBe(before);
  const [priceCard] = await waitingOperations(fixture, owner);
  expect(priceCard).toMatchObject({
    operation: "menu_item_price.change",
    level: 3,
    facts: [
      { label: { en: "Menu item" }, written: true },
      { label: { en: "Price" } },
    ],
  });
  if (priceCard === undefined) throw new Error("No card of the price");
  expect(
    (await decideOperation(fixture, barista, priceCard, "allow")).status,
  ).not.toBe(200);
  expect(await priceNow()).toBe(before);
  const priced = await decideOperation(fixture, owner, priceCard, "allow");
  expect(priced.status, JSON.stringify(priced.body)).toBe(200);
  expect(priced.body).toMatchObject({
    outcome: { priceMinor: NEW_PRICE, wasPriceMinor: null, changed: true },
  });
  expect(await priceNow()).toBe(NEW_PRICE);

  scripts.DEAL = {
    tool: "menu_item_price_change",
    args: {
      itemId: tea.menuEntryId,
      priceMinor: NEW_PRICE - 100,
      deal: true,
      expectedPriceMinor: null,
    },
  };
  await chatDirect(fixture, owner, "DEAL");
  const [dealCard] = await waitingOperations(fixture, owner);
  if (dealCard === undefined) throw new Error("No card of the deal");
  expect(dealCard).toMatchObject({
    facts: [
      { label: { en: "Menu item" } },
      { label: { en: "Price" } },
      { label: { en: "Earlier price on the boards" }, before: { en: "none" } },
    ],
  });
  const deal = await decideOperation(fixture, owner, dealCard, "allow");
  expect(deal.body).toMatchObject({
    outcome: {
      priceMinor: NEW_PRICE - 100,
      wasPriceMinor: NEW_PRICE,
      changed: true,
    },
  });
  expect(await priceNow()).toBe(NEW_PRICE - 100);

  const lines = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };
  expect(lines.agent).toEqual(
    expect.arrayContaining([
      { operation: "cafe_menu.publish", status: "done", n: 1 },
      { operation: "menu_item_price.change", status: "done", n: 2 },
    ]),
  );
  expect(lines.page).toEqual(
    expect.arrayContaining([
      { operation: "cafe_menu.publish", status: "done", n: 1 },
      { operation: "cafe_menu.publish", status: "failed", n: 1 },
    ]),
  );

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/operations/cafe-menu-roles.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          cards: { page: pageCard, agent: agentCard, price: priceCard },
          refusedAnswers,
          stopped: stopped.body,
          agent: staged,
          published: published.body,
          pressedByAdmin: pressed.body,
          price: { before, after: priced.body, deal: deal.body },
          lines,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}

async function setRole(
  { organisationId }: MemoryFixture,
  person: Member,
  role: "viewer" | "operator",
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, organisationId, person.userId)
    .run();
}
