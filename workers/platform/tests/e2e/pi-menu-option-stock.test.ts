// Plan 108 phase 3: the stock effect of an option. A draft of phase 2 holds
// the shop's milk choice with no stock effect and no stock flag; when the
// owner opens it, one update brings the live adjustments, and a later open
// writes nothing. Sous Chef, in the owner's chat, reads the stock items, adds
// ミルクの種類 with オーツミルク +¥100 that uses 210 ml less whole milk and
// 210 ml more oat milk, and links it to the latte. The owner publishes: the
// milk choice of phase 2 needs no new revision, and the new group is
// written. A guest orders a latte with oat milk and one without, and the
// order lines need 210 ml more oat milk and 210 ml less whole milk. With
// pack prices for both milks, Costs & margins gives the option's cost and
// contribution change. Sous Chef then sets grams on the milk: the next
// publication is refused with menu_option_stock_invalid and Commerce gets
// no new group revision and no new menu revision.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import * as Y from "yjs";
import { isRecord } from "@kiji-kinetics/std";
import {
  calculateBakeryCostsAndMargins,
  calculateProductOptions,
  parseCostsOverview,
  type CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";
import {
  MenuDraftDoc,
  menuDraftDocument,
} from "@kiji-kinetics/menu-draft-crdt";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import {
  priceChangeText,
  type CafeOptionPriceChange,
} from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { enableCapability, mutationHeaders } from "./access-route-support";
import {
  publishMenuDraftAs,
  readMenuDraftAs,
  submitMenuDraft,
  syncMenuDraft,
} from "./cafe-menu-journey-support";
import { placePickupOrder } from "./cafe-order-support";
import { commerceHeaders } from "./commerce-support";
import { closeSocket, openSocket } from "./hibernatable-socket-support";
import {
  menuDraftEditArgs,
  menuDraftReadCall,
  toolOutput,
} from "./menu-board-journey-support";
import { network } from "./network";
import { givePortalHandles } from "./permission-request-support";
import {
  MERCHANT,
  installEffectAuthority,
  providerClient,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  createRequiredGrant,
  discoverSlackChannel,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
  slackSimulator,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuOptionStock?: Record<string, unknown>;
  }
}

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const MENU_ID = "menu_cafe_main";
const SECTION = "section_main";
const LATTE = "item_sesame_latte";
const TEA = "item_taro_tea";
const SEEDED_GROUP = "modifier_group_milk";
const SEEDED_OAT = "modifier_option_oat_milk";
const WHOLE_MILK = "inventory_whole_milk";
const OAT_MILK = "inventory_oat_milk";
const BUYER_EMAIL = "buyer-private@example.test";

/** What the model script learns from the tool results. */
type Script = { groupId: string; optionId: string };

