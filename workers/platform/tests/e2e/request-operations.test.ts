// The requests of a café through the gate (FND-12): a production request,
// its next step and the order of a purchase request are operations, and the
// Stock pages and the chat agent are two of their callers.
//
// An operator asks the kitchen for 24 sesame cookies on the page. The same
// request a second time makes no second one, an ingredient is refused, and a
// viewer changes nothing. An administrator then tells the agent to move the
// request. The agent reads the requests, asks for a step that the request
// cannot take, hears why, and asks for the right one. The request keeps its
// status until she allows the card. She then tells the agent that the flour
// is ordered. The agent names the purchase request alone: the server keeps
// its number and reads each revision. The same order from the page changes
// nothing, and a page that looked before the order is refused.
//
// The model answers from a script and only chooses the tool calls. Product
// code finds the position, the recipe and the lists, makes the card, asks the
// person and runs the change in the commerce engine of the test.
// The artifact is `output/operations/requests.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { parseInventoryReceiptContext } from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { ask } from "./chat-permission-support";
import { pageOnScreen } from "./read-journey-support";
import { ChatSteps, heard } from "./chat-steps-support";
import { trustShopDeliveries } from "./commerce-journey-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT = "merchant_request_operations";
const LOCATION = "location_cafe";
const DAY = 86_400_000;

