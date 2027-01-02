import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  parseInventoryReceiptContext,
  parseProductionDemand,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import { PlanJourney } from "./production-plan-support";
import { revokeGrant } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { offeredToolNames } from "./model-request-support";
import { pageOnScreen } from "./read-journey-support";
import { ChatSteps, heard } from "./chat-steps-support";
import { patchCommerceEntry } from "./commerce-support";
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
  expectOperatorDirectory,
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
        CAPABILITY_KEYS.commercePurchasingManage,
        CAPABILITY_KEYS.commerceSupplierCreate,
      ],
      ["owner", "admin"],
    );
    await grantToRoles(
      owner,
      [
        CAPABILITY_KEYS.commerceStockRequestChange,
        CAPABILITY_KEYS.commerceProductionRequestAdvance,
      ],
      ["owner", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    const base = `${controlBase(organisationId)}/commerce`;
    const requests = async (person: Member = operator) => {
      const read = await send(
        `${base}/inventory/production-requests`,
        person.session,
        "GET",
      );
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      const demand = parseProductionDemand(
        isRecord(read.body) ? read.body.demand : null,
      );
      if (demand.kind !== "ready" || demand.invalidRequests.length > 0)
        throw new Error("Production requests are unavailable or invalid");
      return demand.requests;
    };
    const onlyCard = async (): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, admin);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error("No card waits");
      return card;
    };
    const results: Record<string, unknown> = {};
    const shop = await cookieAndFlour();
    const setUp = await operate(
      { organisationId },
      owner,
      "production.set_up",
      {},
    );
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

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
    expectOperatorDirectory(welcome.body);
    expect(welcome.body).toMatchObject({
      model: { kind: "ready" },
      conversations: [],
    });
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "Which production and purchasing actions can I use? What is waiting?",
      [
        model.find("definitions_read"),
        model.call("definitions_read", {
          kind: "operation",
          text: "production purchasing",
          after: null,
        }),
        model.find("definition_read"),
        model.call("definition_read", { id: "production_plan.accept" }),
        model.find("production_requests_read"),
        model.call("production_requests_read", { status: "requested" }),
        model.reply("One cookie request is waiting."),
      ],
      production,
    );
    const link = await send(
      `${controlBase(organisationId)}/chat?view=state&conversation=${operatorChat}`,
      operator.session,
      "GET",
    );
    expect(link.body).toMatchObject({ operatorPage: "production-requests" });
    const reviewed = await send(
      `${controlBase(organisationId)}/chat?conversation=${operatorChat}`,
      operator.session,
      "GET",
    );
    expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
    expect(reviewed.body).toMatchObject({
      conversation: {
        timeline: expect.arrayContaining([
          expect.objectContaining({
            kind: "assistant",
            text: "One cookie request is waiting.",
          }),
        ]),
      },
    });
    const step = { requestId: request.id, expectedRevision: null };
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "Take the cookie request.",
      [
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
        model.reply("The kitchen accepted the request."),
      ],
      production,
    );
    const accepted = model.lastValue();
    expect(accepted).toMatchObject({
      kind: "operation_done",
      outcome: { requestId: request.id, status: "accepted", changed: true },
    });
    expect(await requests()).toMatchObject([{ status: "accepted" }]);
    expect(await waitingOperations(fixture, operator)).toEqual([]);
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
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "Schedule the cookies.",
      [
        model.find("production_request_advance"),
        model.call("production_request_advance", {
          ...step,
          status: "scheduled",
        }),
        model.reply("The cookies are scheduled."),
      ],
      production,
    );
    const scheduled = model.lastValue();
    expect(scheduled).toMatchObject({
      kind: "operation_done",
      outcome: { requestId: request.id, status: "scheduled", changed: true },
    });
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const [planned] = await requests();
    if (planned === undefined)
      throw new Error("The scheduled request is missing");
    expect(planned.status).toBe("scheduled");
    const complete = { ...step, status: "completed" };
    const viewer = await operate(
      fixture,
      fixture.viewer,
      "production_request.advance",
      complete,
    );
    expect(viewer.status).toBe(404);
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "The cookie request is complete.",
      [
        model.find("production_request_advance"),
        model.call("production_request_advance", complete),
        model.reply("Confirm completion."),
      ],
      production,
    );
    const [card] = await waitingOperations(fixture, operator);
    if (card === undefined)
      throw new Error("The operator has no completion card");
    expect(card).toMatchObject({
      operation: "production_request.advance",
      level: 2,
      facts: [
        { label: { en: "Item" }, written: true },
        { label: { en: "Quantity" }, before: "24 each", after: "24 each" },
        {
          label: { en: "Status" },
          before: { en: "scheduled" },
          after: { en: "completed", ja: "完了" },
        },
      ],
    });
    const thread = await send(
      `${controlBase(organisationId)}/chat?conversation=${operatorChat}`,
      operator.session,
      "GET",
    );
    expectOperatorDirectory(thread.body);
    expect(thread.body).toMatchObject({
      operationDecisions: [{ id: card.id, mayDecide: true }],
      conversations: [{ id: operatorChat }],
    });
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect((await decideOperation(fixture, admin, card, "allow")).status).toBe(
      404,
    );
    expect(await requests()).toEqual([planned]);
    const completed = await decideOperation(fixture, operator, card, "allow");
    expect(completed.status, JSON.stringify(completed.body)).toBe(200);
    expect(completed.body).toMatchObject({
      outcome: { requestId: request.id, status: "completed", changed: true },
    });
    const repeated = await operate(
      fixture,
      operator,
      "production_request.advance",
      { ...complete, expectedRevision: planned.revision },
    );
    expect(repeated.body).toMatchObject({
      outcome: { status: "completed", changed: false },
    });
    expect(await requests()).toMatchObject([
      { id: request.id, status: "completed", batches: [] },
    ]);
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "Which requests are complete?",
      [
        model.find("production_requests_read"),
        model.call("production_requests_read", { status: "completed" }),
        model.reply("The cookies are complete."),
      ],
      production,
    );
    expect(model.lastValue()).toMatchObject({
      requests: [{ requestId: request.id, status: "completed" }],
    });
    results.operatorChat = {
      historyAfterCatalogue: reviewed.status,
      standaloneLink: link.body,
      accepted,
      scheduled,
      card,
      completed: completed.body,
      repeated: repeated.body,
    };
    const chat = newConversationId();
    await createConversation(admin, chat, fixture.route);

    const purchase = await openPurchase(owner, operator, shop);
    const expectedDeliveryAt = new Date(Date.now() + 3 * DAY).toISOString();
    const order = {
      requestId: purchase.id,
      owner: "Aki",
      expectedDeliveryAt,
      notes: "Two bags, by van.",
      expectedRevision: null,
    };
    const records = new PlanJourney(organisationId, MERCHANT, owner.session);
    const listId = "replenishment_queue";
    const original = await records.readEntry(listId, purchase.id);
    const move = await patchCommerceEntry(
      organisationId,
      operator.session,
      purchase.id,
      {
        kind: "patch_commerce_list_entry",
        command: {
          target: {
            entry: {
              entryId: purchase.id,
              listId,
              revision: purchase.revision,
            },
            expectedRevision: purchase.revision,
          },
          expectedListRevision: Number(original.listRevision),
          attributeValues: original.entry.attributeValues.map(moveToRequested),
        },
      },
      "operator-purchase-move",
    );
    expect(move.status, JSON.stringify(move.body)).toBe(403);
    expect(move.body).toMatchObject({ error: "operation_grant_required" });
    const blocked = await operate(
      fixture,
      operator,
      "purchase_request.update",
      order,
    );
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({ error: "operation_grant_required" });
    const recheck = await operate(
      fixture,
      operator,
      "purchasing.reconcile",
      {},
    );
    expect(recheck.status).toBe(403);
    const readOnly = await send(
      `${base}/published-resources`,
      operator.session,
      "GET",
    );
    expect(readOnly.body).toMatchObject({ canManagePurchasing: false });
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "Can you record a flour order?",
      [
        model.find("purchase_request_update"),
        model.reply("Purchasing requires separate access."),
      ],
      production,
    );
    const purchaseSearch = model.requests.at(-1);
    if (purchaseSearch === undefined)
      throw new Error("Missing purchase search");
    const tools = offeredToolNames(JSON.parse(purchaseSearch)).filter(
      isPurchaseTool,
    );
    expect(tools).toEqual([]);
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    results.operatorPurchaseTools = tools;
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
        {
          label: { en: "Expected delivery" },
          after: `${expectedDeliveryAt.slice(0, 16).replace("T", " ")} UTC`,
        },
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
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commercePurchasingManage],
      ["operator"],
    );
    const editable = await send(
      `${base}/published-resources`,
      operator.session,
      "GET",
    );
    expect(editable.body).toMatchObject({ canManagePurchasing: true });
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
    const changed = await operate(
      fixture,
      operator,
      "purchase_request.update",
      {
        ...order,
        notes: "Confirm delivery at the back door.",
      },
    );
    expect(changed.body).toMatchObject({
      outcome: { requestId: purchase.id, changed: true },
    });
    await model.turn(
      fixture,
      operator,
      operatorChat,
      "Change the flour delivery note.",
      [
        model.find("purchase_request_update"),
        model.call("purchase_request_update", order),
        model.reply("Confirm the new delivery note."),
      ],
      production,
    );
    const beforeRevocation = await records.readEntry(listId, purchase.id);
    const [pending] = await waitingOperations(fixture, operator);
    if (pending === undefined) throw new Error("No purchase confirmation");
    expect(pending.operation).toBe("purchase_request.update");
    await revokeGrant(
      organisationId,
      owner.session,
      CAPABILITY_KEYS.commercePurchasingManage,
      { kind: "organisation_role", label: "Operators" },
    );
    const revoked = await decideOperation(fixture, operator, pending, "allow");
    expect(revoked.status).toBe(403);
    expect(revoked.body).toMatchObject({ error: "operation_grant_required" });
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const reopened = await send(
      `${controlBase(organisationId)}/chat?conversation=${operatorChat}`,
      operator.session,
      "GET",
    );
    expect(reopened.body).toMatchObject({
      operationDecisions: expect.arrayContaining([
        expect.objectContaining({ id: pending.id, mayDecide: false }),
      ]),
    });
    const afterRevoke = await operate(
      fixture,
      operator,
      "purchase_request.update",
      order,
    );
    expect(afterRevoke.status).toBe(403);
    expect(await records.readEntry(listId, purchase.id)).toEqual(
      beforeRevocation,
    );
    const restored = await send(
      `${base}/published-resources`,
      operator.session,
      "GET",
    );
    expect(restored.body).toMatchObject({ canManagePurchasing: false });
    results.purchasing = {
      board: move.status,
      blocked: blocked.status,
      recheck: recheck.status,
      changed: changed.body,
      revokedCard: revoked.status,
      revokedPage: afterRevoke.status,
    };
    results.order = { card: orderCard, answer: ordered.body };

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
        { operation: "purchase_request.update", status: "done", n: 2 },
        { operation: "purchase_request.update", status: "failed", n: 1 },
      ]),
      agent: [
        { operation: "production_request.advance", status: "done", n: 3 },
        { operation: "production_request.advance", status: "failed", n: 1 },
        { operation: "purchase_request.update", status: "done", n: 2 },
        { operation: "purchase_request.update", status: "failed", n: 1 },
        { operation: "purchase_request.update", status: "staged", n: 1 },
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

function moveToRequested(
  attribute: import("@kiji-kinetics/commerce-contracts").ListEntryAttributeValue,
): unknown {
  const value =
    attribute.attributeId === "status"
      ? { kind: "status", value: "requested" }
      : attribute.value;
  return { ...attribute, value };
}

function isPurchaseTool(tool: string): boolean {
  return (
    tool === "purchase_request_update" ||
    tool === "purchasing_activate" ||
    tool === "purchasing_reconcile"
  );
}

type Shop = Readonly<{
  cookieItemId: string;
  flourItemId: string;
  flourPositionId: string;
}>;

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
  const activated = await operate(
    { organisationId: owner.organisationId },
    owner,
    "purchasing.activate",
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