it("fills the stock effect of a phase 2 draft once, publishes Sous Chef's oat milk swap, changes the order stock and the option's margin, and refuses grams of milk", async ({
  task,
}) => {
  const fixture = await installSlackActorFixture();
  const slack = slackSimulator();
  const requests: Record<string, unknown>[] = [];
  const script: Script = { groupId: "", optionId: "" };
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      respond.bind(null, requests, script),
    ),
  );
  const session = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  await givePortalHandles(ORGANISATION_ID);
  await discoverSlackChannel("public_channel", Date.now() - 60_000);
  for (const capabilityId of [
    "commerce.menu_draft.read",
    "commerce.menu_draft.edit",
  ]) {
    await enableCapability(ORGANISATION_ID, session, capabilityId);
    await createRequiredGrant({
      grantId: `grant_pi_menu_option_stock_${capabilityId.replaceAll(".", "_")}`,
      subject: { kind: "organisation_role", role: "owner" },
      target: {
        kind: "platform_capability",
        capabilityId,
        capabilityVersion: 1,
      },
      now: Date.now(),
    });
  }
  const admin = providerClient();
  const shop = await admin.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!shop.ok) throw new Error(JSON.stringify(shop.error));
  const productOf = (title: string): string => {
    const product = shop.value.resources.products.find(
      (candidate) => candidate.title === title,
    );
    if (product === undefined) throw new Error(`No product ${title}`);
    return product.id;
  };
  const latteProduct = productOf("Sesame Latte");

  // 1. Seed input: a draft as phase 2 left it. The milk tea has the shop's
  //    milk choice, whose oat milk has no stock key, and the menu has the
  //    options flag but no stock flag.
  await withDraft(session, async (socket, draft) => {
    for (const [order, item] of [
      {
        id: TEA,
        productId: productOf("Taro Milk Tea"),
        name: "タロイモミルクティー",
      },
      { id: LATTE, productId: latteProduct, name: "ごまラテ" },
    ].entries())
      await submitMenuDraft(
        socket,
        `add-${item.id}`,
        draft.addItem({
          id: item.id,
          productId: item.productId,
          displayName: item.name,
          description: "",
          placement: { sectionId: SECTION, order },
        }),
      );
    await submitMenuDraft(socket, "phase-2-options", phaseTwoOptions(draft));
  });
  const seeded = await readMenuDraftAs(BASE, session);
  const seededOat = seeded.draft.optionGroups?.[0]?.options[0];
  expect(seededOat).toEqual({
    id: SEEDED_OAT,
    name: "Oat milk",
    price: 100,
    order: 0,
  });

  // 2. The owner opens the draft: one update brings the stock effect of
  //    the latest Commerce revision. A second open writes nothing.
  await withDraft(session, async () => undefined);
  const filled = await readMenuDraftAs(BASE, session);
  expect(filled.revision).toBe(seeded.revision + 1);
  const filledOat = filled.draft.optionGroups?.[0]?.options[0];
  expect(filledOat?.stock).toEqual([
    {
      kind: "reduce",
      inventoryItemId: WHOLE_MILK,
      quantity: { amount: 210, scale: 0, unit: "milliliter" },
    },
    {
      kind: "add",
      inventoryItemId: OAT_MILK,
      quantity: { amount: 210, scale: 0, unit: "milliliter" },
    },
  ]);
  await withDraft(session, async () => undefined);
  expect((await readMenuDraftAs(BASE, session)).revision).toBe(filled.revision);

  // 3. Sous Chef reads the stock items, adds the milk choice with its stock
  //    effect and links it to the latte.
  await sendListingMessage(
    "app_mention",
    "EvPiMenuOptionStock",
    ROOT_TS,
    "<@U0PANTRY> Add ミルクの種類 to the sesame latte: オーツミルク for +¥100, which uses 210 ml oat milk instead of 210 ml whole milk.",
  );
  await expect
    .poll(() => delivered(slack), { timeout: 40_000 })
    .toContain("PI_MENU_OPTION_STOCK_READY");
  const edited = await readMenuDraftAs(BASE, session);
  const added = edited.draft.optionGroups?.find(
    (group) => group.id === script.groupId,
  );
  expect(added).toMatchObject({
    name: "ミルクの種類",
    options: [
      {
        id: script.optionId,
        name: "オーツミルク",
        price: 100,
        stock: [
          {
            kind: "reduce",
            inventoryItemId: WHOLE_MILK,
            quantity: { amount: 210, scale: 0, unit: "milliliter" },
          },
          {
            kind: "add",
            inventoryItemId: OAT_MILK,
            quantity: { amount: 210, scale: 0, unit: "milliliter" },
          },
        ],
      },
    ],
  });
  expect(
    edited.draft.items.find((item) => item.id === LATTE)?.optionGroupIds,
  ).toEqual([script.groupId]);

  // 4. The owner publishes in the Portal. The new group is written; the
  //    filled milk choice equals its Commerce revision, so it is not.
  const published = await publishMenuDraftAs(BASE, session, edited.revision);
  expect(published.status, JSON.stringify(published.body)).toBe(200);
  expect(priceChangesOf(published.body).map(priceChangeText)).toEqual([
    "オーツミルク: ¥100 (new)",
  ]);
  const afterPublication = await requiredStock(admin);
  expect(groupRevisions(afterPublication, SEEDED_GROUP)).toEqual([1]);
  expect(groupRevisions(afterPublication, script.groupId)).toEqual([1]);
  const written =
    afterPublication.foodService.resources.modifierGroupRevisions.find(
      (group) => group.modifierGroupId === script.groupId,
    );
  expect(written?.options[0]?.requirementAdjustments).toEqual(filledOat?.stock);

  // 5. A guest orders a latte with oat milk and a plain one. The oat milk
  //    line needs 210 ml more oat milk and 210 ml less whole milk.
  const withOat = await orderLatte([script.optionId], "stock-oat");
  const plain = await orderLatte([], "stock-plain");
  const orders = await admin.readSnapshot(MERCHANT);
  if (!orders.ok) throw new Error(JSON.stringify(orders.error));
  const oatLine = lineRequirements(
    orders.value.resources.orders,
    withOat.orderId,
  );
  const plainLine = lineRequirements(
    orders.value.resources.orders,
    plain.orderId,
  );
  expect((oatLine[OAT_MILK] ?? 0) - (plainLine[OAT_MILK] ?? 0)).toBe(210);
  expect((plainLine[WHOLE_MILK] ?? 0) - (oatLine[WHOLE_MILK] ?? 0)).toBe(210);
  const otherItems = (line: Readonly<Record<string, number>>) =>
    Object.fromEntries(
      Object.entries(line).filter(
        ([id]) => id !== OAT_MILK && id !== WHOLE_MILK,
      ),
    );
  expect(otherItems(oatLine)).toEqual(otherItems(plainLine));

  // 6. The owner saves pack prices for both milks. Costs & margins, put
  //    through the page's calculation, gives the option's cost change
  //    (oat milk per ml − whole milk per ml) × 210 and its contribution.
  await savePackPrice(session, WHOLE_MILK, 1_000, 200);
  await savePackPrice(session, OAT_MILK, 1_000, 300);
  const overview = await readCosts(session);
  const calculation = calculateBakeryCostsAndMargins({ overview });
  const latteOptions = calculateProductOptions(
    overview.options,
    latteProduct,
    calculation,
  );
  const oatOption = latteOptions.find(
    (option) => option.optionId === script.optionId,
  );
  if (oatOption === undefined)
    throw new Error(JSON.stringify(overview.options));
  const costPerMl = (packPriceMinor: number) => packPriceMinor / 1_000;
  expect(
    oatOption.lines.map((line) => [
      line.kind,
      line.inventoryItemId,
      line.quantity,
      line.unit,
    ]),
  ).toEqual([
    ["reduce", WHOLE_MILK, 210, "milliliter"],
    ["add", OAT_MILK, 210, "milliliter"],
  ]);
  expect(oatOption.costDeltaMinor).toBeCloseTo(
    (costPerMl(300) - costPerMl(200)) * 210,
    6,
  );
  const { includedTaxBps, channelFeeBps } = calculation.assumptions;
  const netPriceDelta =
    100 -
    (includedTaxBps > 0
      ? Math.round((100 * includedTaxBps) / (10_000 + includedTaxBps))
      : 0) -
    (100 * channelFeeBps) / 10_000;
  expect(oatOption.netPriceDeltaMinor).toBeCloseTo(netPriceDelta, 6);
  expect(oatOption.contributionDeltaMinor).toBeCloseTo(netPriceDelta - 21, 6);
  expect(oatOption.missingCostItemIds).toEqual([]);

  // 7. Sous Chef sets grams on the whole milk. The draft takes it, but the
  //    publication is refused and Commerce gets nothing.
  await sendListingMessage(
    "message",
    "EvPiMenuOptionGrams",
    "1710000300.000100",
    "Count the whole milk of the oat milk option in grams.",
    ROOT_TS,
  );
  await expect
    .poll(() => delivered(slack), { timeout: 40_000 })
    .toContain("PI_MENU_OPTION_GRAMS_SET");
  const grams = await readMenuDraftAs(BASE, session);
  const refused = await publishMenuDraftAs(BASE, session, grams.revision);
  expect(refused).toEqual({
    status: 409,
    body: {
      ok: false,
      error: "menu_option_stock_invalid",
      options: ["オーツミルク"],
    },
  });
  const afterRefusal = await requiredStock(admin);
  expect(groupRevisions(afterRefusal, script.groupId)).toEqual([1]);
  expect(menuRevision(afterRefusal)).toBe(menuRevision(afterPublication));

  task.meta.menuOptionStock = {
    fill: {
      seededRevision: seeded.revision,
      filledRevision: filled.revision,
      seededOption: seededOat,
      filledOption: filledOat,
    },
    sousChefOption: added?.options[0] ?? null,
    publication: isRecord(published.body) ? published.body.menu : null,
    commerceGroupRevisions: {
      [SEEDED_GROUP]: groupRevisions(afterPublication, SEEDED_GROUP),
      [script.groupId]: groupRevisions(afterPublication, script.groupId),
    },
    orderLineRequirements: { withOat: oatLine, plain: plainLine },
    costs: {
      assumptions: { includedTaxBps, channelFeeBps },
      option: oatOption,
    },
    refusal: refused.body,
    menuRevision: menuRevision(afterRefusal),
    agentCalls: requests.length,
  };
  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-108/pi-menu-option-stock.json",
    { method: "PUT", body: JSON.stringify(task.meta.menuOptionStock) },
  );
  expect(artifact.status).toBe(200);
}, 180_000);