it(
  "asks the kitchen for a product, moves the request and records an order the same way for the Stock pages and the chat agent",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "requests", "operator");
    await openDemoShop(owner, MERCHANT);
    await trustShopDeliveries(MERCHANT);
    await grantToRoles(
      owner,
      [
        CAPABILITY_KEYS.commerceStockRequestChange,
        CAPABILITY_KEYS.commerceSupplierCreate,
      ],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    const base = `${controlBase(organisationId)}/commerce`;
    const post = async (path: string, body: unknown): Promise<void> => {
      const sent = await send(`${base}/${path}`, owner.session, "POST", body);
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    };
    /** What the Production requests page lists. */
    const requests = async (person: Member = operator) => {
      const read = await send(
        `${base}/inventory/production-requests`,
        person.session,
        "GET",
      );
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      const demand = isRecord(read.body) ? read.body.demand : null;
      const listed =
        isRecord(demand) && Array.isArray(demand.requests)
          ? (demand.requests as Record<string, unknown>[])
          : [];
      return listed.map(({ id, status, revision }) => ({
        id: String(id),
        status: String(status),
        revision: Number(revision),
      }));
    };
    const onlyCard = async (): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, admin);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error("No card waits");
      return card;
    };
    const results: Record<string, unknown> = {};
    const shop = await cookieAndFlour();
    await post("inventory/production-requests", { kind: "setup" });

    // 1. The page. The operator asks for 24 cookies. The server finds the
    //    position and the recipe. An ingredient and a viewer are refused, and
    //    the same request a second time makes no second one.
    const wanted = {
      inventoryItemId: shop.cookieItemId,
      locationId: LOCATION,
      quantity: "24",
      neededBy: new Date(Date.now() + 2 * DAY).toISOString(),
      recipeId: null,
    };
    const ofFlour = await operate(
      fixture,
      operator,
      "production_request.create",
      { ...wanted, inventoryItemId: shop.flourItemId },
    );
    expect(ofFlour.status).toBe(422);
    expect(ofFlour.body).toMatchObject({
      error: "production_item_not_made",
      words: { ja: expect.stringContaining("完成品") },
    });
    const byViewer = await operate(
      fixture,
      fixture.viewer,
      "production_request.create",
      wanted,
    );
    expect(byViewer.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect(await requests()).toEqual([]);
    const created = await operate(
      fixture,
      operator,
      "production_request.create",
      wanted,
      "requests-page-create",
    );
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({
      ok: true,
      outcome: {
        inventoryItemId: shop.cookieItemId,
        locationId: LOCATION,
        recipeId: "recipe_sesame_cookie_stocked",
      },
      said: { en: "The production request is with the kitchen." },
    });
    const again = await operate(
      fixture,
      operator,
      "production_request.create",
      wanted,
      "requests-page-create",
    );
    expect(again.body).toEqual(created.body);
    const [request, ...moreRequests] = await requests();
    expect(moreRequests).toEqual([]);
    expect(request).toMatchObject({ status: "requested" });
    if (request === undefined) throw new Error("No production request");
    results.page = { created: created.body };

    // 2. The chat agent. The administrator wants the request in the plan of
    //    the kitchen. The agent reads the requests, asks to schedule one that
    //    is not accepted, hears why, and asks to accept it. The request keeps
    //    its status until she allows the card.
    const chat = newConversationId();
    await createConversation(admin, chat, fixture.route);
    const step = { requestId: request.id, expectedRevision: null };
    await model.turn(fixture, admin, chat, "Take the cookie request.", [
      model.find("production_requests_read"),
      model.call("production_requests_read", { status: "requested" }),
      model.find("production_request_advance"),
      model.call("production_request_advance", {
        ...step,
        status: "scheduled",
      }),
      heard(
        "cannot take that step",
        model.call("production_request_advance", {
          ...step,
          status: "accepted",
        }),
      ),
      model.reply("The card waits for you."),
    ]);
    expect(model.lastOutput()).toContain("operation_staged");
    const acceptCard = await onlyCard();
    expect(acceptCard).toMatchObject({
      operation: "production_request.advance",
      level: 2,
      facts: [
        { label: { en: "Item" }, written: true },
        { label: { en: "Quantity" }, before: "24 each", after: "24 each" },
        {
          label: { en: "Status" },
          before: { en: "requested" },
          after: { en: "accepted", ja: "受付済み" },
        },
      ],
    });
    expect(await requests()).toMatchObject([{ status: "requested" }]);
    // The card is for the person who asked.
    expect(
      (await decideOperation(fixture, operator, acceptCard, "allow")).status,
    ).toBe(404);
    model.add(model.tell("The kitchen has the request."));
    const accepted = await decideOperation(fixture, admin, acceptCard, "allow");
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(accepted.body).toMatchObject({
      outcome: { requestId: request.id, status: "accepted", changed: true },
    });
    await model.settled(admin, chat);
    expect(await requests()).toMatchObject([{ status: "accepted" }]);
    await model.turn(fixture, admin, chat, "Accept that cookie request.", [
      model.find("production_request_advance"),
      model.call("production_request_advance", { ...step, status: "accepted" }),
      model.reply("The kitchen already accepted it."),
    ]);
    results.repeatAcceptance = model.lastValue();
    expect(results.repeatAcceptance).toMatchObject({
      kind: "operation_done",
      outcome: { requestId: request.id, status: "accepted", changed: false },
    });
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    // The page of a person who saw the request before that step: the same
    // step is made already, and the next step names the request that she saw.
    const sameStep = await operate(
      fixture,
      operator,
      "production_request.advance",
      { ...step, status: "accepted", expectedRevision: request.revision },
    );
    expect(sameStep.body).toMatchObject({
      outcome: { status: "accepted", changed: false },
    });
    const lateStep = await operate(
      fixture,
      operator,
      "production_request.advance",
      { ...step, status: "scheduled", expectedRevision: request.revision },
    );
    expect(lateStep.status).toBe(409);
    expect(lateStep.body).toMatchObject({ error: "request_changed" });
    // An operator opens a private chat from Production requests.
    const operatorChat = newConversationId();
    const production = pageOnScreen(
      "production-requests",
      null,
      "kitchen-tablet",
    );
    const welcome = await send(
      `${controlBase(organisationId)}/chat?page=production-requests`,
      operator.session,
      "GET",
    );
    expect(welcome.body).toMatchObject({
      model: { kind: "ready" },
      conversations: [],
      projectDirectory: [],
    });
    model.add(
      model.find("production_requests_read"),
      model.call("production_requests_read", { status: "accepted" }),
      model.reply("The kitchen accepted the cookie request."),
    );
    await ask(
      operator,
      fixture.paths.chat,
      operatorChat,
      fixture.route.model,
      "What did we accept?",
      "accepted",
      production,
    );
    await model.settled(operator, operatorChat);
    expect(model.lastOutput()).toContain(request.id);
    model.add(
      model.find("production_request_advance"),
      model.call("production_request_advance", {
        ...step,
        status: "scheduled",
      }),
      model.reply("Confirm the schedule."),
    );
    await ask(
      operator,
      fixture.paths.chat,
      operatorChat,
      fixture.route.model,
      "Schedule the cookies.",
      "schedule",
      production,
    );
    await model.settled(operator, operatorChat);
    const [scheduleCard] = await waitingOperations(fixture, operator);
    if (scheduleCard === undefined)
      throw new Error("The operator has no schedule card");
    const thread = await send(
      `${controlBase(organisationId)}/chat?conversation=${operatorChat}`,
      operator.session,
      "GET",
    );
    expect(thread.body).toMatchObject({
      operationDecisions: [{ id: scheduleCard.id, mayDecide: true }],
      conversations: [{ id: operatorChat }],
      projectDirectory: [],
    });
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    // Another baker schedules the batch while the chat card is open.
    const scheduled = await operate(
      fixture,
      admin,
      "production_request.advance",
      { ...step, status: "scheduled" },
    );
    expect(scheduled.status, JSON.stringify(scheduled.body)).toBe(200);
    expect(await requests()).toMatchObject([{ status: "scheduled" }]);
    const alreadyScheduled = await decideOperation(
      fixture,
      operator,
      scheduleCard,
      "allow",
    );
    expect(alreadyScheduled.body).toMatchObject({
      outcome: { requestId: request.id, status: "scheduled", changed: false },
    });
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    results.operatorChat = {
      scheduleCard,
      scheduledByColleague: alreadyScheduled.body,
    };
    results.advance = { card: acceptCard, answer: accepted.body };

    // 3. The order. The flour is under its reorder point, so Purchasing has
    //    a request for it. The administrator tells the agent that she ordered
    //    it. A wrong id gets words that the agent can act on.
    const purchase = await openPurchase(owner, operator, shop);
    const expectedDeliveryAt = new Date(Date.now() + 3 * DAY).toISOString();
    const order = {
      requestId: purchase.id,
      owner: "Aki",
      expectedDeliveryAt,
      notes: "Two bags, by van.",
      expectedRevision: null,
    };
    await model.turn(fixture, admin, chat, "I ordered the flour.", [
      model.find("purchase_request_update"),
      model.call("purchase_request_update", {
        ...order,
        requestId: "purchase_nobody_made",
      }),
      heard(
        "no purchase request with that id",
        model.call("purchase_request_update", order),
      ),
      model.reply("The card waits for you."),
    ]);
    const orderCard = await onlyCard();
    expect(orderCard).toMatchObject({
      operation: "purchase_request.update",
      level: 2,
      title: { en: "Record an order with a supplier", ja: "発注を記録" },
      facts: [
        { label: { en: "Item" }, written: true },
        {
          label: { en: "Status" },
          after: { en: "ordered, with a delivery day" },
        },
        { label: { en: "Ordered by" }, after: "Aki", written: true },
        { label: { en: "Expected delivery" }, after: expectedDeliveryAt },
        { label: { en: "Notes" }, after: "Two bags, by van.", written: true },
      ],
    });
    model.add(model.tell("The order is recorded."));
    const ordered = await decideOperation(fixture, admin, orderCard, "allow");
    expect(ordered.status, JSON.stringify(ordered.body)).toBe(200);
    expect(ordered.body).toMatchObject({
      outcome: { requestId: purchase.id, status: "expected", changed: true },
      said: { ja: "発注を記録しました。" },
    });
    await model.settled(admin, chat);
    await model.turn(fixture, admin, chat, "Record the same flour order.", [
      model.find("purchase_request_update"),
      model.call("purchase_request_update", order),
      model.reply("The flour order is already recorded."),
    ]);
    results.repeatPurchase = model.lastValue();
    expect(results.repeatPurchase).toMatchObject({
      kind: "operation_done",
      outcome: { requestId: purchase.id, status: "expected", changed: false },
    });
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    // The same order from the page changes nothing. A page that looked
    // before the order, with other notes, is refused.
    const sameOrder = await operate(
      fixture,
      operator,
      "purchase_request.update",
      { ...order, expectedRevision: purchase.revision },
    );
    expect(sameOrder.body).toMatchObject({
      outcome: { status: "expected", changed: false },
    });
    const lateOrder = await operate(
      fixture,
      operator,
      "purchase_request.update",
      { ...order, notes: "Three bags.", expectedRevision: purchase.revision },
    );
    expect(lateOrder.status).toBe(409);
    expect(lateOrder.body).toMatchObject({
      error: "request_changed",
      words: { en: expect.stringContaining("Nothing was saved") },
    });
    results.order = { card: orderCard, answer: ordered.body };

    // 4. The agent reads what the shop expects: the delivery has the day of
    //    the order, and its id is the id of the purchase request.
    await model.turn(fixture, admin, chat, "When does the flour come?", [
      model.find("stock_deliveries_read"),
      model.call("stock_deliveries_read", { of: "open" }),
      model.reply("Here is the delivery."),
    ]);
    const read = model.lastValue<{
      deliveries: readonly Readonly<Record<string, unknown>>[];
    }>();
    expect(read.deliveries).toContainEqual(
      expect.objectContaining({
        deliveryId: purchase.id,
        inventoryItemId: shop.flourItemId,
        status: "expected",
        expectedAt: expectedDeliveryAt,
      }),
    );

    // 5. One line of the activity for each step, whoever asked. A step that
    //    the shop refused has a line that says so.
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      page: expect.arrayContaining([
        { operation: "production_request.advance", status: "done", n: 2 },
        { operation: "production_request.advance", status: "failed", n: 1 },
        { operation: "production_request.create", status: "done", n: 1 },
        { operation: "production_request.create", status: "failed", n: 1 },
        { operation: "purchase_request.update", status: "done", n: 1 },
        { operation: "purchase_request.update", status: "failed", n: 1 },
      ]),
      agent: [
        { operation: "production_request.advance", status: "done", n: 3 },
        { operation: "production_request.advance", status: "failed", n: 1 },
        { operation: "purchase_request.update", status: "done", n: 2 },
        { operation: "purchase_request.update", status: "failed", n: 1 },
      ],
    });

    await writeArtifact("operations/requests.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "Commerce Worker of the test",
        "regional D1 (activity, operation_decision)",
      ],
      operations: [
        "production_request.create",
        "production_request.advance",
        "purchase_request.update",
      ],
      results,
      lines,
      requests: await requests(),
      deliveries: read.deliveries,
    });
  },
);

