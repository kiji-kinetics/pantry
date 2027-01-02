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
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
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
import { placePickupOrder, required } from "./cafe-order-support";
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
import { providerClient } from "./pi-sdk-effect-support";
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
  installOperationsChannel,
  slackSimulator,
} from "./slack-journey-support";
import {
  allowWaitingOperation,
  decideOperation,
  operate,
  saveShopHours,
  undoOperation,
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

type Product = Readonly<{
  key: ProductKey;
  title: string;
  slug: string;
  level: number;
  tray: number;
  variantId: string;
  inventoryItemId: string;
  commerceItemId: string;
  modelOrderId: string;
}>;

type PastDay = Readonly<{
  product: ProductKey;
  date: string;
  baked: number;
  sales: readonly string[];
  asks?: readonly string[];
  waste?: number;
}>;

type BakePlanJourney = Journey & {
  readPlanArgs: Record<string, unknown>;
  acceptArgs: Record<string, unknown>;
  keepArgs: Record<string, unknown>;
};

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
    acceptArgs: {},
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

  const today = shopLocalTime(TIME_ZONE, Date.now()).date;
  const tomorrow = addShopDays(today, 1);
  const weekday = weekdayOf(tomorrow);
  const dayName = WEEKDAYS[weekday] ?? "";
  const week = (weeks: number) => addShopDays(tomorrow, -7 * weeks);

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

  await seedHistory(products, cafeLocation, history(week));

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
  await applyFinancierWorkflow(organisationId, owner.session);
  const bound = await bindProductWorkflow({ organisationId }, admin, {
    locationId: cafeLocation,
    inventoryItemId: products.raise.inventoryItemId,
    workflowId: WORKFLOW_ID,
    outputDestinationId: null,
    expectedRevision: 0,
  });
  expect(bound.status, JSON.stringify(bound.body)).toBe(200);

  const bakePlans = env.BAKE_PLAN;
  if (bakePlans === undefined) throw new Error("No BakePlanActor binding");
  const bakePlanActor = bakePlans.get(bakePlans.idFromName(organisationId));
  await readPlan(base, viewer);
  expect(await alarmOf(bakePlanActor)).toBeNull();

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

  expect(row(before, "onTarget")).toMatchObject({
    state: { kind: "on_target", lastAt: "17:10" },
    suggestion: null,
  });
  expect(row(before, "onTarget").pastDays.every((day) => day.onTarget)).toBe(
    true,
  );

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
  const pairOf = async () => {
    const { levels: now } = await readBoard(organisationId, viewer.session);
    return Promise.all(
      [products.raise, products.lower].map(async (product) => ({
        days: now.find(
          ({ inventoryItemId }) => inventoryItemId === product.inventoryItemId,
        )?.dayLevels,
        steps: await stepCount(organisationId, product),
      })),
    );
  };
  const untouched = [
    { days: [], steps: 0 },
    { days: [], steps: 0 },
  ];
  journey.acceptArgs = {
    ...accept,
    lower: {
      inventoryItemId: products.lower.inventoryItemId,
      fromPieces: 36,
      toPieces: 24,
    },
  };
  await scriptedChat(fixture, admin, "ACCEPTPAIR");
  const [wrongPair] = await waitingOperations(fixture, admin);
  if (wrongPair === undefined) throw new Error("The pair had no card");
  const halfStale = await decideOperation(fixture, admin, wrongPair, "allow");
  expect(halfStale).toMatchObject({
    status: 409,
    body: { error: "bake_plan_stale" },
  });
  expect(await pairOf()).toEqual(untouched);

  journey.acceptArgs = {
    ...accept,
    lower: {
      inventoryItemId: products.lower.inventoryItemId,
      fromPieces: 30,
      toPieces: 24,
    },
  };
  const pairChat = await scriptedChat(fixture, admin, "ACCEPTPAIR");
  const [pairCard] = await waitingOperations(fixture, admin);
  if (pairCard === undefined) throw new Error("The pair had no card");
  const pairAccepted = await allowWaitingOperation(fixture, admin, pairChat);
  expect(pairAccepted.status, JSON.stringify(pairAccepted.body)).toBe(200);
  expect(pairAccepted.body).toMatchObject({
    undo: true,
    outcome: { steps: 2, toPieces: 36 },
  });
  expect(await pairOf()).toMatchObject([
    { days: [{ weekday, levelPieces: 36 }], steps: 1 },
    { days: [{ weekday, levelPieces: 24 }], steps: 1 },
  ]);
  const pairUndone = await undoOperation(fixture, admin, pairCard);
  expect(pairUndone.status, JSON.stringify(pairUndone.body)).toBe(200);
  expect(pairUndone.body).toMatchObject({
    said: { en: "The level of that weekday is 30 pieces again." },
  });
  expect(await undoOperation(fixture, admin, pairCard)).toEqual(pairUndone);
  expect(await pairOf()).toEqual(untouched);
  const afterUndo = await readPlan(base, viewer);
  for (const key of ["raise", "lower"] as const) {
    expect(row(afterUndo, key)).toEqual(row(before, key));
    expect(row(afterUndo, key).suggestion).not.toBeNull();
  }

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
  const priceChange = {
    itemId: priceAction.menuEntryId,
    priceMinor: priceAction.toMinor,
    deal: false,
    expectedPriceMinor: priceAction.fromMinor,
  };
  const shopOfPlan = { organisationId };
  const viewerPrice = await operate(
    shopOfPlan,
    viewer,
    "menu_item_price.change",
    priceChange,
  );
  expect(viewerPrice.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const changedPrice = await operate(
    shopOfPlan,
    admin,
    "menu_item_price.change",
    priceChange,
    "price-action-hotcake",
  );
  expect(changedPrice.status, JSON.stringify(changedPrice.body)).toBe(200);
  expect(changedPrice.body).toMatchObject({
    outcome: { priceMinor: priceAction.toMinor, changed: true },
  });
  expect(
    await operate(
      shopOfPlan,
      admin,
      "menu_item_price.change",
      priceChange,
      "price-action-hotcake",
    ),
  ).toEqual(changedPrice);
  const stalePrice = await operate(
    shopOfPlan,
    admin,
    "menu_item_price.change",
    { ...priceChange, priceMinor: priceAction.toMinor + 10 },
  );
  expect(stalePrice.status).toBe(409);
  expect(stalePrice.body).toMatchObject({ error: "price_changed" });
  const pricedOffer = offerOf(
    await required(providerClient().readStockSnapshot(MERCHANT_ID)),
    products.price.variantId,
  );
  expect(pricedOffer.price).toEqual(priceSide(priceAction.toMinor).price);
  await reconcileFeed();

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
  const { reasons: _reasons, ...suggested } = deadlineRow.suggestion ?? {
    reasons: [],
  };
  expect(agentDeadline?.suggestion).toEqual(suggested);
  const suggestion = agentDeadline?.suggestion;
  if (suggestion?.kind !== "level")
    throw new Error("No level step for the agent");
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
  expect(confirmed.body).toMatchObject({ undo: true });
  expect(await stepCount(organisationId, products.deadline)).toBe(1);
  const refusedProposal = await operatorAsks(fixture, operator, "PROPOSELEVEL");
  expect(refusedProposal.status).toBe(404);
  expect(refusedProposal.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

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
  expect(after.rows.map(({ orderedPieces }) => orderedPieces)).toEqual(
    after.rows.map(() => 0),
  );

  const orderAhead = await operate(fixture, owner, "order_ahead.set", {
    expectedRevision: 0,
    state: "on",
    daysAhead: 2,
    slotMinutes: 30,
    slotCapacity: 0,
    cutoff: "none",
  });
  expect(orderAhead.status, JSON.stringify(orderAhead.body)).toBe(200);
  const onCounter = async (): Promise<number | null | undefined> =>
    (await readBoard(organisationId, owner.session)).levels.find(
      ({ inventoryItemId }) =>
        inventoryItemId === products.onTarget.inventoryItemId,
    )?.counterPieces;
  const freeBefore = await onCounter();
  for (const time of ["10:00", "14:30"])
    await placePickupOrder(
      MERCHANT_ID,
      CAFE_STOREFRONT_ID,
      [
        {
          kind: "menu",
          menuId: "menu_cafe_main",
          menuEntryId: `menu_entry_patisserie_${products.onTarget.slug}`,
          modifierOptionIds: [],
          quantity: 4,
        },
      ],
      {
        key: `bake-plan-ahead-${time.replace(":", "")}`,
        email: "ahead@example.test",
        pickupAt: new Date(`${tomorrow}T${time}:00+09:00`).toISOString(),
      },
    );
  const ordered = await readPlan(base, viewer);
  expect(
    Object.values(products).map(({ key }) => [
      key,
      row(ordered, key).orderedPieces,
    ]),
  ).toEqual([
    ["raise", 0],
    ["lower", 0],
    ["price", 0],
    ["deadline", 0],
    ["paidOff", 0],
    ["onTarget", 8],
  ]);
  expect(await onCounter()).toBe((freeBefore ?? 0) - 8);

  await writeArtifact(
    "plan-106/bake-plan.json",
    repeatable(
      {
        planBefore: before,
        planAfter: after,
        planWithOrders: ordered,
        card: { text: card?.text, buttons: cardButtons(card) },
        steps: {
          accepted: accepted.body,
          undoneWithItsPair: pairUndone.body,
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
          stalePair: halfStale.body,
          viewerPriceStep: viewerPriceStep.body,
          viewerPrice: viewerPrice.body,
          stalePrice: stalePrice.body,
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
    ACCEPTPAIR: {
      tool: "bake_plan_accept",
      args: () => journey.acceptArgs,
      ask: ["kitchen.bake.propose"],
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
    soldOut("raise", 1, 30, "08:00", "09:40", ["09:55", "10:20", "11:05"]),
    soldOut("raise", 2, 30, "08:00", "09:50", ["10:10", "12:00"]),
    soldOut("raise", 3, 30, "08:00", "10:00"),
    soldOut("raise", 4, 30, "08:00", "10:10", ["10:30", "10:45"]),
    leftOver("lower", 1, 30, 24),
    leftOver("lower", 2, 30, 22),
    leftOver("lower", 3, 30, 21),
    leftOver("lower", 4, 30, 18),
    soldOut("price", 1, 12, "10:00", "10:40"),
    soldOut("price", 2, 12, "10:00", "10:50"),
    soldOut("price", 3, 12, "10:00", "11:00"),
    soldOut("price", 4, 12, "10:00", "11:10"),
    soldOut("deadline", 1, 24, "10:00", "12:50"),
    soldOut("deadline", 2, 24, "10:00", "13:10"),
    leftOver("deadline", 3, 24, 21),
    soldOut("deadline", 4, 24, "10:00", "13:30"),
    leftOver("deadline", 5, 24, 22),
    soldOut("paidOff", 4, 24, "11:00", "14:00"),
    soldOut("paidOff", 3, 24, "11:00", "12:00"),
    soldOut("paidOff", 2, 30, "11:00", "16:00"),
    leftOver("paidOff", 1, 30, 27),
    soldOut("onTarget", 1, 24, "12:00", "17:10"),
    soldOut("onTarget", 2, 24, "12:00", "17:20"),
    soldOut("onTarget", 3, 24, "12:00", "17:30"),
    soldOut("onTarget", 4, 24, "12:00", "17:40"),
  ];
}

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

function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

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
    .replace(/step_[0-9a-f]{32}/gu, "<step id>");
  return JSON.parse(text, (key, field: unknown) =>
    key === "acceptedBy" || key === "acceptedAt" ? undefined : field,
  ) as Record<string, unknown>;
}