async function respond(
  requests: Record<string, unknown>[],
  script: Script,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid menu model request");
  requests.push(body);
  const last = toolOutput(body);
  switch (requests.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_draft_read menu_draft_edit", limit: 2 },
        "pi_menu_option_stock_discover",
      );
    case 2:
      return openRouterToolCall(
        "menu_draft_read",
        { stockItems: true },
        "pi_menu_option_stock_read",
      );
    case 3: {
      // The read gives the stock items, and the filled milk choice in the
      // shape that set_option_stock takes.
      const read: unknown = JSON.parse(last);
      if (!isRecord(read) || !isRecord(read.draft))
        throw new Error(`No menu in ${last}`);
      expect(read.stockItems).toEqual(
        expect.arrayContaining([
          { id: WHOLE_MILK, name: "Whole milk", unit: "milliliter" },
          { id: OAT_MILK, name: "Oat milk", unit: "milliliter" },
        ]),
      );
      expect(read.draft.optionGroups).toMatchObject([
        {
          id: SEEDED_GROUP,
          options: [
            {
              id: SEEDED_OAT,
              stock: [
                {
                  kind: "reduce",
                  inventoryItemId: WHOLE_MILK,
                  quantity: "210",
                  unit: "milliliter",
                },
                {
                  kind: "add",
                  inventoryItemId: OAT_MILK,
                  quantity: "210",
                  unit: "milliliter",
                },
              ],
            },
          ],
        },
      ]);
      return editCall("pi_menu_option_stock_group", {
        kind: "add_option_group",
        title: "ミルクの種類",
        minimum: 0,
        maximum: 1,
      });
    }
    // An edit answers with its record. A read gives each new id.
    case 4:
      return menuDraftReadCall("pi_menu_option_stock_read_group");
    case 5:
      script.groupId = groupNamed(last, "ミルクの種類").id;
      return editCall("pi_menu_option_stock_option", {
        kind: "add_option",
        groupId: script.groupId,
        title: "オーツミルク",
        price: 100,
      });
    case 6:
      return menuDraftReadCall("pi_menu_option_stock_read_option");
    case 7: {
      const option = groupNamed(last, "ミルクの種類").options.find(
        (candidate) => candidate.name === "オーツミルク",
      );
      if (option === undefined) throw new Error(`No oat milk in ${last}`);
      script.optionId = option.id;
      return editCall("pi_menu_option_stock_set", {
        kind: "set_option_stock",
        groupId: script.groupId,
        optionId: script.optionId,
        stock: [
          {
            kind: "reduce",
            inventoryItemId: WHOLE_MILK,
            quantity: "210",
            unit: "milliliter",
          },
          {
            kind: "add",
            inventoryItemId: OAT_MILK,
            quantity: "210",
            unit: "milliliter",
          },
        ],
      });
    }
    case 8:
      return editCall("pi_menu_option_stock_link", {
        kind: "set_item_option_groups",
        itemId: LATTE,
        groupIds: [script.groupId],
      });
    case 9:
      expect(JSON.parse(last)).toMatchObject({
        kind: "operation_done",
        outcome: { changed: true },
      });
      return menuDraftReadCall("pi_menu_option_stock_read_link");
    case 10:
      expect(last).toContain(script.groupId);
      return openRouterText(
        "PI_MENU_OPTION_STOCK_READY",
        "pi_menu_option_stock_done",
      );
    case 11:
      return editCall("pi_menu_option_stock_grams", {
        kind: "set_option_stock",
        groupId: script.groupId,
        optionId: script.optionId,
        stock: [
          {
            kind: "reduce",
            inventoryItemId: WHOLE_MILK,
            quantity: "210",
            unit: "gram",
          },
          {
            kind: "add",
            inventoryItemId: OAT_MILK,
            quantity: "210",
            unit: "milliliter",
          },
        ],
      });
    case 12:
      return openRouterText(
        "PI_MENU_OPTION_GRAMS_SET",
        "pi_menu_option_grams_done",
      );
    default:
      throw new Error(`Unexpected menu model request ${requests.length}`);
  }
}

