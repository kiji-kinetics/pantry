import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { parseShopDiscounts } from "@kiji-kinetics/control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { linesIn } from "./agent-action-record-support";
import { placePickupOrder, publishCafeMenu } from "./cafe-order-support";
import { chatDirect } from "./chat-journey-support";
import {
  chatThrough,
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";
import { send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  allowWaitingOperation,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";
import { organisationDatabase } from "./organisation-database";

const MERCHANT_ID = "merchant_shop_discounts";
const BUYER_EMAIL = "buyer-private@example.test";
const ORIGIN = "https://localhost";

function discount(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    title: "Agent offer",
    code: null,
    offer: { kind: "percent", percent: 10 },
    productIds: null,
    minimumSubtotalMinor: null,
    startsAt: null,
    endsAt: null,
    usageLimit: null,
    oncePerCustomer: false,
    ...fields,
  };
}

const SCRIPTS: Record<string, ChatScript> = {
  MAKECODE: {
    tool: "discount_create",
    args: discount({
      code: "agent100",
      offer: { kind: "amount", amountMinor: 100 },
      usageLimit: 1,
    }),
    ask: {
      capabilityIds: ["commerce.discount.manage"],
      entityTypeReads: ["product"],
    },
  },
  SHIPONE: {
    tool: "discount_create",
    args: discount({
      code: "SHIPONE",
      offer: { kind: "free_shipping" },
      productIds: ["product_taro"],
    }),
  },
  TAKENCODE: {
    tool: "discount_create",
    args: discount({
      code: "AUTUMN10",
      offer: { kind: "percent", percent: 50 },
    }),
  },
  READCODES: { tool: "discounts_read", args: {} },
  LOSTRECEIPT: {
    tool: "discount_create",
    args: discount({
      code: "WINTER5",
      offer: { kind: "percent", percent: 5 },
    }),
  },
  READAGAIN: { tool: "discounts_read", args: {} },
  MYACTIONS: {
    tool: "activity_read",
    args: {
      scope: "organisation",
      status: null,
      id: null,
      subjectType: "discount",
      subjectId: null,
      personId: null,
      since: null,
      until: null,
      limit: null,
    },
  },
  LATERCODE: {
    tool: "discount_create",
    args: discount({
      code: "SPRING20",
      offer: { kind: "percent", percent: 20 },
      startsAt: "2099-03-01T00:00:00.000Z",
    }),
  },
};

it(
  "gives a buyer the owner's discount code, and lets the chat agent make, read and turn off a discount with the person's checks",
  { timeout: 480_000 },
  shopDiscountsJourney,
);

async function shopDiscountsJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, viewer, paths } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "shop-discounts-staff",
    "operator",
  );
  await openDemoShop(owner, MERCHANT_ID);
  await publishCafeMenu(MERCHANT_ID);
  const followUps: string[] = [];
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0, followUps };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, SCRIPTS),
    ),
  );

  const url = `${ORIGIN}${paths.organisation}/commerce/discounts`;
  const read = async (person: Member) =>
    parseShopDiscounts((await send(url, person.session, "GET")).body);
  const create = (person: Member, body: Record<string, unknown>) =>
    operate(fixture, person, "discount.create", body);
  const total = async (
    key: string,
    discountCodes: readonly string[],
  ): Promise<number | string> => {
    try {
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
        { key, email: `${key}-${BUYER_EMAIL}`, discountCodes },
      );
      return order.total.amountMinor;
    } catch (error) {
      const field = /discount\.code\.[a-z]+/u.exec(String(error));
      if (field === null) throw error;
      return field[0];
    }
  };

  expect(await read(staff)).toEqual([]);
  const viewerRead = await send(url, viewer.session, "GET");
  expect(viewerRead.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const autumn = {
    title: "Autumn",
    code: "autumn10",
    offer: { kind: "percent", percent: 10 },
    productIds: null,
    minimumSubtotalMinor: null,
    startsAt: null,
    endsAt: null,
    usageLimit: null,
    oncePerCustomer: true,
  };
  const staffCreate = await create(staff, autumn);
  expect(staffCreate.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  const full = await total("full", []);
  const made = await create(owner, autumn);
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  const taken = await create(owner, { ...autumn, title: "Again" });
  expect(taken.status).toBe(409);
  expect(taken.body).toMatchObject({ error: "discount_code_taken" });
  const invalid = await create(owner, {
    ...autumn,
    code: "SHIP",
    offer: { kind: "free_shipping" },
    productIds: ["product_taro"],
  });
  expect(invalid.status).toBe(422);
  const withCode = await total("ten", ["AUTUMN10"]);
  if (typeof full !== "number") throw new Error(full);
  expect(withCode).toBe(full - Math.floor((full * 1_000 + 5_000) / 10_000));

  await chatThrough(fixture, owner, "GETREADY");
  const makeChat = await chatThrough(
    fixture,
    owner,
    "MAKECODE",
    "Read product records and make and turn off discounts",
  );
  expect(journey.outputs.MAKECODE).toContain("operation_staged");
  expect(await total("agent-early", ["AGENT100"])).toBe(
    "discount.code.unknown",
  );
  const [card] = await waitingOperations(fixture, owner);
  expect(card).toMatchObject({ operation: "discount.create" });
  expect(await waitingOperations(fixture, staff)).toEqual([]);
  const agentMade = await allowWaitingOperation(fixture, owner, makeChat);
  expect(agentMade.status, JSON.stringify(agentMade.body)).toBe(200);
  const agentCode = {
    "first buyer": await total("agent-first", ["AGENT100"]),
    "second buyer": await total("agent-second", ["AGENT100"]),
  };
  expect(agentCode).toEqual({
    "first buyer": full - 110,
    "second buyer": "discount.code.exhausted",
  });

  await chatDirect(fixture, owner, "SHIPONE");
  expect(journey.outputs.SHIPONE).toContain("The shop refused that discount");
  await chatDirect(fixture, owner, "TAKENCODE");
  expect(journey.outputs.TAKENCODE).toContain("Another discount has that code");
  expect(await read(owner)).toHaveLength(2);

  await chatDirect(fixture, owner, "READCODES");
  const agentRead = journey.outputs.READCODES?.replaceAll("\\", "") ?? "";
  expect(agentRead).toContain('"code":"AUTUMN10"');
  expect(agentRead).not.toContain(BUYER_EMAIL);
  const before = await read(owner);
  const autumnId = before.find((each) => each.code === "AUTUMN10")?.discountId;
  if (autumnId === undefined) throw new Error("The shop lost the code");
  SCRIPTS.TURNOFF = {
    tool: "discount_turn_off",
    args: { discountId: autumnId },
  };
  const offChat = await chatDirect(fixture, owner, "TURNOFF");
  const turnedOff = await allowWaitingOperation(fixture, owner, offChat);
  expect(turnedOff.body).toMatchObject({
    outcome: { discountId: autumnId },
    said: { en: "The discount is off." },
  });
  expect(agentMade.body).toMatchObject({
    outcome: {
      discountId: before.find((each) => each.code === "AGENT100")?.discountId,
    },
  });
  const afterOff = await total("late", ["AUTUMN10"]);
  expect(afterOff).toBe("discount.code.unavailable");
  const discounts = (await read(staff)).map((each) => ({
    code: each.code,
    offer: each.offer,
    state: each.state,
    redeemed: each.redeemed,
  }));
  expect(discounts).toHaveLength(2);
  expect(discounts).toEqual(
    expect.arrayContaining([
      {
        code: "AUTUMN10",
        offer: { kind: "percent", percent: 10 },
        state: "off",
        redeemed: 1,
      },
      {
        code: "AGENT100",
        offer: { kind: "amount", amountMinor: 100 },
        state: "active",
        redeemed: 1,
      },
    ]),
  );
  const lines = await activityCounts(fixture, "agent");
  expect(lines).toEqual([
    { operation: "discount.create", status: "done", n: 1 },
    { operation: "discount.create", status: "failed", n: 1 },
    { operation: "discount.turn_off", status: "done", n: 1 },
  ]);

  const database = organisationDatabase(fixture.organisationId);
  await database
    .prepare(
      "CREATE TRIGGER journey_receipt_store_down BEFORE INSERT ON control_mutation_receipt WHEN NEW.operation = 'discount.create' BEGIN SELECT RAISE(ABORT, 'journey_receipt_store_down'); END",
    )
    .run();
  const lostChat = await chatDirect(fixture, owner, "LOSTRECEIPT");
  const withoutReceipt = await allowWaitingOperation(fixture, owner, lostChat);
  expect(withoutReceipt.status).toBe(200);
  await database.prepare("DROP TRIGGER journey_receipt_store_down").run();
  await chatDirect(fixture, owner, "MYACTIONS");
  const activity = linesIn(journey.outputs.MYACTIONS ?? "");
  expect(
    activity.map((line) => [line.by, line.operation, line.status]).sort(),
  ).toEqual([
    ["agent", "discount.create", "done"],
    ["agent", "discount.create", "done"],
    ["agent", "discount.create", "failed"],
    ["agent", "discount.turn_off", "done"],
    ["page", "discount.create", "done"],
    ["page", "discount.create", "failed"],
  ]);
  await chatDirect(fixture, owner, "READAGAIN");
  expect(journey.outputs.READAGAIN?.replaceAll("\\", "")).toContain(
    '"code":"WINTER5"',
  );
  expect(
    (await read(owner)).filter((each) => each.code === "WINTER5"),
  ).toHaveLength(1);

  const laterChat = await chatDirect(fixture, owner, "LATERCODE");
  const laterMade = await allowWaitingOperation(fixture, owner, laterChat);
  const later = (await read(owner)).find((each) => each.code === "SPRING20");
  expect(later?.state).toBe("scheduled");
  expect(laterMade.body).toMatchObject({
    outcome: { discountId: later?.discountId },
    said: { en: expect.stringContaining("starts at a later time") },
  });
  expect(followUps).toEqual(
    Array.from({ length: 4 }, () =>
      expect.stringContaining("the change happened"),
    ),
  );

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-190/shop-discounts.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          totals: { full, withCode, ...agentCode, afterOff },
          lines,
          card,
          withoutReceipt: withoutReceipt.body,
          activity,
          laterCreate: laterMade.body,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}
