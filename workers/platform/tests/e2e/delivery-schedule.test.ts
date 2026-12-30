// Delivery dates (Plan 190 phase 1) on the production Worker and Commerce. A
// café that does not ship has no delivery schedule. When it ships, staff read
// the schedule and cannot change it; the owner turns it on. A buyer in Tokyo
// asks for a date, and the Orders list says when the parcel ships. After one
// prompt the Portal chat agent gives the shop three days to prepare an order,
// on a card that the owner allows, and reads the schedule; an earlier date is
// then refused. The page and the agent run the same operation (FND-12), and
// its undo gives the schedule of before back. Only the model answers from a
// script, and the clock of the shop stands at Thursday 17 December, 10:00.
// The artifact is `output/plan-190/delivery-schedule.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { COMMERCE_DELIVERY_SCHEDULE_DEFAULT } from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import type { DeliveryChoice } from "@kiji-kinetics/commerce-contracts/records/delivery-plan";
import { isRecord } from "@kiji-kinetics/std";

import { commerceScenario, placeParcelOrder } from "./cafe-order-support";
import { chatDirect } from "./chat-journey-support";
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
import {
  activityCounts,
  allowWaitingOperation,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT_ID = "merchant_delivery_schedule";
const STOREFRONT = "storefront_cookie_store_sg";
const BUYER_EMAIL = "parcel-private@example.test";
const ORIGIN = "https://localhost";
const THURSDAY_1000 = "2026-12-17T01:00:00.000Z";

const scenario = commerceScenario.bind(null, MERCHANT_ID);

const SCRIPTS: Record<string, ChatScript> = {
  READDATES: { tool: "delivery_schedule_read", args: {} },
  THREEDAYS: {
    tool: "delivery_schedule_set",
    args: {
      state: null,
      preparationDays: 3,
      cutoff: null,
      shipWeekdays: null,
      daysAhead: null,
      shipDayCapacity: null,
      timeSlots: null,
      expectedRevision: null,
    },
    ask: {
      capabilityIds: ["commerce.delivery_schedule.manage"],
      entityTypeReads: ["order"],
    },
  },
};

it(
  "lets the owner and the chat agent set the days that the shop ships, and shows staff when each parcel ships",
  { timeout: 480_000 },
  deliveryScheduleJourney,
);

async function deliveryScheduleJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, paths } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "delivery-schedule-staff",
    "operator",
  );
  await connectCommerceFixture(owner.organisationId, owner.userId, MERCHANT_ID);
  const { organisationId } = owner;
  await scenario("plan22_phase3_cafe", { organisationId });
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0 };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, SCRIPTS),
    ),
  );
  const url = `${ORIGIN}${paths.organisation}/commerce/delivery-schedule`;
  const read = async (person: Member) =>
    (await send(url, person.session, "GET")).body;
  /** A save of the form on the Orders page: each field, and its revision. */
  const save = async (
    person: Member,
    expectedRevision: number,
    fields: Record<string, unknown>,
  ) => {
    const policy = {
      ...COMMERCE_DELIVERY_SCHEDULE_DEFAULT,
      state: "on",
      ...fields,
    };
    const answer = await operate(fixture, person, "delivery_schedule.set", {
      ...policy,
      // "Never", "each open day" and "no limit" have a value in the operation.
      cutoff: policy.cutoff ?? "none",
      shipWeekdays: policy.shipWeekdays ?? [],
      shipDayCapacity: policy.shipDayCapacity ?? 0,
      expectedRevision,
    });
    return { status: answer.status, body: answer.body };
  };
  /** The ship day of a paid parcel, or the field that the shop refused. */
  const parcel = async (
    key: string,
    delivery: DeliveryChoice,
  ): Promise<string> => {
    try {
      const order = await placeParcelOrder(
        MERCHANT_ID,
        STOREFRONT,
        [
          {
            kind: "catalog" as const,
            variantId: "variant_cookie_box_6",
            quantity: 1,
          },
        ],
        {
          key,
          email: `${key}-${BUYER_EMAIL}`,
          serviceCode: "takkyubin_test",
          delivery,
        },
      );
      return order.shipping?.deliveryPlan?.shipOn ?? "no ship day";
    } catch (error) {
      const field = /checkout\.delivery[A-Za-z]+/u.exec(String(error));
      if (field === null) throw error;
      return field[0];
    }
  };

  // 1. The café does not ship, so it has no schedule to show or to change.
  expect(await read(staff)).toMatchObject({ schedule: null });
  expect(await save(owner, 0, {})).toMatchObject({
    status: 409,
    body: { error: "delivery_no_shipping" },
  });

  // 2. The shop ships now. Staff read the schedule, and only an admin
  //    changes it. An old page and a wrong value change nothing.
  await scenario("plan22_phase4_shipping", { organisationId });
  await scenario("pin_clock", { at: THURSDAY_1000 });
  expect(await read(staff)).toMatchObject({
    schedule: { revision: 0, policy: { state: "off" } },
  });
  expect((await save(staff, 0, {})).body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const wish = { date: "2026-12-21", slot: "16_18" } as const;
  expect(await parcel("too-early", wish)).toBe("checkout.deliveryDate");
  expect(await save(owner, 0, {})).toMatchObject({
    status: 200,
    body: { outcome: { changed: true, revision: 1 } },
  });
  expect(await read(staff)).toMatchObject({
    schedule: { revision: 1, policy: { state: "on" } },
  });
  expect(await save(owner, 0, { daysAhead: 5 })).toMatchObject({
    status: 409,
    body: { error: "delivery_schedule_changed" },
  });
  expect(await save(owner, 1, { daysAhead: 400 })).toMatchObject({
    status: 422,
    body: { error: "operation_input_invalid" },
  });
  // The same form again writes nothing: the revision stays.
  expect(await save(owner, 1, {})).toMatchObject({
    status: 200,
    body: { outcome: { changed: false, revision: 1 } },
  });

  // 3. A buyer asks for Monday, 16 to 18. The carrier needs two days, so the
  //    Orders list tells staff to ship on Saturday.
  const shipsOn = await parcel("monday", wish);
  expect(shipsOn).toBe("2026-12-19");
  const orders = await send(
    `${ORIGIN}${paths.organisation}/commerce/graph`,
    staff.session,
    "POST",
    {
      query: {
        kind: "entity_type_page",
        entityTypeId: { origin: "system", typeId: "order" },
        filter: { kind: "all" },
        sorts: [],
        pagination: { limit: 20, cursor: null },
        traversal: { maxDepth: 0, resultLimit: 20 },
      },
    },
  );
  const listed = deliveryFacts(orders.body);
  expect(listed).toEqual({
    ship_on: "2026-12-19",
    delivery_date: "2026-12-21",
    delivery_slot: "16-18",
  });

  // 4. The agent has no right to change the schedule: it asks once, and the
  //    owner allows it. The change then waits on one card with the value
  //    before and after, and the shop keeps one day until the owner allows
  //    the card. The agent then reads the schedule, and no buyer. The same
  //    date is now too early for the next buyer.
  await chatThrough(fixture, owner, "GETREADY");
  const threeDays = await chatThrough(
    fixture,
    owner,
    "THREEDAYS",
    "Read customer orders and change the days that the shop ships",
  );
  expect(toolValue(journey.outputs.THREEDAYS ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "delivery_schedule.set",
    facts: [{ label: "Days to prepare an order", before: "1", after: "3" }],
  });
  expect(await read(staff)).toMatchObject({
    schedule: { revision: 1, policy: { preparationDays: 1 } },
  });
  const allowed = await allowWaitingOperation(fixture, owner, threeDays);
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  await chatDirect(fixture, owner, "READDATES");
  const agentRead = journey.outputs.READDATES?.replaceAll("\\", "") ?? "";
  expect(agentRead).toContain('"preparationDays":3');
  expect(agentRead).not.toContain(BUYER_EMAIL);
  const afterAgent = {
    monday: await parcel("monday-late", wish),
    tuesday: await parcel("tuesday", { date: "2026-12-22", slot: null }),
  };
  expect(afterAgent).toEqual({
    monday: "checkout.deliveryDate",
    tuesday: "2026-12-20",
  });
  // The answer of the card names the revision that the page reads now, and
  // the schedule of before.
  expect(allowed.body).toMatchObject({
    outcome: { changed: true, revision: 2, replaced: { preparationDays: 1 } },
  });
  const schedule = await read(staff);
  expect(schedule).toMatchObject({
    schedule: { revision: 2, policy: { state: "on", preparationDays: 3 } },
  });
  const receipts = await activityCounts(fixture, "agent");
  expect(receipts).toEqual(
    expect.arrayContaining([
      { operation: "delivery_schedule.set", status: "done", n: 1 },
    ]),
  );
  // The undo of the change gives the shop its one day back, and Monday is
  // early enough again.
  const replaced =
    isRecord(allowed.body) && isRecord(allowed.body.outcome)
      ? allowed.body.outcome.replaced
      : null;
  const undone = await operate(fixture, owner, "delivery_schedule.set", {
    ...(isRecord(replaced) ? replaced : {}),
    expectedRevision: null,
  });
  expect(undone.status, JSON.stringify(undone.body)).toBe(200);
  const afterUndo = {
    preparationDays: (await read(staff)) as unknown,
    monday: await parcel("monday-again", wish),
  };
  expect(afterUndo).toMatchObject({
    preparationDays: { schedule: { policy: { preparationDays: 1 } } },
    monday: "2026-12-19",
  });

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-190/delivery-schedule.json",
    {
      method: "PUT",
      body: JSON.stringify(
        { shipsOn, listed, afterAgent, schedule, receipts, afterUndo },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}

/** The delivery attributes of the one order of a page of the Orders list. */
function deliveryFacts(body: unknown): Record<string, unknown> {
  const facts: Record<string, unknown> = {};
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === "object" && value !== null) {
      const { attributeId, value: held } = value as {
        attributeId?: unknown;
        value?: { value?: unknown };
      };
      if (
        typeof attributeId === "string" &&
        /^(ship_on|delivery_)/u.test(attributeId)
      )
        facts[attributeId] = held?.value;
      Object.values(value).forEach(visit);
    }
  };
  visit(body);
  return facts;
}