function editCall(
  callId: string,
  fields: Readonly<Record<string, unknown>>,
): Response {
  return openRouterToolCall(
    "menu_draft_edit",
    menuDraftEditArgs(fields),
    callId,
  );
}

/** A group of the draft that a read returned, by its name. */
function groupNamed(
  toolText: string,
  name: string,
): Readonly<{
  id: string;
  options: readonly Readonly<{ id: string; name: string }>[];
}> {
  const parsed: unknown = JSON.parse(toolText);
  const groups =
    isRecord(parsed) &&
    isRecord(parsed.draft) &&
    Array.isArray(parsed.draft.optionGroups)
      ? (parsed.draft.optionGroups as unknown[])
      : [];
  for (const group of groups)
    if (
      isRecord(group) &&
      group.name === name &&
      typeof group.id === "string" &&
      Array.isArray(group.options)
    )
      return {
        id: group.id,
        options: group.options.flatMap((option: unknown) =>
          isRecord(option) &&
          typeof option.id === "string" &&
          typeof option.name === "string"
            ? [{ id: option.id, name: option.name }]
            : [],
        ),
      };
  throw new Error(`No group ${name} in ${toolText}`);
}

/**
 * The options of the draft as phase 2 wrote them: the shop's milk choice on
 * the milk tea, an oat milk with no stock key, and the options flag alone.
 */
