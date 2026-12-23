// Discounts (Plan 190 phase 3) on the production Worker and Commerce. An owner
// makes the code AUTUMN10 on the Discounts page, and a buyer of the café pays
// 10% less. Staff read the discounts and cannot make one; a viewer reads
// nothing. The Portal chat agent makes a code after one prompt, reads how many
// orders used each code, and turns one off, each through the person's own
// route and receipt. Then the store of the receipts fails after the agent made
// a discount: the agent is told that the outcome is not known and that it
// reads before a second call, and its read shows the discount one time. Only
// the model answers from a script.
// The artifact is `output/plan-190/shop-discounts.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { parseShopDiscounts } from "@kiji-kinetics/control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { placePickupOrder, publishCafeMenu } from "./cafe-order-support";
import { agentReceipts, chatDirect } from "./chat-journey-support";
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
  type Member,
} from "./memory-support";
import { toolValue } from "./bake-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_shop_discounts";
const BUYER_EMAIL = "buyer-private@example.test";
const ORIGIN = "https://localhost";

/** The fields of `discount_create`, with the ones that a script changes. */
function discount(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    title: "Agent offer",
    code: null,
    percent: null,
    amountMinor: null,
    freeShipping: false,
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
    args: discount({ code: "agent100", amountMinor: 100, usageLimit: 1 }),
    ask: {
      capabilityIds: ["commerce.discount.manage"],
      entityTypeReads: ["product"],
    },
  },
  TWOOFFERS: {
    tool: "discount_create",
    args: discount({ code: "BOTH", percent: 10, freeShipping: true }),
  },
  TAKENCODE: {
    tool: "discount_create",
    args: discount({ code: "AUTUMN10", percent: 50 }),
  },
  READCODES: { tool: "discounts_read", args: {} },
  LOSTRECEIPT: {
    tool: "discount_create",
    args: discount({ code: "WINTER5", percent: 5 }),
  },
  READAGAIN: { tool: "discounts_read", args: {} },
  MYACTIONS: {
    tool: "agent_actions_read",
    args: {
      scope: "organisation",
      status: "unknown",
      id: null,
      since: null,
      until: null,
      limit: null,
    },
  },
  LATERCODE: {
    tool: "discount_create",
    args: discount({
      code: "SPRING20",
      percent: 20,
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
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, SCRIPTS),
    ),
  );

  const url = `${ORIGIN}${paths.organisation}/commerce/discounts`;
  const read = async (person: Member) =>
    parseShopDiscounts((await send(url, person.session, "GET")).body);
  const create = (person: Member, body: Record<string, unknown>) =>
    send(url, person.session, "POST", body);
  /** What a buyer pays for one taro cookie: the total, or the refusal. */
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

  // 1. A new shop has no discount. A viewer reads nothing, and staff cannot
  //    make one.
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

  // 2. The owner makes the code, and a buyer pays 10% less. The same code
  //    again, and free shipping for one product, are refused.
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

  // 3. The agent has no right to make a discount. It asks once, the owner
  //    allows it, and the code works for its one use.
  await chatThrough(fixture, owner, "GETREADY");
  await chatThrough(
    fixture,
    owner,
    "MAKECODE",
    "Read product records and make and turn off discounts",
  );
  expect(journey.outputs.MAKECODE).toContain("receiptId");
  const agentCode = {
    "first buyer": await total("agent-first", ["AGENT100"]),
    "second buyer": await total("agent-second", ["AGENT100"]),
  };
  expect(agentCode).toEqual({
    // The café adds 10% tax to its prices, so 100 yen less makes 110 yen.
    "first buyer": full - 110,
    "second buyer": "discount.code.exhausted",
  });

  // 4. Two offers in one discount and a code that the shop has are refused,
  //    and nothing changes.
  await chatDirect(fixture, owner, "TWOOFFERS");
  expect(journey.outputs.TWOOFFERS).toContain("exactly one of");
  await chatDirect(fixture, owner, "TAKENCODE");
  expect(journey.outputs.TAKENCODE).toContain("Another discount has this code");
  expect(await read(owner)).toHaveLength(2);

  // 5. The agent reads how many orders used each code, and no buyer. It turns
  //    the owner's code off, and the next buyer cannot use it.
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
  await chatDirect(fixture, owner, "TURNOFF");
  expect(toolValue(journey.outputs.TURNOFF ?? "").changed).toEqual({
    discountId: autumnId,
  });
  // The agent's own discount: its answer had the id that the page reads.
  expect(toolValue(journey.outputs.MAKECODE ?? "")).toMatchObject({
    result: expect.stringContaining("It works now."),
    changed: {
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
  const path = `${paths.organisation}/commerce/discounts`;
  const receipts = {
    create: await agentReceipts(fixture, path),
    turnOff: await agentReceipts(fixture, `${path}/${autumnId}/off`),
  };
  expect(receipts).toEqual({
    create: [{ operation: "discount.create", n: 1 }],
    turnOff: [{ operation: "discount.turn_off", n: 1 }],
  });

  // 6. The store of the receipts fails after the shop made the agent's next
  //    discount. The agent is not told to try again, which would ask the
  //    shop for the discount a second time: it is told that the outcome is
  //    not known and that it reads first. Its read shows the discount, and
  //    the shop has it one time.
  const database = organisationDatabase(fixture.organisationId);
  await database
    .prepare(
      "CREATE TRIGGER journey_receipt_store_down BEFORE INSERT ON control_mutation_receipt WHEN NEW.operation = 'discount.create' BEGIN SELECT RAISE(ABORT, 'journey_receipt_store_down'); END",
    )
    .run();
  await chatDirect(fixture, owner, "LOSTRECEIPT");
  const unconfirmed = journey.outputs.LOSTRECEIPT ?? "";
  expect(unconfirmed).toContain("cannot confirm if the change happened");
  expect(unconfirmed).toContain("First read the record");
  expect(unconfirmed).not.toContain("retry once");
  await database.prepare("DROP TRIGGER journey_receipt_store_down").run();
  // The agent's own record (FND-09) says the same in a later chat: this one
  // call has no known outcome, and the calls that succeeded are not in it.
  await chatDirect(fixture, owner, "MYACTIONS");
  const unknownActions = (journey.outputs.MYACTIONS ?? "").replaceAll("\\", "");
  expect(unknownActions.match(/"actionId":/gu)).not.toBeNull();
  expect(unknownActions).toContain('"tool":"discount_create"');
  expect(unknownActions).toContain('"status":"unknown"');
  expect(unknownActions).not.toContain('"status":"done"');
  await chatDirect(fixture, owner, "READAGAIN");
  expect(journey.outputs.READAGAIN?.replaceAll("\\", "")).toContain(
    '"code":"WINTER5"',
  );
  expect(
    (await read(owner)).filter((each) => each.code === "WINTER5"),
  ).toHaveLength(1);

  // 7. A discount that starts later: the agent is not told that it works.
  await chatDirect(fixture, owner, "LATERCODE");
  const later = (await read(owner)).find((each) => each.code === "SPRING20");
  expect(later?.state).toBe("scheduled");
  expect(toolValue(journey.outputs.LATERCODE ?? "")).toMatchObject({
    result: expect.stringContaining("It does not work yet"),
    changed: { discountId: later?.discountId },
  });

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-190/shop-discounts.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          totals: { full, withCode, ...agentCode, afterOff },
          receipts,
          unconfirmedCreate: unconfirmed,
          unknownActions,
          laterCreate: toolValue(journey.outputs.LATERCODE ?? ""),
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}
