// The stock of a café through the gate (FND-12): a delivery, a count and an
// adjustment are operations, and the Stock page and the chat agent are two
// of their callers.
//
// An operator books a flour delivery on the page. The same slip a second
// time adds nothing. An administrator then tells the agent what she counted
// and what tore open. The agent names the item and the lot by its code, with
// no revision and no second read. It gets a card with the quantity before
// and after, and the shop keeps its stock until she allows it. Between a card
// and its answer, the operator takes two bags out on the page: the card then
// shows the new quantities, and she answers again. A viewer changes nothing.
//
// The model answers from a script and only chooses the tool calls. Product
// code finds the position and the lot, makes the card, asks the person and
// runs the change in the commerce engine of the test.
// The artifact is `output/operations/stock.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  parseInventoryReceiptContext,
  type InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import { ChatSteps, lastToolText, type Step } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { linesIn } from "./agent-action-record-support";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT = "merchant_stock_operations";
const LOCATION = "location_cafe";
const EXPIRES = "2030-06-30T23:59:59+09:00";

it(
  "books a delivery, a count and waste the same way for the Stock page and the chat agent, with a card that holds the quantities of today",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "stock", "operator");
    await openDemoShop(owner, MERCHANT);
    const opened = Date.now();
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commerceStockChange],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();

    const flour = await flourOfTheCafe();
    const place = { inventoryItemId: flour.itemId, locationId: null };
    /** What the Stock page shows of the flour. */
    const shelf = async (
      person: Member = operator,
    ): Promise<InventoryReceiptContext> =>
      parseInventoryReceiptContext(
        (
          await send(
            `${controlBase(organisationId)}/commerce/inventory/receipts?position=${flour.positionId}`,
            person.session,
            "GET",
          )
        ).body,
      );
    const lotOf = async (code: string): Promise<number | undefined> =>
      (await shelf()).lots.find((lot) => lot.code === code)?.quantity.amount;
    const onHand = async (): Promise<number | undefined> =>
      (await shelf()).onHandQuantity?.amount;
    const onlyCard = async (): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, admin);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error("No card waits");
      return card;
    };
    const results: Record<string, unknown> = {};
    const opening = await shelf();
    const first = opening.onHandQuantity?.amount ?? 0;
    expect(opening.tracking).toEqual({
      kind: "lot_tracked",
      expiry: "required",
    });

    // 1. The page. The operator books 5 of flour as lot MILL-1. A delivery
    //    with no expiry is refused, a viewer is refused, and the same slip a
    //    second time adds nothing.
    const delivery = {
      ...place,
      quantity: "5",
      lotCode: "MILL-1",
      lotExpiresAt: EXPIRES,
      deliveryNumber: "SLIP-77",
      purchaseRequestEntryId: null,
      receivedAt: null,
    };
    const noExpiry = await operate(fixture, operator, "stock.receive", {
      ...delivery,
      lotExpiresAt: null,
    });
    expect(noExpiry.status).toBe(422);
    expect(noExpiry.body).toMatchObject({
      error: "stock_expiry_needed",
      words: { ja: "この品目は、入荷分の期限が必要です。" },
    });
    const byViewer = await operate(
      fixture,
      fixture.viewer,
      "stock.receive",
      delivery,
    );
    expect(byViewer.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect(await lotOf("MILL-1")).toBeUndefined();
    const received = await operate(
      fixture,
      operator,
      "stock.receive",
      delivery,
      "stock-page-receive",
    );
    expect(received.status, JSON.stringify(received.body)).toBe(200);
    expect(received.body).toMatchObject({
      ok: true,
      outcome: {
        inventoryItemId: flour.itemId,
        locationId: LOCATION,
        onHand: { amount: first + 5, scale: 0, unit: opening.unit },
      },
      said: { en: expect.stringMatching(/^The delivery is in stock\./u) },
    });
    expect(await lotOf("MILL-1")).toBe(5);
    // The same request again gets the first answer, and the same slip in a
    // new request is refused: the shop has the delivery one time.
    const again = await operate(
      fixture,
      operator,
      "stock.receive",
      delivery,
      "stock-page-receive",
    );
    expect(again.body).toEqual(received.body);
    const sameSlip = await operate(
      fixture,
      operator,
      "stock.receive",
      delivery,
    );
    expect(sameSlip.status).toBe(409);
    expect(sameSlip.body).toMatchObject({ error: "stock_delivery_recorded" });
    expect(await onHand()).toBe(first + 5);
    results.page = { received: received.body, sameSlip: sameSlip.body };

    // 2. The chat agent. The administrator counted 4 in lot MILL-1. A wrong
    //    lot code gets words that the agent can act on. The right code gets a
    //    card with the quantity of the lot before and after, and the shop
    //    keeps its stock until she allows it.
    const chat = newConversationId();
    await createConversation(admin, chat, fixture.route);
    const count = {
      ...place,
      quantity: "4",
      note: null,
      expectedRevision: null,
    };
    await model.turn(fixture, admin, chat, "I counted lot MILL-1: 4 left.", [
      model.find("stock_count"),
      model.call("stock_count", { ...count, lotCode: "MILL-9" }),
      heard(
        "This item has no lot with that code at the location.",
        model.call("stock_count", { ...count, lotCode: "MILL-1" }),
      ),
      model.reply("The card waits for you."),
    ]);
    expect(model.lastOutput()).toContain("operation_staged");
    const countCard = await onlyCard();
    expect(countCard).toMatchObject({
      operation: "stock.count",
      level: 2,
      title: { en: "Record a stock count", ja: "在庫の数を記録" },
      facts: [
        { after: opening.itemName, written: true },
        { after: opening.locationName, written: true },
        { label: { en: "Lot" }, after: "MILL-1", written: true },
        { label: { en: "In this lot" }, before: "5 g", after: "4 g" },
      ],
    });
    expect(await lotOf("MILL-1")).toBe(5);
    // The card is for the person who asked.
    expect(
      (await decideOperation(fixture, operator, countCard, "allow")).status,
    ).toBe(404);
    model.add(model.tell("The count is saved."));
    const counted = await decideOperation(fixture, admin, countCard, "allow");
    expect(counted.status, JSON.stringify(counted.body)).toBe(200);
    expect(counted.body).toMatchObject({
      outcome: { onHand: { amount: first + 4 } },
      said: { ja: expect.stringMatching(/^在庫の数を記録しました。/u) },
    });
    await model.settled(admin, chat);
    expect(await lotOf("MILL-1")).toBe(4);
    results.count = { card: countCard, answer: counted.body };

    // 3. A bag tore open. The agent asks to take 1 out as waste. Before the
    //    answer, the operator takes 2 out on the page. The allow then runs
    //    nothing: the card gets the quantities of now, and the administrator
    //    answers the new card.
    const waste = {
      ...place,
      lotCode: "MILL-1",
      quantity: "1",
      direction: "decrease",
      reason: "waste",
      note: "The bag tore open.",
      expectedRevision: null,
    };
    await model.turn(fixture, admin, chat, "A bag of MILL-1 tore open.", [
      model.find("stock_adjust"),
      model.call("stock_adjust", { ...waste, quantity: "9" }),
      heard("The shop has less than that", model.call("stock_adjust", waste)),
      model.reply("The card waits for you."),
    ]);
    const wasteCard = await onlyCard();
    expect(wasteCard.facts).toMatchObject([
      { written: true },
      { written: true },
      { after: "MILL-1" },
      { label: { en: "Reason" }, after: { en: "waste", ja: "廃棄" } },
      { label: { en: "In this lot" }, before: "4 g", after: "3 g" },
      { label: { en: "Note" }, after: "The bag tore open.", written: true },
    ]);
    const stale = (await shelf()).inventoryPositionRevision;
    const damaged = await operate(fixture, operator, "stock.adjust", {
      ...waste,
      quantity: "2",
      reason: "damage",
      note: "Two bags got wet.",
      expectedRevision: stale,
    });
    expect(damaged.status, JSON.stringify(damaged.body)).toBe(200);
    expect(await lotOf("MILL-1")).toBe(2);
    const overtaken = await decideOperation(fixture, admin, wasteCard, "allow");
    expect(overtaken.status).toBe(409);
    expect(overtaken.body).toMatchObject({ error: "operation_values_changed" });
    const newCard = await onlyCard();
    expect(newCard).toMatchObject({ id: wasteCard.id });
    expect(newCard.facts[4]).toMatchObject({ before: "2 g", after: "1 g" });
    expect(await lotOf("MILL-1")).toBe(2);
    model.add(model.tell("One bag is out as waste."));
    const wasted = await decideOperation(fixture, admin, newCard, "allow");
    expect(wasted.status, JSON.stringify(wasted.body)).toBe(200);
    await model.settled(admin, chat);
    expect(await lotOf("MILL-1")).toBe(1);
    results.waste = { card: wasteCard, newCard, answer: wasted.body };

    // 4. The page of a person who looked before that change: its count names
    //    the stock that the person saw, and it is refused.
    const lateCount = await operate(fixture, operator, "stock.count", {
      ...count,
      lotCode: "MILL-1",
      quantity: "7",
      expectedRevision: stale,
    });
    expect(lateCount.status).toBe(409);
    expect(lateCount.body).toMatchObject({
      error: "stock_changed",
      words: { en: expect.stringContaining("Nothing was saved") },
    });
    expect(await lotOf("MILL-1")).toBe(1);

    // 5. The agent reads what the shop has now: one read gives the unit, the
    //    lots and their codes, which the next change needs.
    await model.turn(fixture, admin, chat, "How much flour is left?", [
      model.find("inventory_read"),
      model.call("inventory_read", { show: "supplies", search: null }),
      model.reply("Here is the flour."),
    ]);
    const read = model.lastValue<{
      stock: readonly Readonly<{
        inventoryItemId: string;
        unit: string;
        lotTracking: string;
        lots: readonly Readonly<{ code: string; remaining: string }>[];
      }>[];
    }>();
    const line = read.stock.find(
      (each) => each.inventoryItemId === flour.itemId,
    );
    expect(line).toMatchObject({
      unit: opening.unit,
      lotTracking: "lots_with_expiry",
    });
    expect(line?.lots).toContainEqual(
      expect.objectContaining({ code: "MILL-1", remaining: "1 g" }),
    );

    // The history of the flour tells each change one time: the receipt of
    // the shop for the same change is no second entry.
    await model.turn(fixture, admin, chat, "What changed in the flour?", [
      model.find("activity_read"),
      model.call("activity_read", {
        scope: "organisation",
        status: null,
        id: null,
        subjectType: "inventory_position",
        subjectId: flour.positionId,
        personId: null,
        since: null,
        until: null,
        limit: null,
      }),
      model.reply("Here is the history."),
    ]);
    const history = linesIn(model.lastOutput()).filter(
      (line) => Date.parse(String(line.at)) >= opened,
    );
    expect(history.map((line) => [line.by, line.operation]).sort()).toEqual([
      ["agent", "stock.adjust"],
      ["agent", "stock.count"],
      ["page", "stock.adjust"],
      ["page", "stock.receive"],
    ]);

    // 6. One line of the activity for each step, whoever asked. A step that
    //    the shop refused has a line that says so.
    expect(await onHand()).toBe(first + 1);
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toEqual({
      page: [
        { operation: "stock.adjust", status: "done", n: 1 },
        { operation: "stock.count", status: "failed", n: 1 },
        { operation: "stock.receive", status: "done", n: 1 },
        { operation: "stock.receive", status: "failed", n: 2 },
      ],
      agent: [
        { operation: "stock.adjust", status: "done", n: 1 },
        { operation: "stock.adjust", status: "failed", n: 1 },
        { operation: "stock.count", status: "done", n: 1 },
        { operation: "stock.count", status: "failed", n: 1 },
      ],
    });

    await writeArtifact("operations/stock.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "Commerce Worker of the test",
        "regional D1 (activity, operation_decision)",
      ],
      operations: ["stock.receive", "stock.count", "stock.adjust"],
      results,
      lines,
      history,
      shelf: await shelf(),
    });
  },
);

/** The agent got these words for its last call, and it calls again. */
function heard(words: string, next: Step): Step {
  return (body) => {
    expect(lastToolText(body)).toContain(words);
    return next(body);
  };
}

/** The flour of the demo café: an ingredient that the shop keeps in lots. */
async function flourOfTheCafe(): Promise<
  Readonly<{ itemId: string; positionId: string }>
> {
  const stock = await providerClient().readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const itemId = stock.value.foodService.resources.recipeRevisions.find(
    ({ recipeId }) => recipeId === "recipe_sesame_cookie_stocked",
  )?.inputs[0]?.inventoryItemId;
  const position = stock.value.commerce.resources.inventoryPositions.find(
    (each) => each.inventoryItemId === itemId && each.locationId === LOCATION,
  );
  if (itemId === undefined || position === undefined)
    throw new Error("The café has no flour");
  return { itemId, positionId: position.id };
}