function phaseTwoOptions(draft: MenuDraftDoc) {
  const state = draft.state();
  if (!state.ok) throw new Error(state.error.code);
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state.value.encode());
    const before = Y.encodeStateVector(doc);
    doc.transact(() => {
      const group = new Y.Map<unknown>();
      doc.getMap("optionGroups").set(SEEDED_GROUP, group);
      group.set("name", "Milk");
      group.set("order", 0);
      group.set("minimum", 0);
      group.set("maximum", 1);
      const options = new Y.Map<unknown>();
      group.set("options", options);
      const oat = new Y.Map<unknown>();
      options.set(SEEDED_OAT, oat);
      oat.set("name", "Oat milk");
      oat.set("price", 100);
      oat.set("order", 0);
      const tea = doc.getMap("items").get(TEA);
      if (!(tea instanceof Y.Map)) throw new Error("No milk tea in the draft");
      tea.set("optionGroupIds", [SEEDED_GROUP]);
      doc.getMap("menu").set("optionsInDraft", true);
    });
    return menuDraftDocument.parseUpdate(Y.encodeStateAsUpdate(doc, before));
  } finally {
    doc.destroy();
  }
}

/** The owner's Menu items sheet: an open draft socket and its replica. */
async function withDraft<T>(
  session: IssuedControlSession,
  use: (socket: WebSocket, draft: MenuDraftDoc) => Promise<T>,
): Promise<T> {
  const socket = await openSocket(
    `${BASE}/collaboration/menu-draft/socket`,
    session,
  );
  const draft = MenuDraftDoc.createReplica();
  try {
    await syncMenuDraft(socket, draft);
    return await use(socket, draft);
  } finally {
    draft.destroy();
    await closeSocket(socket);
  }
}