type Shop = Readonly<{
  cookieItemId: string;
  flourItemId: string;
  flourPositionId: string;
}>;

/** The cookie that the café makes, and the flour that goes into it. */
async function cookieAndFlour(): Promise<Shop> {
  const stock = await providerClient().readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const recipe = stock.value.foodService.resources.recipeRevisions.find(
    ({ recipeId }) => recipeId === "recipe_sesame_cookie_stocked",
  );
  const flourItemId = recipe?.inputs[0]?.inventoryItemId;
  const flour = stock.value.commerce.resources.inventoryPositions.find(
    (each) =>
      each.inventoryItemId === flourItemId && each.locationId === LOCATION,
  );
  if (
    recipe?.output.kind !== "stocked" ||
    flourItemId === undefined ||
    flour === undefined
  )
    throw new Error("The café has no cookie recipe with flour");
  return {
    cookieItemId: recipe.output.inventoryItemId,
    flourItemId,
    flourPositionId: flour.id,
  };
}

/**
 * Opens one purchase request as the purchasing of a shop does: the flour gets
 * a reorder point above its stock, an administrator turns purchasing on, and
 * the flour gets a supplier.
 */
async function openPurchase(
  owner: Member,
  operator: Member,
  shop: Shop,
): Promise<Readonly<{ id: string; revision: number }>> {
  const base = `${controlBase(owner.organisationId)}/commerce`;
  const shelf = async () =>
    parseInventoryReceiptContext(
      (
        await send(
          `${base}/inventory/receipts?position=${shop.flourPositionId}`,
          operator.session,
          "GET",
        )
      ).body,
    );
  const context = await shelf();
  // Before purchasing is on, the Receive dialog has no purchase to link, and
  // it does not say that a read failed.
  expect(context.purchases).toEqual({
    kind: "ready",
    purchasing: false,
    entries: [],
  });
  const stock = await providerClient().readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const usable = stock.value.usable.find(
    ({ positionId }) => positionId === shop.flourPositionId,
  );
  if (usable === undefined) throw new Error("No usable flour");
  const amount = usable.quantity.amount / 10 ** usable.quantity.scale;
  const configured = await providerClient().configureStockPolicy({
    merchantId: MERCHANT,
    expectedMerchantRevision: stock.value.commerce.merchantRevision,
    idempotencyKey: "requests-flour-policy",
    stockPolicy: {
      stockPolicyId: "policy_flour",
      inventoryItemId: context.inventoryItemId,
      locationId: context.locationId,
      replenishment: {
        kind: "threshold",
        reorderPoint: { amount: amount + 5, scale: 0, unit: context.unit },
        targetQuantity: { amount: amount + 10, scale: 0, unit: context.unit },
      },
    },
  });
  if (!configured.ok) throw new Error(JSON.stringify(configured.error));
  const activated = await send(
    `${base}/purchasing/activate`,
    owner.session,
    "POST",
    {},
  );
  expect(activated.status, JSON.stringify(activated.body)).toBe(200);
  const supplier = await operate(
    { organisationId: owner.organisationId },
    owner,
    "supplier.create",
    {
      displayName: "Acceptance mill",
      legalName: "Acceptance mill",
      countryCode: "JP",
      contactName: null,
      email: "mill@example.test",
      phone: null,
      leadTimeDays: 3,
      minimumOrderQuantity: "1",
      minimumOrderUnit: "bag",
      purchasingNotes: null,
      invoiceRegistrationNumber: null,
      inventoryItemIds: [context.inventoryItemId],
    },
  );
  expect(supplier.status, JSON.stringify(supplier.body)).toBe(200);
  const { purchases } = await shelf();
  if (purchases.kind !== "ready" || purchases.entries[0] === undefined)
    throw new Error("No purchase request");
  return purchases.entries[0];
}
