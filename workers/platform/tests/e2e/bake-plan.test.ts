// The bake plan (Plan 106 phase 2, and the oven line of phase 3) on the
// production Worker and Commerce. The pâtisserie of the sell-out journeys has
// five weeks of history on tomorrow's weekday: real QR orders copied to past
// times, the bakes by hand and the pieces discarded at close, and the
// customers who asked after a sell-out. The engine's sell-out report
// reads them as it reads real days; only the model answers from a script.
//
// - The matcha financier sells out every week in the morning: the plan
//   raises it by the 20% cap, also from a week with no ask, and the raise
//   fits the oven of its recipe workflow.
// - The houjicha financier leaves a tray or more every week: a lower step.
// - The hotcake financier is at its limit: a price step of 5%. Once the new
//   price holds, the plan waits for days at that price.
// - The maple financier is decided the day before: its own sales curve, one
//   Slack card 2 hours before the deadline, and the agent proposes its level.
// - The coffee financier had a step 2 weeks ago: the paid-off line.
// - The black sesame financier sells out in the last hour: on target.
//
// The artifact is `output/plan-106/bake-plan.json`.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { http } from "msw";
import { expect, it } from "vitest";
import {
  addShopDays,
  newConversationId,
  shopLocalTime,
} from "@kiji-kinetics/control-api";
import {
  parseBakePlan,
  parseSellOutBoard,
  type BakePlan,
  type BakePlanRow,
} from "@kiji-kinetics/kitchen-control-api";
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";

import {
  applyFinancierWorkflow,
  piecesAlone,
  putLevel as putSharedLevel,
  readBoard,
  reconcileFeed,
  replyToModel,
  toolValue,
  lastOutput,
  writeArtifact,
  type Journey,
  type JourneyLevel,
  type Script,
} from "./bake-support";
import { required } from "./cafe-order-support";
import { controlBase, send } from "./device-fleet-support";
import { runArmedAlarm } from "./durable-object-alarm-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  postJson,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import {
  approveCommerceAction,
  postCommerceAction,
  providerClient,
} from "./pi-sdk-effect-support";
import { actionNonce } from "./komoju-shop-support";
import { enableCapability } from "./access-route-support";
import { scriptedChat } from "./scripted-agent-support";
import {
  countedProduct,
  openPatisserie,
  orderFromMenu,
  PATISSERIE_TIME_ZONE as TIME_ZONE,
  variantOf,
} from "./sell-out-support";
import {
  cardButtons,
  createRequiredGrant,
  installOperationsChannel,
  slackSimulator,
} from "./slack-journey-support";
import {
  allowWaitingOperation,
  saveShopHours,
  waitingOperations,
} from "./operation-support";
import { bindProductWorkflow } from "./simulator-support";

const MERCHANT_ID = "merchant_bake_plan";
const WORKFLOW_ID = "financier";
const HOUR_MS = 3_600_000;
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The products of the journey: a level, a tray and the menu slug of each. */
const PRODUCTS = {
  raise: {
    title: "Matcha financier",
    slug: "financier_matcha",
    level: 30,
    tray: 6,
  },
  lower: {
    title: "Houjicha financier",
    slug: "financier_houjicha",
    level: 30,
    tray: 6,
  },
  price: {
    title: "Hotcake financier",
    slug: "hotcake_financier",
    level: 12,
    tray: 6,
  },
  deadline: {
    title: "Maple financier",
    slug: "financier_maple",
    level: 24,
    tray: 6,
  },
  paidOff: {
    title: "Coffee financier",
    slug: "financier_coffee",
    level: 24,
    tray: 6,
  },
  onTarget: {
    title: "Black sesame financier",
    slug: "financier_black_sesame",
    level: 24,
    tray: 6,
  },
} as const;

type ProductKey = keyof typeof PRODUCTS;

/** A product as the journey knows it after the shop opens. */
type Product = Readonly<{
  key: ProductKey;
  title: string;
  slug: string;
  level: number;
  tray: number;
  variantId: string;
  /** The Bakes page's id of the counted item. */
  inventoryItemId: string;
  /** Commerce's own id of the item. */
  commerceItemId: string;
  /** The real QR order that the past sales copy. */
  modelOrderId: string;
}>;

/** One past day of one product: its bake, its sales, its asks and its waste. */
type PastDay = Readonly<{
  product: ProductKey;
  date: string;
  baked: number;
  /** Local `HH:MM` of each sale of one piece; the last one sells out when nothing is left. */
  sales: readonly string[];
  asks?: readonly string[];
  waste?: number;
}>;

type BakePlanJourney = Journey & {
  readPlanArgs: Record<string, unknown>;
  keepArgs: Record<string, unknown>;
};

/**
 * The journey runs on the real clock, and the plan is the plan of tomorrow.
 * The card of a deadline goes on the day before the sale date, at the latest
 * 15 minutes before that day ends. So from 23:42 in Tokyo the product sends
 * no card today for a new deadline, and at midnight the plan moves to the
 * next date. A journey that starts in the last 25 minutes of the day has no
 * card to check, so it does not run; any other start checks all of it.
 */
const LAST_START_MINUTE = 24 * 60 - 25;

it(
  "suggests a raise, a lower step and a price step from four past weekdays, sends one deadline card, opens the price step for the owner's approval, and lets an admin and the agent's card change a weekday level",
  { timeout: 600_000 },
  async ({ skip }) => {
    if (shopLocalTime(TIME_ZONE, Date.now()).minute >= LAST_START_MINUTE)
      skip("The shop's day ends in less than 25 minutes: no card can go.");
    await bakePlanJourney();
  },
);