/** One paid QR order of one latte. */
function orderLatte(optionIds: readonly string[], key: string) {
  return placePickupOrder(
    MERCHANT,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: MENU_ID,
        menuEntryId: LATTE,
        modifierOptionIds: [...optionIds],
        quantity: 1,
      },
    ],
    { key, email: BUYER_EMAIL },
  );
}

/** The inventory requirements of an order's one line, by item, in base units. */
function lineRequirements(
  orders: readonly Readonly<{
    id: string;
    lineItems: readonly Readonly<{ source: unknown }>[];
  }>[],
  orderId: string,
): Readonly<Record<string, number>> {
  const source = orders.find((order) => order.id === orderId)?.lineItems[0]
    ?.source;
  if (
    !isRecord(source) ||
    source.kind !== "food_service" ||
    !isRecord(source.inventory) ||
    source.inventory.kind !== "requirements" ||
    !Array.isArray(source.inventory.items)
  )
    throw new Error(`No requirements on ${orderId}: ${JSON.stringify(source)}`);
  const requirements: Record<string, number> = {};
  for (const item of source.inventory.items as unknown[]) {
    if (
      !isRecord(item) ||
      typeof item.inventoryItemId !== "string" ||
      !isRecord(item.quantity)
    )
      throw new Error(JSON.stringify(item));
    requirements[item.inventoryItemId] =
      Number(item.quantity.amount) / 10 ** Number(item.quantity.scale);
  }
  return requirements;
}

async function requiredStock(admin: ReturnType<typeof providerClient>) {
  const stock = await admin.readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  return stock.value;
}

function groupRevisions(
  stock: Awaited<ReturnType<typeof requiredStock>>,
  groupId: string,
): readonly number[] {
  return stock.foodService.resources.modifierGroupRevisions
    .filter((group) => group.modifierGroupId === groupId)
    .map((group) => group.revision);
}

function menuRevision(
  stock: Awaited<ReturnType<typeof requiredStock>>,
): number | undefined {
  return stock.foodService.resources.menus.find(
    (menu) => menu.menuId === MENU_ID,
  )?.revision;
}

/** The owner saves a supplier pack price in Costs & margins. */
async function savePackPrice(
  session: IssuedControlSession,
  inventoryItemId: string,
  packQuantity: number,
  packPriceMinor: number,
): Promise<void> {
  const overview = await readCosts(session);
  const item = overview.items.find(
    (candidate) => candidate.id === inventoryItemId,
  );
  if (item === undefined) throw new Error(`No stock item ${inventoryItemId}`);
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", crypto.randomUUID());
  // A pack price is an operation (FND-12).
  const response = await exports.default.fetch(
    `${BASE}/operations/supply_cost.save`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        input: {
          inventoryItemId,
          expectedEntryRevision: item.costTerms?.entryRevision ?? null,
          currency: "JPY",
          packQuantity,
          packUnit: "milliliter",
          packPriceMinor,
          supplierId: null,
          bulkTier: null,
          notes: null,
        },
      }),
    },
  );
  expect(response.status, await response.clone().text()).toBe(200);
}

async function readCosts(
  session: IssuedControlSession,
): Promise<CostsOverview> {
  const response = await exports.default.fetch(`${BASE}/commerce/costs`, {
    headers: mutationHeaders(session),
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return parseCostsOverview(await response.json());
}

function priceChangesOf(body: unknown): readonly CafeOptionPriceChange[] {
  if (
    !isRecord(body) ||
    !isRecord(body.menu) ||
    !Array.isArray(body.menu.priceChanges)
  )
    throw new Error(`No price changes in ${JSON.stringify(body)}`);
  return body.menu.priceChanges as CafeOptionPriceChange[];
}

function delivered(slack: ReturnType<typeof slackSimulator>): string {
  return slack.messages.map((message) => message.text).join("\n");
}
