// The price of a product (Plan 200 wave 3) on the production Worker and
// Commerce. Staff read the price and cannot change it. The owner changes it on
// the Products page, and the same price again writes nothing. A page that read
// an older price, a product that the shop does not sell and a wrong variant
// are refused in words. The Portal chat agent asks for the right one time and
// then stages the change: nobody pays the new price before an owner or an
// admin confirms the card, and the second admin can be that person. A card
// whose price changed in between runs nothing and shows the price of now.
// The activity tells each change one time. Only the model answers from a
// script. The artifact is `output/operations/product-price.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { linesIn } from "./agent-action-record-support";
import { chatDirect } from "./chat-journey-support";
import {
  chatThrough,
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  agentKnowsTheEnd,
  decideOperation,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT_ID = "merchant_product_price";
const OPERATION = "product_price.change";

type Product = Readonly<{
  productId: string;
  variantId: string;
  amountMinor: number;
}>;

const yen = (amountMinor: number) => `¥${amountMinor.toLocaleString("en-US")}`;

it(
  "changes a product price from the page and through the chat agent, with an owner or admin who confirms each price",
  { timeout: 480_000 },
  productPriceJourney,
);

async function productPriceJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, viewer } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "product-price-staff",
    "operator",
  );
  await openDemoShop(owner, MERCHANT_ID);
  const opened = Date.now();
  const scripts: Record<string, ChatScript> = {};
  const followUps: string[] = [];
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0, followUps };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts),
    ),
  );

  /** The products as the Products page reads them, for this person. */
  const products = async (person: Member): Promise<readonly Product[]> => {
    const read = await send(
      `${controlBase(fixture.organisationId)}/reads/inventory.read`,
      person.session,
      "POST",
      { show: "products", search: null },
    );
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const view =
      isRecord(read.body) && isRecord(read.body.view) ? read.body.view : {};
    const rows = [
      ...(Array.isArray(view.stock) ? view.stock : []).map((row: unknown) =>
        isRecord(row) ? row.product : null,
      ),
      ...(Array.isArray(view.productsWithoutStock)
        ? view.productsWithoutStock
        : []),
    ];
    return rows.flatMap((row: unknown) =>
      isRecord(row) && isRecord(row.price)
        ? [
            {
              productId: String(row.productId),
              variantId: String(row.variantId),
              amountMinor: Number(row.price.amountMinor),
            },
          ]
        : [],
    );
  };
  const all = await products(owner);
  // A product with one variant, so that the page and the agent name no variant.
  const product = all.find(
    (each) =>
      all.filter(({ productId }) => productId === each.productId).length === 1,
  );
  if (product === undefined) throw new Error("The demo has no simple product");
  const first = product.amountMinor;
  const priceOf = async (person: Member) =>
    (await products(person)).find(
      ({ productId }) => productId === product.productId,
    )?.amountMinor;
  const input = (
    amountMinor: number,
    fields: Record<string, unknown> = {},
  ) => ({
    productId: product.productId,
    variantId: null,
    amountMinor,
    expectedOfferRevision: null,
    ...fields,
  });
  const change = (person: Member, body: Record<string, unknown>) =>
    operate(fixture, person, OPERATION, body);

  // 1. Staff read the price. Staff and a viewer cannot change it.
  expect(await priceOf(staff)).toBe(first);
  for (const person of [staff, viewer])
    expect((await change(person, input(first + 10))).body).toMatchObject({
      error: "organisation_role_insufficient",
    });
  expect(await priceOf(staff)).toBe(first);

  // 2. The owner changes it on the page, and staff see the new price. The
  //    same price again is no second change.
  const raised = await change(owner, input(first + 40));
  expect(raised.status, JSON.stringify(raised.body)).toBe(200);
  expect(raised.body).toMatchObject({
    outcome: { changed: true, amountMinor: first + 40, currency: "JPY" },
    said: { en: `The price is ${yen(first + 40)} now.` },
  });
  const offerId =
    isRecord(raised.body) && isRecord(raised.body.outcome)
      ? String(raised.body.outcome.offerId)
      : "";
  expect(await priceOf(staff)).toBe(first + 40);
  const again = await change(owner, input(first + 40));
  expect(again.body).toMatchObject({
    outcome: { changed: false, amountMinor: first + 40 },
  });

  // 3. A page that read an older price, a product that the shop does not
  //    sell and a wrong variant are refused, and nothing changes.
  const stale = await change(
    owner,
    input(first + 90, { expectedOfferRevision: 999_999 }),
  );
  expect(stale.status).toBe(409);
  expect(stale.body).toMatchObject({ error: "price_changed" });
  const missing = await change(
    owner,
    input(first + 90, { productId: "product_nobody_sells" }),
  );
  expect(missing.status).toBe(404);
  expect(missing.body).toMatchObject({ error: "product_not_found" });
  const wrongVariant = await change(
    owner,
    input(first + 90, { variantId: "variant_nobody_sells" }),
  );
  expect(wrongVariant.status).toBe(422);
  expect(JSON.stringify(wrongVariant.body)).toContain(product.variantId);
  expect(await priceOf(staff)).toBe(first + 40);

  // 4. The agent has no right to change a price. It asks once, the owner
  //    allows it, and the change waits on a card. Staff get no card, and
  //    nobody pays the new price before the second admin confirms it.
  scripts.REPRICE = {
    tool: "product_price_change",
    args: input(first + 100),
    ask: {
      capabilityIds: ["commerce.product_price.change"],
      entityTypeReads: [],
    },
  };
  await chatThrough(fixture, owner, "GETREADY");
  const firstChat = await chatThrough(
    fixture,
    owner,
    "REPRICE",
    "Change the price of a product",
  );
  expect(journey.outputs.REPRICE).toContain("operation_staged");
  expect(await priceOf(staff)).toBe(first + 40);
  const [card] = await waitingOperations(fixture, admin);
  expect(card).toMatchObject({
    operation: OPERATION,
    level: 3,
    facts: [
      { label: { en: "Product" } },
      {
        label: { en: "Price" },
        before: yen(first + 40),
        after: yen(first + 100),
      },
    ],
  });
  if (card === undefined) throw new Error("No card");
  expect(await waitingOperations(fixture, owner)).toHaveLength(1);
  expect(await waitingOperations(fixture, staff)).toEqual([]);
  const refusedStaff = await decideOperation(fixture, staff, card, "allow");
  expect(refusedStaff.status).not.toBe(200);
  expect(await priceOf(staff)).toBe(first + 40);
  const confirmed = await decideOperation(fixture, admin, card, "allow");
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  expect(confirmed.body).toMatchObject({
    outcome: { changed: true, amountMinor: first + 100 },
  });
  await agentKnowsTheEnd(owner, firstChat);
  expect(await priceOf(staff)).toBe(first + 100);

  // 5. The agent stages a second price. Before the answer, the admin changes
  //    the price on the page. The card then runs nothing: it shows the price
  //    of now, and the owner answers again.
  scripts.SECONDPRICE = {
    tool: "product_price_change",
    args: input(first + 200),
  };
  const secondChat = await chatDirect(fixture, owner, "SECONDPRICE");
  expect(journey.outputs.SECONDPRICE).toContain("operation_staged");
  const [waiting] = await waitingOperations(fixture, owner);
  if (waiting === undefined) throw new Error("No second card");
  expect((await change(admin, input(first + 150))).status).toBe(200);
  const outdated = await decideOperation(fixture, owner, waiting, "allow");
  expect(outdated.status).toBe(409);
  expect(outdated.body).toMatchObject({ error: "operation_values_changed" });
  expect(await priceOf(staff)).toBe(first + 150);
  const [renewed] = await waitingOperations(fixture, owner);
  expect(renewed).toMatchObject({
    facts: [
      { label: { en: "Product" } },
      {
        label: { en: "Price" },
        before: yen(first + 150),
        after: yen(first + 200),
      },
    ],
  });
  if (renewed === undefined) throw new Error("The card is gone");
  const second = await decideOperation(fixture, owner, renewed, "allow");
  expect(second.status, JSON.stringify(second.body)).toBe(200);
  await agentKnowsTheEnd(owner, secondChat);
  expect(await priceOf(staff)).toBe(first + 200);

  // 6. Each change has one line, and a refused step says that nothing
  //    changed. The history of the prices tells each change one time: the
  //    receipt of the shop for the same change is no second entry.
  const lines = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };
  expect(lines).toEqual({
    page: [
      { operation: OPERATION, status: "done", n: 3 },
      { operation: OPERATION, status: "failed", n: 3 },
    ],
    agent: [{ operation: OPERATION, status: "done", n: 2 }],
  });
  scripts.HISTORY = {
    tool: "activity_read",
    args: {
      scope: "organisation",
      status: null,
      id: null,
      subjectType: "offer",
      subjectId: offerId,
      personId: null,
      since: null,
      until: null,
      limit: null,
    },
  };
  await chatDirect(fixture, owner, "HISTORY");
  // The shop made the offer before the journey changed its price.
  const history = linesIn(journey.outputs.HISTORY ?? "").filter(
    (line) => Date.parse(String(line.at)) >= opened,
  );
  expect(history.map((line) => [line.by, line.operation]).sort()).toEqual([
    ["agent", OPERATION],
    ["agent", OPERATION],
    ["page", OPERATION],
    ["page", OPERATION],
    ["page", OPERATION],
  ]);
  // The agent got one turn for each of its two cards.
  expect(followUps).toEqual(
    Array.from({ length: 2 }, () =>
      expect.stringContaining("the change happened"),
    ),
  );

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/operations/product-price.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          prices: {
            first,
            page: first + 40,
            agentConfirmedByAdmin: first + 100,
            pageWhileACardWaited: first + 150,
            agentAfterTheNewCard: first + 200,
          },
          refusals: {
            staff: "organisation_role_insufficient",
            stale: stale.body,
            missing: missing.body,
            wrongVariant: wrongVariant.body,
            outdatedCard: outdated.body,
          },
          card,
          renewed,
          lines,
          history,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}