async function bakePlanJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, reviewer: admin, viewer } = fixture;
  const operator = await joinMember(
    organisationId,
    "bake-plan-staff",
    "operator",
  );
  await installOperationsChannel(organisationId, owner.userId);
  const slack = slackSimulator();
  const journey: BakePlanJourney = {
    outputs: {},
    offered: new Set(),
    inventoryItemId: "",
    proposalId: "",
    readPlanArgs: {},
    keepArgs: {},
  };
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts.bind(null, journey)),
    ),
  );
  const base = controlBase(organisationId);

  // The calendar of the journey: tomorrow in Tokyo is the sale date of the
  // plan, and the past same weekdays are 1 to 5 weeks before it.
  const today = shopLocalTime(TIME_ZONE, Date.now()).date;
  const tomorrow = addShopDays(today, 1);
  const weekday = weekdayOf(tomorrow);
  const dayName = WEEKDAYS[weekday] ?? "";
  const week = (weeks: number) => addShopDays(tomorrow, -7 * weeks);

  // 1. The shop opens with its opening stock in lots of 1 day, so each
  //    pastry keeps 1 day (D9). Six real QR orders, one for each product,
  //    are the models of the past sales.
  await openPatisserie(organisationId, owner, MERCHANT_ID, 1);
  const snapshot = await required(
    providerClient().readStockSnapshot(MERCHANT_ID),
  );
  const cafeLocation = cafeLocationOf(snapshot);
  const board = await readBoard(organisationId, owner.session);
  const products = {} as Record<ProductKey, Product>;
  for (const key of Object.keys(PRODUCTS) as ProductKey[]) {
    const product = PRODUCTS[key];
    const placed = await orderFromMenu(
      MERCHANT_ID,
      `model_${product.slug}`,
      product.slug,
      1,
    );
    const counted = countedProduct(board, product.title);
    products[key] = {
      key,
      ...product,
      variantId: variantOf(snapshot, product.title),
      inventoryItemId: counted.inventoryItemId,
      commerceItemId: counted.inventoryItemId.slice(
        `commerce:${MERCHANT_ID}:`.length,
      ),
      modelOrderId: placed.orderId,
    };
  }
  await reconcileFeed();

  // 2. The past weeks, as the shop lived them.
  await seedHistory(products, cafeLocation, history(week));

  // 3. Shop hours (Plan 102): the plan's weekday opens 08:00–18:00, so its
  //    close is 18:00 and the oven window is 05:00–08:00. Today is open all
  //    day, so the deadline card may go at any hour of the journey.
  const hours = Array.from({ length: 7 }, (_, index) =>
    index === shopWeekIndex(tomorrow)
      ? { closed: false, opensAtMinute: 8 * 60, closesAtMinute: 18 * 60 }
      : { closed: false, opensAtMinute: 0, closesAtMinute: 24 * 60 },
  );
  const savedHours = await saveShopHours({ organisationId }, admin, {
    hours: { timeZone: TIME_ZONE, week: hours, specialDays: [] },
    specialDaysFrom: today,
  });
  expect(savedHours.status, JSON.stringify(savedHours.body)).toBe(200);

  // 4. An admin sets the levels. The hotcake financier has a limit of 12
  //    pieces a day (D12). The coffee financier's level of the plan's
  //    weekday went from 24 to 30 two weeks ago: an accepted step that no
  //    route can date in the past, so the journey stores its record.
  for (const product of Object.values(products)) {
    const set = await putLevel(organisationId, admin, product, {
      ...(product.key === "price" ? { limitPieces: product.level } : {}),
    });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
  }
  await storeAcceptedStep(organisationId, owner, products.paidOff, {
    weekday,
    firstDate: week(2),
    fromPieces: 24,
    toPieces: 30,
  });
  // The matcha financier is baked by the financier recipe workflow (D10).
  await applyFinancierWorkflow(organisationId, owner.session);
  const bound = await bindProductWorkflow({ organisationId }, admin, {
    locationId: cafeLocation,
    inventoryItemId: products.raise.inventoryItemId,
    workflowId: WORKFLOW_ID,
    outputDestinationId: null,
    expectedRevision: 0,
  });
  expect(bound.status, JSON.stringify(bound.body)).toBe(200);

  // 5. With no decide-by time, a read of the plan arms no deadline alarm.
  const bakePlans = env.BAKE_PLAN;
  if (bakePlans === undefined) throw new Error("No BakePlanActor binding");
  const bakePlanActor = bakePlans.get(bakePlans.idFromName(organisationId));
  await readPlan(base, viewer);
  expect(await alarmOf(bakePlanActor)).toBeNull();

  // The maple dough is made the day before: the admin sets a decide-by time
  // 2 hours and 3 minutes from now, on the day before the sale date. From
  // 21:57 in Tokyo that time is after midnight, on the sale date itself, and
  // the plan, the card and the agent name that date. The save arms the card
  // 2 hours before it.
  const deadline =
    Math.ceil((Date.now() + 2 * HOUR_MS + 3 * 60_000) / 60_000) * 60_000;
  const deadlineLocal = shopLocalTime(TIME_ZONE, deadline);
  const decideByMinute =
    deadlineLocal.date === today
      ? deadlineLocal.minute - 24 * 60
      : deadlineLocal.minute;
  const withDeadline = await putLevel(
    organisationId,
    admin,
    products.deadline,
    {
      decideByMinute,
      expectedRevision: 1,
    },
  );
  expect(withDeadline.status, JSON.stringify(withDeadline.body)).toBe(200);
  expect(await alarmOf(bakePlanActor)).toBe(deadline - 2 * HOUR_MS);

  // 6. Every member reads the plan of tomorrow; here a viewer.
  const before = await readPlan(base, viewer);
  expect(before).toMatchObject({ date: tomorrow, weekday, currency: "JPY" });
  const money = await moneyOf(base, viewer);
  const row = (plan: BakePlan, key: ProductKey): BakePlanRow => {
    const found = plan.rows.find(
      (candidate) =>
        candidate.inventoryItemId === products[key].inventoryItemId,
    );
    if (found === undefined) throw new Error(`No row for ${key}`);
    return found;
  };
  const deadlineClock = clockOf(deadlineLocal.minute);

  // The matcha financier sold out every week in the morning. Most of the
  // shop's orders come after 10:00, so each day lost as many pieces as it
  // sold before the sell-out (the cap), also the week with no ask. The
  // raise stops at 20% of the level: 30 → 36, not 30 → 60.
  const raise = row(before, "raise");
  expect(raise).toMatchObject({
    levelPieces: 30,
    trayPieces: 6,
    keepsDays: 1,
    state: { kind: "sold_out", lastAt: "09:40", days: 4, of: 4 },
    dismissedUntil: null,
    decideBy: null,
  });
  expect(
    raise.pastDays.map((day) => [
      day.date,
      day.soldOutAt,
      day.asks,
      day.lostPieces,
      day.wastePieces,
    ]),
  ).toEqual([
    [week(4), "10:10", 2, 30, 0],
    [week(3), "10:00", 0, 30, 0],
    [week(2), "09:50", 2, 30, 0],
    [week(1), "09:40", 3, 30, 0],
  ]);
  expect(raise.suggestion).toMatchObject({
    kind: "level",
    fromPieces: 30,
    toPieces: 36,
    firstDate: tomorrow,
    lower: null,
  });
  expect(raise.suggestion?.reasons).toEqual(
    expect.arrayContaining([
      {
        kind: "sold_out",
        days: 4,
        of: 4,
        times: ["09:40", "09:50", "10:00", "10:10"],
        asks: 7,
      },
      { kind: "nothing_left" },
      { kind: "curve", curve: "shop" },
    ]),
  );
  expect(raise.suggestion?.reasonText).toContain(
    `${dayName} level 36, not 30. Sold out at 09:40, 09:50, 10:00 and 10:10 on 4 of the last 4 ${dayName}s. 7 asks. Nothing left at close.`,
  );

  // The houjicha financier left 6 to 12 pieces every week and never sold
  // out: one tray less.
  const lower = row(before, "lower");
  expect(lower).toMatchObject({
    levelPieces: 30,
    state: { kind: "left_over", pieces: 12, days: 4, of: 4 },
    suggestion: {
      kind: "level",
      fromPieces: 30,
      toPieces: 24,
      firstDate: tomorrow,
      reasons: [
        { kind: "left_over", days: 4, of: 4, fewest: 6, most: 12 },
        { kind: "no_sell_out" },
      ],
    },
  });
  expect(lower.suggestion?.reasonText).toBe(
    `${dayName} level 24, not 30. 6 to 12 left at close on 4 of the last 4 ${dayName}s. No sell-out.`,
  );

  // The hotcake financier is at its limit of 12 and sold out every week: a
  // price step of 5%, as the published menu prices it now.
  const hotcakeOffer = offerOf(snapshot, products.price.variantId);
  expect(hotcakeOffer.price.amountMinor).toBe(1_200);
  const priced = row(before, "price");
  expect(priced).toMatchObject({
    levelPieces: 12,
    limitPieces: 12,
    state: { kind: "sold_out", lastAt: "10:40", days: 4, of: 4 },
    suggestion: {
      kind: "price",
      firstDate: tomorrow,
      action: {
        offerId: hotcakeOffer.id,
        expectedOfferRevision: hotcakeOffer.revision,
        menuEntryId: `menu_entry_patisserie_${products.price.slug}`,
        itemName: products.price.title,
        currency: "JPY",
        fromMinor: 1_200,
        toMinor: 1_260,
      },
      reasons: [
        { kind: "at_limit", limitPieces: 12 },
        { kind: "sold_out", days: 4, of: 4 },
      ],
    },
  });

  // The maple financier is decided the day before. It sold out on 3 of 4
  // weeks; its 2 days with no sell-out in 8 weeks give its own sales curve
  // (D6).
  const deadlineRow = row(before, "deadline");
  expect(deadlineRow).toMatchObject({
    levelPieces: 24,
    state: { kind: "sold_out", lastAt: "12:50", days: 3, of: 4 },
    decideBy: { date: deadlineLocal.date, time: deadlineClock, passed: false },
    suggestion: {
      kind: "level",
      fromPieces: 24,
      toPieces: 30,
      firstDate: tomorrow,
    },
  });
  expect(deadlineRow.decideBy?.at).toBe(new Date(deadline).toISOString());
  expect(deadlineRow.suggestion?.reasons).toContainEqual({
    kind: "curve",
    curve: "product",
  });
  expect(deadlineRow.suggestion?.reasonText).toContain(
    "Lost pieces from the product's own sales curve.",
  );

  // The coffee financier went from 24 to 30 two weeks ago. Its plan waits
  // for a third week at the new level; the paid-off line counts the pieces
  // sold above 24 at the margin of Costs & margins.
  const coffeeMargin = marginOf(money, products.paidOff);
  const paid = row(before, "paidOff");
  expect(paid).toMatchObject({
    levelPieces: 30,
    state: { kind: "needs_days", days: 2 },
    suggestion: null,
  });
  expect(paid.pastDays.map((day) => [day.date, day.levelPieces])).toEqual([
    [week(4), 24],
    [week(3), 24],
    [week(2), 30],
    [week(1), 30],
  ]);
  expect(paid.paidOff).toEqual([
    {
      stepId: "step_seeded_coffee",
      inventoryItemId: products.paidOff.inventoryItemId,
      productName: products.paidOff.title,
      weekday,
      kind: "level",
      fromValue: 24,
      toValue: 30,
      firstDate: week(2),
      soldOutBefore: "12:00",
      days: [
        {
          date: week(1),
          soldPieces: 27,
          extraPieces: 3,
          gainMinor: 3 * coffeeMargin,
          soldOutAt: null,
        },
        {
          date: week(2),
          soldPieces: 30,
          extraPieces: 6,
          gainMinor: 6 * coffeeMargin,
          soldOutAt: "16:00",
        },
      ],
      gainMinor: 9 * coffeeMargin,
    },
  ]);
  expect(before.paidOff).toMatchObject({
    since: week(2),
    gainMinor: 9 * coffeeMargin,
    latest: { stepId: "step_seeded_coffee" },
  });

  // The black sesame financier sold out in the last hour before 18:00 every
  // week: a 1-day product on target, so no raise.
  expect(row(before, "onTarget")).toMatchObject({
    state: { kind: "on_target", lastAt: "17:10" },
    suggestion: null,
  });
  expect(row(before, "onTarget").pastDays.every((day) => day.onTarget)).toBe(
    true,
  );

  // The line above the list: the waste of the last 4 weeks at the unit
  // cost, and the lost margin of the same rows.
  const wastePieces = { lower: 6 + 8 + 9 + 12, deadline: 3, paidOff: 3 };
  expect(before.lastFourWeeks.wasteMinor).toBe(
    wastePieces.lower * costOf(money, products.lower) +
      wastePieces.deadline * costOf(money, products.deadline) +
      wastePieces.paidOff * costOf(money, products.paidOff),
  );
  expect(before.lastFourWeeks.lostProfitMinor).toBe(
    before.rows.reduce(
      (sum, planRow) =>
        sum +
        planRow.pastDays.reduce((days, day) => days + day.lostPieces, 0) *
          marginOf(money, productOfRow(products, planRow)),
      0,
    ),
  );

  // The oven of the matcha recipe: one batch of 8 in 15 minutes. 30 pieces
  // take 4 batches, 60 of the 180 minutes before the shop opens; 36 take 5.
  expect(before.ovens).toEqual([
    {
      ovenKey: `${cafeLocation}:bake`,
      ovenName: cafeLocation,
      window: { from: "05:00", to: "08:00" },
      percent: 33,
      items: [
        {
          inventoryItemId: products.raise.inventoryItemId,
          pieces: 30,
          batches: 4,
          minutes: 60,
        },
      ],
    },
  ]);
  expect(raise.suggestion?.reasons).toContainEqual({
    kind: "oven",
    ovenName: cafeLocation,
    beforePercent: 33,
    afterPercent: 42,
    window: { from: "05:00", to: "08:00" },
  });
  expect(before.ovenUnknown).toEqual([]);

  // 7. The deadline card: the alarm posts one card in the operations
  //    channel with the deadline, the maple financier's step and a link to
  //    the Bakes page. The next run has nothing new to say.
  await runArmedAlarm(bakePlanActor);
  const cards = () =>
    slack.messages.filter((message) => message.text?.includes("Decide by"));
  expect(cards()).toHaveLength(1);
  const card = cards()[0];
  expect(card?.text).toBe(
    [
      `Decide by ${deadlineClock} on ${deadlineLocal.date} for the bake plan of ${tomorrow}.`,
      `${products.deadline.title}: ${deadlineRow.suggestion?.reasonText ?? ""}`,
      "Accept or keep each one on the Bakes page, or ask Sous Chef in this thread.",
    ].join("\n"),
  );
  expect(cardButtons(card)).toEqual(["bake_proposal_open"]);
  expect(card?.blocks).toContain('"text":"Open Bakes"');
  const nextCard = await alarmOf(bakePlanActor);
  expect(nextCard).not.toBeNull();
  expect(shopLocalTime(TIME_ZONE, nextCard ?? 0).date > today).toBe(true);
  await runArmedAlarm(bakePlanActor);
  expect(cards()).toHaveLength(1);

  // 8. The admin accepts the matcha raise. Tomorrow's level is 36; today
  //    keeps 30. The same request again writes one step, a page that still
  //    shows 30 is refused, a date before today is refused, and a viewer
  //    and an operator change nothing.
  const accept = {
    inventoryItemId: products.raise.inventoryItemId,
    weekday,
    fromPieces: 30,
    toPieces: 36,
    firstDate: tomorrow,
    timeZone: TIME_ZONE,
    reasonText: raise.suggestion?.reasonText ?? "",
    lower: null,
  };
  // The page sends the operation `bake_plan.accept` (FND-12).
  const acceptUrl = `${base}/operations/bake_plan.accept`;
  const byViewer = await send(acceptUrl, viewer.session, "POST", {
    input: accept,
  });
  expect(byViewer.status).toBe(404);
  expect(byViewer.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const byOperator = await send(acceptUrl, operator.session, "POST", {
    input: accept,
  });
  expect(byOperator.status).toBe(404);
  expect(byOperator.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const pastDate = await send(acceptUrl, admin.session, "POST", {
    input: { ...accept, firstDate: week(1) },
  });
  expect(pastDate.status).toBe(422);
  expect(pastDate.body).toMatchObject({ error: "bake_plan_invalid" });
  const accepted = await send(
    acceptUrl,
    admin.session,
    "POST",
    { input: accept },
    "accept-matcha",
  );
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  const repeated = await send(
    acceptUrl,
    admin.session,
    "POST",
    { input: accept },
    "accept-matcha",
  );
  expect(repeated).toEqual(accepted);
  const stale = await send(
    acceptUrl,
    admin.session,
    "POST",
    { input: accept },
    "accept-matcha-again",
  );
  expect(stale.status).toBe(409);
  expect(stale.body).toMatchObject({ error: "bake_plan_stale" });
  expect(await stepCount(organisationId, products.raise)).toBe(1);
  const levels = await readBoard(organisationId, viewer.session);
  const matchaLevel = levels.levels.find(
    (level) => level.inventoryItemId === products.raise.inventoryItemId,
  );
  expect(matchaLevel).toMatchObject({
    levelPieces: 30,
    baseLevelPieces: 30,
    dayLevels: [
      { weekday, levelPieces: 36, previousPieces: 30, effectiveFrom: tomorrow },
    ],
  });

  // 9. Keep. An operator cannot keep a level. The owner asks the agent to
  //    keep the houjicha level: the operation `bake_plan.dismiss` (FND-12)
  //    waits on a card, the owner allows it, and the suggestion goes for 28
  //    days.
  journey.keepArgs = {
    inventoryItemId: products.lower.inventoryItemId,
    weekday,
    timeZone: TIME_ZONE,
  };
  const operatorKeep = await send(
    `${base}/operations/bake_plan.dismiss`,
    operator.session,
    "POST",
    { input: journey.keepArgs },
  );
  expect(operatorKeep.status).toBe(404);
  const keepChat = await scriptedChat(fixture, owner, "KEEPLEVEL");
  expect(row(await readPlan(base, viewer), "lower").suggestion).not.toBeNull();
  const [keepCard] = await waitingOperations(fixture, owner);
  expect(keepCard).toMatchObject({
    operation: "bake_plan.dismiss",
    level: 2,
    facts: [
      { label: { en: "Product", ja: "商品" }, written: true },
      { after: { en: `Stays away until ${addShopDays(today, 28)}` } },
    ],
  });
  const dismissed = await allowWaitingOperation(fixture, owner, keepChat);
  expect(dismissed.status, JSON.stringify(dismissed.body)).toBe(200);
  expect(dismissed.body).toMatchObject({
    outcome: { until: addShopDays(today, 28) },
  });

  // 10. The price step. The admin keeps its receipt for the paid-off line; a
  //     viewer cannot, and the same request again writes one step. While the
  //     price is still ¥1,200 the step does not hold, and the plan keeps it.
  const priceAction =
    priced.suggestion?.kind === "price" ? priced.suggestion.action : null;
  if (priceAction === null) throw new Error("No price step");
  const priceStepUrl = `${base}/bakes/plan/price-step`;
  const priceStepBody = {
    inventoryItemId: products.price.inventoryItemId,
    weekday,
    fromMinor: priceAction.fromMinor,
    toMinor: priceAction.toMinor,
    firstDate: tomorrow,
    reasonText: priced.suggestion?.reasonText ?? "",
  };
  const viewerPriceStep = await send(
    priceStepUrl,
    viewer.session,
    "POST",
    priceStepBody,
  );
  expect(viewerPriceStep.status).toBe(403);
  const priceStep = await send(
    priceStepUrl,
    admin.session,
    "POST",
    priceStepBody,
    "price-step-hotcake",
  );
  expect(priceStep.status, JSON.stringify(priceStep.body)).toBe(200);
  expect(priceStep.body).toMatchObject({
    step: {
      kind: "price",
      fromValue: 1_200,
      toValue: 1_260,
      firstDate: tomorrow,
    },
  });
  expect(
    await send(
      priceStepUrl,
      admin.session,
      "POST",
      priceStepBody,
      "price-step-hotcake",
    ),
  ).toEqual(priceStep);
  expect(await stepCount(organisationId, products.price)).toBe(1);
  expect(row(await readPlan(base, viewer), "price").suggestion).toMatchObject({
    kind: "price",
    action: { fromMinor: 1_200, toMinor: 1_260 },
  });
  //     The page then opens the Commerce price action with the change that
  //     it showed (D12). A viewer cannot; the owner approves the exact change
  //     and runs it, and the café offer holds the new price.
  const priceChange = {
    kind: "change_menu_price",
    offerId: priceAction.offerId,
    expectedOfferRevision: priceAction.expectedOfferRevision,
    menuEntryId: priceAction.menuEntryId,
    itemName: priceAction.itemName,
    before: priceSide(priceAction.fromMinor),
    after: priceSide(priceAction.toMinor),
  };
  const viewerPrice = await postCommerceAction(
    organisationId,
    viewer.session,
    "",
    priceChange,
    "price-action-viewer",
  );
  expect(viewerPrice.status).toBe(404);
  const viewerPriceBody: unknown = await viewerPrice.json();
  expect(viewerPriceBody).toMatchObject({
    error: "organisation_role_insufficient",
  });
  //     The shop's Access lets admins propose Commerce actions on its
  //     Commerce account (seed input, as the Orders journeys have it), but
  //     the capability is still off: the admin's first tap names the
  //     permission, the admin allows it in place (the Access change of the
  //     prompt), and the same tap then goes through.
  const account = await organisationDatabase(organisationId)
    .prepare(
      "SELECT integration_account_id FROM commerce_merchant_binding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ integration_account_id: string }>();
  if (account === null) throw new Error("No Commerce binding");
  await createRequiredGrant({
    organisationId,
    grantId: "grant_bake_plan_admin_propose",
    subject: { kind: "organisation_role", role: "admin" },
    target: {
      kind: "provider_resource",
      capabilityId: "commerce.action.propose",
      capabilityVersion: 1,
      integrationAccountId: account.integration_account_id,
      resourceScope: "*",
    },
    now: Date.now(),
  });
  const offPrice = await postCommerceAction(
    organisationId,
    admin.session,
    "",
    priceChange,
    "price-action-hotcake-off",
  );
  expect(offPrice.status).toBe(403);
  const offPriceBody: unknown = await offPrice.json();
  expect(offPriceBody).toMatchObject({
    error: "commerce_action_permission_required",
    permission: { capabilityId: "commerce.action.propose" },
  });
  await enableCapability(
    organisationId,
    admin.session,
    "commerce.action.propose",
  );
  const proposedPrice = await postCommerceAction(
    organisationId,
    admin.session,
    "",
    priceChange,
    "price-action-hotcake",
  );
  expect(proposedPrice.status, await proposedPrice.clone().text()).toBe(200);
  const priceNonce = actionNonce(await proposedPrice.json());
  const approvedPrice = await approveCommerceAction({
    organisationId,
    userId: owner.userId,
    session: owner.session,
    nonce: priceNonce,
    name: "price-action-hotcake",
  });
  expect(approvedPrice.status, await approvedPrice.clone().text()).toBe(200);
  const executedPrice = await postCommerceAction(
    organisationId,
    owner.session,
    `/${priceNonce}/execute`,
    {},
    "price-action-hotcake-execute",
  );
  expect(executedPrice.status, await executedPrice.clone().text()).toBe(200);
  expect(await executedPrice.json()).toMatchObject({
    action: { state: "confirmed", verb: "commerce.menu.change_price" },
  });
  const pricedOffer = offerOf(
    await required(providerClient().readStockSnapshot(MERCHANT_ID)),
    products.price.variantId,
  );
  expect(pricedOffer.price).toEqual(priceSide(priceAction.toMinor).price);
  await reconcileFeed();

  // 11. The agent reads the plan as the page shows it and proposes the
  //     maple financier's weekday level; nothing changes until the admin who
  //     asked confirms the card. An operator has no Portal chat to ask in.
  await scriptedChat(fixture, owner, "READPLAN");
  const agentPlan = toolValue(lastOutput(journey, "READPLAN"));
  const agentRows = Array.isArray(agentPlan.rows) ? agentPlan.rows : [];
  const agentDeadline = agentRows.find(
    (candidate: unknown) =>
      typeof candidate === "object" &&
      candidate !== null &&
      "inventoryItemId" in candidate &&
      candidate.inventoryItemId === products.deadline.inventoryItemId,
  ) as Omit<BakePlanRow, "pastDays"> | undefined;
  // The agent gets the reasons in words. The facts behind them stay on the page.
  const { reasons: _reasons, ...suggested } = deadlineRow.suggestion ?? {
    reasons: [],
  };
  expect(agentDeadline?.suggestion).toEqual(suggested);
  const suggestion = agentDeadline?.suggestion;
  if (suggestion?.kind !== "level")
    throw new Error("No level step for the agent");
  // The agent names the product, the pieces and the weekday of the step.
  journey.readPlanArgs = {
    ...piecesAlone(products.deadline.inventoryItemId, suggestion.toPieces),
    day: {
      weekday,
      firstDate: suggestion.firstDate,
      timeZone: TIME_ZONE,
      fromPieces: suggestion.fromPieces,
      reasonText: suggestion.reasonText,
    },
  };
  const proposal = await scriptedChat(fixture, owner, "PROPOSELEVEL");
  expect(row(await readPlan(base, viewer), "deadline").levelPieces).toBe(24);
  const confirmed = await allowWaitingOperation(fixture, owner, proposal);
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  expect(await stepCount(organisationId, products.deadline)).toBe(1);
  const refusedProposal = await operatorAsks(fixture, operator, "PROPOSELEVEL");
  expect(refusedProposal.status).toBe(404);
  expect(refusedProposal.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  // 12. The plan after: the matcha raise and the maple step hold from
  //     tomorrow and wait for new weeks; the houjicha step is kept away for
  //     28 days; the hotcake price holds, so its plan waits for days at the
  //     new price and suggests no second price step from the same weeks.
  const after = await readPlan(base, viewer);
  expect(row(after, "raise")).toMatchObject({
    levelPieces: 36,
    state: { kind: "needs_days", days: 0 },
    suggestion: null,
  });
  expect(row(after, "lower")).toMatchObject({
    levelPieces: 30,
    suggestion: null,
    dismissedUntil: addShopDays(today, 28),
  });
  expect(row(after, "deadline")).toMatchObject({
    levelPieces: 30,
    state: { kind: "needs_days", days: 0 },
    suggestion: null,
  });
  expect(row(after, "price")).toMatchObject({
    state: { kind: "needs_days", days: 0 },
    suggestion: null,
  });
  expect(row(after, "price").paidOff).toMatchObject([
    {
      kind: "price",
      fromValue: 1_200,
      toValue: 1_260,
      firstDate: tomorrow,
      days: [],
    },
  ]);
  expect(after.ovens[0]).toMatchObject({ percent: 42 });

  await writeArtifact(
    "plan-106/bake-plan.json",
    repeatable(
      {
        planBefore: before,
        planAfter: after,
        card: { text: card?.text, buttons: cardButtons(card) },
        steps: {
          accepted: accepted.body,
          priceStep: priceStep.body,
          priceAction: {
            verb: "commerce.menu.change_price",
            state: "confirmed",
            offerPrice: pricedOffer.price,
          },
          dismissed: dismissed.body,
        },
        refusals: {
          viewerAccept: byViewer.body,
          operatorAccept: byOperator.body,
          pastFirstDate: pastDate.body,
          staleAccept: stale.body,
          viewerPriceStep: viewerPriceStep.body,
          viewerPriceAction: viewerPriceBody,
          priceActionPermission: offPriceBody,
          operatorProposal: refusedProposal.body,
          operatorKeep: operatorKeep.body,
        },
      },
      { tomorrow, dayName, deadlineClock },
    ),
  );
}

function scripts(journey: BakePlanJourney): Readonly<Record<string, Script>> {
  return {
    READPLAN: {
      tool: "bake_plan_read",
      args: () => ({ timeZone: TIME_ZONE }),
      ask: [],
    },
    PROPOSELEVEL: {
      tool: "bake_level_set",
      args: () => journey.readPlanArgs,
      ask: ["kitchen.bake.propose"],
    },
    KEEPLEVEL: {
      tool: "bake_plan_dismiss",
      args: () => journey.keepArgs,
      ask: ["kitchen.bake.propose"],
    },
  };
}

/**
 * Five weeks of the plan's weekday in the shop. Each day gives out as many
 * pieces as it baked, so the counted stock walks back to an empty counter
 * before today's opening stock.
 */
function history(week: (weeks: number) => string): readonly PastDay[] {
  const soldOut = (
    product: ProductKey,
    weeks: number,
    pieces: number,
    from: string,
    to: string,
    asks: readonly string[] = [],
  ): PastDay => ({
    product,
    date: week(weeks),
    baked: pieces,
    sales: spread(from, to, pieces),
    asks,
  });
  const leftOver = (
    product: ProductKey,
    weeks: number,
    baked: number,
    sold: number,
  ): PastDay => ({
    product,
    date: week(weeks),
    baked,
    sales: spread("10:00", "17:30", sold),
    waste: baked - sold,
  });
  return [
    // Matcha: sold out each morning, with 3, 2, 0 and 2 asks.
    soldOut("raise", 1, 30, "08:00", "09:40", ["09:55", "10:20", "11:05"]),
    soldOut("raise", 2, 30, "08:00", "09:50", ["10:10", "12:00"]),
    soldOut("raise", 3, 30, "08:00", "10:00"),
    soldOut("raise", 4, 30, "08:00", "10:10", ["10:30", "10:45"]),
    // Houjicha: 6, 8, 9 and 12 left at close.
    leftOver("lower", 1, 30, 24),
    leftOver("lower", 2, 30, 22),
    leftOver("lower", 3, 30, 21),
    leftOver("lower", 4, 30, 18),
    // Hotcake: at its limit of 12, sold out before noon.
    soldOut("price", 1, 12, "10:00", "10:40"),
    soldOut("price", 2, 12, "10:00", "10:50"),
    soldOut("price", 3, 12, "10:00", "11:00"),
    soldOut("price", 4, 12, "10:00", "11:10"),
    // Maple: sold out on 3 weeks; 3 and 2 left on the other two.
    soldOut("deadline", 1, 24, "10:00", "12:50"),
    soldOut("deadline", 2, 24, "10:00", "13:10"),
    leftOver("deadline", 3, 24, 21),
    soldOut("deadline", 4, 24, "10:00", "13:30"),
    leftOver("deadline", 5, 24, 22),
    // Coffee: 24 until the step 2 weeks ago, then 30.
    soldOut("paidOff", 4, 24, "11:00", "14:00"),
    soldOut("paidOff", 3, 24, "11:00", "12:00"),
    soldOut("paidOff", 2, 30, "11:00", "16:00"),
    leftOver("paidOff", 1, 30, 27),
    // Black sesame: sold out in the last hour before the 18:00 close.
    soldOut("onTarget", 1, 24, "12:00", "17:10"),
    soldOut("onTarget", 2, 24, "12:00", "17:20"),
    soldOut("onTarget", 3, 24, "12:00", "17:30"),
    soldOut("onTarget", 4, 24, "12:00", "17:40"),
  ];
}

/** `count` local times from `from` to `to`, evenly, the last one at `to`. */
function spread(from: string, to: string, count: number): readonly string[] {
  const start = minuteOfClock(from);
  const end = minuteOfClock(to);
  return Array.from({ length: count }, (_, index) =>
    clockOf(
      count === 1
        ? end
        : Math.round(start + ((end - start) * index) / (count - 1)),
    ),
  );
}

/** Seeds the past days through the fixture Worker's scenarios. */
async function seedHistory(
  products: Readonly<Record<ProductKey, Product>>,
  locationId: string,
  days: readonly PastDay[],
): Promise<void> {
  for (const product of Object.values(products)) {
    const sales = days
      .filter((day) => day.product === product.key)
      .flatMap((day) => day.sales.map((clock) => instant(day.date, clock)));
    await fixture({
      kind: "past_sales_at",
      orderId: product.modelOrderId,
      times: sales,
    });
  }
  await fixture({
    kind: "past_stock_movements",
    movements: days.flatMap((day) => {
      const item = products[day.product].commerceItemId;
      return [
        {
          inventoryItemId: item,
          kind: "bake",
          pieces: day.baked,
          at: instant(day.date, "07:30"),
        },
        ...(day.waste === undefined
          ? []
          : [
              {
                inventoryItemId: item,
                kind: "waste",
                pieces: day.waste,
                at: instant(day.date, "18:05"),
              },
            ]),
      ];
    }),
  });
  await fixture({
    kind: "past_sell_out_asks",
    asks: days.flatMap((day) =>
      (day.asks ?? []).map((clock) => ({
        askId: `ask_${day.product}_${day.date}_${clock.replace(":", "")}`,
        locationId,
        variantId: products[day.product].variantId,
        at: instant(day.date, clock),
      })),
    ),
  });
}

async function fixture(body: Record<string, unknown>): Promise<void> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${MERCHANT_ID}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  expect(response.status, await response.clone().text()).toBe(200);
}

/**
 * The record of a step that a person accepted before the journey: its
 * receipt and the weekday's level from its first date, as the accept writes
 * them. No route takes a first date in the past.
 */
async function storeAcceptedStep(
  organisationId: string,
  owner: Member,
  product: Product,
  step: Readonly<{
    weekday: number;
    firstDate: string;
    fromPieces: number;
    toPieces: number;
  }>,
): Promise<void> {
  const db = organisationDatabase(organisationId);
  const acceptedAt = Date.parse(
    instant(addShopDays(step.firstDate, -1), "15:00"),
  );
  await db.batch([
    db
      .prepare(
        `INSERT INTO bake_stock_level_day (organisation_id, inventory_item_id,
           weekday, level_pieces, previous_pieces, effective_from, time_zone,
           revision, set_by, set_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        organisationId,
        product.inventoryItemId,
        step.weekday,
        step.toPieces,
        step.fromPieces,
        step.firstDate,
        TIME_ZONE,
        owner.userId,
        acceptedAt,
      ),
    db
      .prepare(
        `INSERT INTO bake_plan_step (organisation_id, step_id, inventory_item_id,
           product_name, weekday, kind, from_value, to_value, margin_minor,
           first_date, reason, accepted_by, accepted_at)
         VALUES (?, 'step_seeded_coffee', ?, ?, ?, 'level', ?, ?, NULL, ?, ?, ?, ?)`,
      )
      .bind(
        organisationId,
        product.inventoryItemId,
        product.title,
        step.weekday,
        step.fromPieces,
        step.toPieces,
        step.firstDate,
        "Sold out on 3 of the last 4 weeks.",
        owner.userId,
        acceptedAt,
      ),
  ]);
}

async function stepCount(
  organisationId: string,
  product: Product,
): Promise<number> {
  const row = await organisationDatabase(organisationId)
    .prepare(
      "SELECT COUNT(*) AS n FROM bake_plan_step WHERE organisation_id = ? AND inventory_item_id = ?",
    )
    .bind(organisationId, product.inventoryItemId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

function putLevel(
  organisationId: string,
  person: Member,
  product: Product,
  extra: Partial<JourneyLevel>,
) {
  return putSharedLevel(organisationId, person.session, {
    inventoryItemId: product.inventoryItemId,
    productName: product.title,
    levelPieces: product.level,
    piecesPerGroup: product.tray,
    workflowId: null,
    kitchenLocation: null,
    expectedRevision: null,
    ...extra,
  });
}

async function readPlan(base: string, person: Member): Promise<BakePlan> {
  const read = await send(
    `${base}/bakes/plan?timeZone=${encodeURIComponent(TIME_ZONE)}`,
    person.session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  try {
    return parseBakePlan(read.body);
  } catch {
    throw new Error(`The plan is not valid: ${JSON.stringify(read.body)}`);
  }
}

type Money = ReadonlyMap<
  string,
  Readonly<{ priceMinor: number; costMinor: number }>
>;

/** The price and the unit cost of each product, as the Last 7 days board reads them. */
async function moneyOf(base: string, person: Member): Promise<Money> {
  const read = await send(
    `${base}/bakes/sell-outs?days=28&timeZone=${encodeURIComponent(TIME_ZONE)}`,
    person.session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const board = parseSellOutBoard(read.body);
  return new Map(
    board.products.flatMap((product) =>
      product.money === null ? [] : [[product.variantId, product.money]],
    ),
  );
}

function costOf(money: Money, product: Product): number {
  const priced = money.get(product.variantId);
  if (priced === undefined) throw new Error(`No cost of ${product.title}`);
  expect(priced.costMinor).toBeGreaterThan(0);
  return priced.costMinor;
}

function marginOf(money: Money, product: Product): number {
  const priced = money.get(product.variantId);
  if (priced === undefined) throw new Error(`No price of ${product.title}`);
  return Math.max(0, priced.priceMinor - priced.costMinor);
}

function productOfRow(
  products: Readonly<Record<ProductKey, Product>>,
  row: BakePlanRow,
): Product {
  const product = Object.values(products).find(
    (candidate) => candidate.inventoryItemId === row.inventoryItemId,
  );
  if (product === undefined) throw new Error(`No product ${row.productName}`);
  return product;
}

/** One side of a menu price change, with no deal. */
function priceSide(amountMinor: number) {
  return { price: { amountMinor, currency: "JPY" }, compareAtPrice: null };
}

function offerOf(snapshot: CommerceStockSnapshot, variantId: string) {
  const offer = snapshot.commerce.resources.offers.find(
    (candidate) =>
      candidate.variantId === variantId &&
      candidate.salesChannelId === "sales_channel_cafe",
  );
  if (offer === undefined) throw new Error(`No café offer of ${variantId}`);
  return offer;
}

function cafeLocationOf(snapshot: CommerceStockSnapshot): string {
  const menu = snapshot.foodService.resources.menus.find(
    (candidate) => candidate.menuId === "menu_cafe_main",
  );
  if (menu?.scope.kind !== "location") throw new Error("No café location");
  return menu.scope.locationId;
}

function alarmOf(stub: DurableObjectStub): Promise<number | null> {
  return runInDurableObject(stub, (_instance, state) =>
    state.storage.getAlarm(),
  );
}

/** An operator's chat message to the agent, and the chat's answer. */
async function operatorAsks(
  fixture: MemoryFixture,
  operator: Member,
  word: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const conversationId = newConversationId();
  await createConversation(operator, conversationId, fixture.route);
  return postJson(operator, fixture.paths.chat, {
    kind: "message",
    conversationId,
    requestId: `request_${conversationId}_${word}`,
    model: fixture.route.model,
    text: `${word} now.`,
    browserContext: { kind: "unavailable" },
  });
}

/** The weekday of a local date; 0 is Sunday, as the bake plan counts. */
function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

/** The index of a date's weekday in the shop week, where 0 is Monday. */
function shopWeekIndex(date: string): number {
  return (weekdayOf(date) + 6) % 7;
}

function instant(date: string, clock: string): string {
  return new Date(`${date}T${clock}:00+09:00`).toISOString();
}

function minuteOfClock(clock: string): number {
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  return hour * 60 + minute;
}

function clockOf(minute: number): string {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/**
 * The artifact repeats for the same commit: each date becomes its distance
 * from the plan's sale date, the weekday's name, the deadline and a random
 * step id become names, and the run's people and times go.
 */
function repeatable(
  value: Record<string, unknown>,
  calendar: Readonly<{
    tomorrow: string;
    dayName: string;
    deadlineClock: string;
  }>,
): Record<string, unknown> {
  const sale = Date.parse(`${calendar.tomorrow}T00:00:00.000Z`);
  const text = JSON.stringify(value)
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z/gu, "<instant>")
    .replace(/\d{4}-\d{2}-\d{2}/gu, (date) => {
      const days = Math.round(
        (Date.parse(`${date}T00:00:00.000Z`) - sale) / 86_400_000,
      );
      return days === 0
        ? "<sale date>"
        : `<sale date ${days > 0 ? "+" : ""}${days}>`;
    })
    .replaceAll(calendar.dayName, "<weekday>")
    .replaceAll(`Decide by ${calendar.deadlineClock}`, "Decide by <deadline>")
    .replaceAll(`"time":"${calendar.deadlineClock}"`, '"time":"<deadline>"')
    // The agent's card names its step with a new random id.
    .replace(/step_[0-9a-f]{32}/gu, "<step id>");
  // Who accepted a step and when are this run's own.
  return JSON.parse(text, (key, field: unknown) =>
    key === "acceptedBy" || key === "acceptedAt" ? undefined : field,
  ) as Record<string, unknown>;
}
