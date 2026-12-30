// Plan 107 (Phase 1B): Analytics-informed Tier-1 simulation replay on the
// production Platform Worker + Commerce Worker (SQLite).
//
// Proves:
// 1. Single-owner `kitchen_product_workflow` binds Commerce inventory items
//    to applied Plan 84 workflows (`admin`+ only; `operator` refused 403;
//    optimistic concurrency 409 on stale revision).
// 2. `POST /kitchen/scenarios/from-analytics` replays exact local-timezone
//    arrivals (`historical_day`), weekday curves (`weekday_curve`), and bake
//    targets (`production_plan`), reads live opening stock and Plan 86
//    measured waste, explicitly lists `unmodelledSkus` (never silently
//    dropped), emits zero buyer PII / `order_id`, and never mutates live
//    Commerce stock.
// 3. Plan 106 opt-in uncensored demand (`includeUncensoredDemand: true`)
//    adds lost pieces after sell-outs using `lostPiecesOf` and tags them
//    `"assumed"`; default `false` uses observed sales only.
// 4. Unverified physics banner appears when no summary exists; browser upload
//    via `/bakery/physics-summaries` cannot spoof `"container_verified"`
//    (always stored `"browser_reported"`); server `"container_verified"`
//    upgrades `"browser_reported"` in place.
// 5. Sous Chef runs `kitchen_product_workflows_read`,
//    `kitchen_scenario_from_analytics` headlessly with no open browser, and
//    asks for the link of a product with `kitchen_product_workflow_bind`,
//    which waits on a card of the owner.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import {
  CommerceEntityPlaneClient,
  configurePatisserieMenu,
} from "@kiji-kinetics/commerce-client";
import {
  parseAnalyticsScenarioRunResponse,
  parseKitchenProductWorkflowListResponse,
  type AnalyticsScenarioRunResponse,
  type KitchenProductWorkflowListResponse,
} from "@kiji-kinetics/kitchen-control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { localClock } from "@kiji-kinetics/contract-schema/time-zone";
import { storePhysicsSummaries } from "@kiji-kinetics/area-kitchen/server/bakery/physics-summaries";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  authoredId,
  parseSha256Hex,
} from "@kiji-kinetics/production-simulation";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
import {
  NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
  nativeOperationSummaryKey,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import {
  compileFinancierRecipe,
  financierRecipeInput,
} from "../../../../packages/production-simulation/src/recipes/bakery/financier-production";
import {
  chatThrough,
  lastOutput,
  putLevel,
  readBoard,
  reconcileFeed,
  replyToModel,
  toolValue,
  writeArtifact,
  type Journey,
  type Script,
} from "./bake-support";
import {
  placePickupOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { connectCommerceFixture } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  allowWaitingOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  bindProductWorkflow,
  unbindProductWorkflow,
} from "./simulator-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_plan_107_analytics";
const TIME_ZONE = "Asia/Tokyo";
const LOCATION_CAFE = "location_cafe";
const WORKFLOW_ID = "financier-analytics";
const HOTCAKE = "Hotcake financier";
const HOUJICHA = "Houjicha financier";
const BUYER_EMAIL = "analytics-replay-pii@example.test";

const PINNED_COLD_CELL = {
  schemaVersion: 1,
  fixture: "persistent-rack/1",
  cellId: "cold-rack-cell",
  runId: "cold-rack-cell",
  robot: "fairino-fr10",
  ingredients: { massKg: 1, forwardMm: 0, lateralMm: 0 },
  clampForceN: 100,
  timestep: 0.002,
  modelHash: "ef16fb82abdb1d3728a712fdf1828c6f00b2fc5852bbacb63ee0f10726dab34a",
  execution: {
    backend: "browser",
    controllerSourceHash:
      PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
    controllerHash: PRODUCTION_EXECUTION_MANIFEST.bundle.controllerHash,
    runtimeHash: PRODUCTION_EXECUTION_MANIFEST.bundle.runtimeHash,
  },
} as const;

type AnalyticsJourney = Journey & {
  localDate: string;
  shiftStartMinute: number;
  hotcakeItemId: string;
  houjichaItemId: string;
};

function agentScripts(
  journey: AnalyticsJourney,
): Readonly<Record<string, Script>> {
  return {
    READLINKS: {
      tool: "kitchen_product_workflows_read",
      args: () => ({ locationId: LOCATION_CAFE }),
      ask: ["kitchen.scenario.read"],
    },
    RUNANALYTICS: {
      tool: "kitchen_scenario_from_analytics",
      args: () => ({
        locationId: LOCATION_CAFE,
        timeZone: TIME_ZONE,
        mode: "historical_day",
        localDate: journey.localDate,
        targetWeekday: null,
        lookbackDays: null,
        demandScalePct: 100,
        shiftStartMinute: journey.shiftStartMinute,
        shiftHorizonSeconds: 86_400,
        includeUncensoredDemand: false,
        seed: 107,
      }),
      ask: ["kitchen.scenario.run"],
    },
    SETLINK: {
      tool: "kitchen_product_workflow_bind",
      args: () => ({
        locationId: LOCATION_CAFE,
        inventoryItemId: journey.houjichaItemId,
        workflowId: WORKFLOW_ID,
        outputDestinationId: null,
        expectedRevision: null,
      }),
      ask: ["kitchen.product_workflow.edit"],
    },
  };
}

it(
  "replays Pantry sales, live stock, waste and Plan 106 sell-outs into Tier-1 schedules with provenance, unmodelled SKUs, and Sous Chef tools",
  { timeout: 480_000 },
  analyticsScenarioReplayJourney,
);

async function analyticsScenarioReplayJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, viewer } = fixture;
  const operator = await joinMember(
    organisationId,
    "analytics-operator",
    "operator",
  );
  const parsedOrg = parseOrganisationId(organisationId);
  if (!parsedOrg.ok) throw new Error("Invalid fixture organisation id");

  const nowClock = localClock(Date.now(), TIME_ZONE);
  const todayLocal = nowClock.date;
  const localMinuteNow = Math.floor(
    (nowClock.asUtc - Date.parse(`${todayLocal}T00:00:00.000Z`)) / 60_000,
  );
  // Start the simulated shift 30 minutes before the fixture's wall-clock orders
  // so multi-wave bakes always finish within the 24-hour horizon at any hour.
  const shiftStartMinute = Math.max(0, Math.min(1439, localMinuteNow - 30));
  const targetWeekday = new Date(`${todayLocal}T00:00:00.000Z`).getUTCDay();
  const journey: AnalyticsJourney = {
    outputs: {},
    offered: new Set(),
    inventoryItemId: "",
    proposalId: "",
    localDate: todayLocal,
    shiftStartMinute,
    hotcakeItemId: "",
    houjichaItemId: "",
  };

  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, agentScripts.bind(null, journey)),
    ),
  );

  // 1. Open a real patisserie shop with costed recipes and apply a financier
  //    Plan 84 workflow containing native cold-rack robot tasks.
  await setupPatisserie(organisationId, owner);
  await applyAnalyticsFinancierWorkflow(organisationId, owner);

  const base = controlBase(organisationId);
  const readLinks = async (
    person: Member,
  ): Promise<KitchenProductWorkflowListResponse> => {
    const res = await send(
      `${base}/kitchen/product-workflows?locationId=${encodeURIComponent(LOCATION_CAFE)}`,
      person.session,
      "GET",
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const parsed = parseKitchenProductWorkflowListResponse(res.body);
    if (parsed === null) {
      throw new Error(
        `Invalid product-workflows response: ${JSON.stringify(res.body)}`,
      );
    }
    return parsed;
  };

  const initialBoard = await readLinks(viewer);
  expect(initialBoard.appliedWorkflows.map((w) => w.workflowId)).toContain(
    WORKFLOW_ID,
  );
  const hotcakeItem = initialBoard.catalogProducts.find(
    (p) => p.productName === HOTCAKE,
  );
  const houjichaItem = initialBoard.catalogProducts.find(
    (p) => p.productName === HOUJICHA,
  );
  if (hotcakeItem === undefined || houjichaItem === undefined) {
    throw new Error("Expected Hotcake and Houjicha financiers in catalog");
  }
  journey.hotcakeItemId = hotcakeItem.inventoryItemId;
  journey.houjichaItemId = houjichaItem.inventoryItemId;

  // 2. Place real QR orders: sell out Hotcake (2 + 4 = 6), record 2 Plan 106
  //    asks after sell-out, sell 2 Houjicha (unlinked), and discard leftover
  //    Houjicha at day close so measured shelf waste > 0.
  await placeMenuOrder("hotcake_1", "hotcake_financier", 2);
  await placeMenuOrder("hotcake_2", "hotcake_financier", 4);
  await placeMenuOrder("houjicha_1", "financier_houjicha", 2);
  await reconcileFeed();

  const hotcakeVariantId = hotcakeItem.variantIds[0];
  if (hotcakeVariantId === undefined)
    throw new Error("Missing hotcake variant");
  for (const askId of ["ask_plan107_1", "ask_plan107_2"]) {
    const asked = await operate(
      { organisationId },
      operator,
      "sell_out_ask.record",
      { variantId: hotcakeVariantId, askId },
      askId,
    );
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
  }

  const bakeBoardBeforeDiscard = await readBoard(organisationId, owner.session);
  const houjichaCounter = bakeBoardBeforeDiscard.products.find(
    (p) => p.name === HOUJICHA,
  );
  const leftovers = houjichaCounter?.counterPieces ?? 0;
  expect(leftovers).toBeGreaterThan(0);
  const discarded = await send(
    `${base}/operations/counter_leftovers.discard`,
    operator.session,
    "POST",
    {
      input: {
        inventoryItemId: houjichaItem.inventoryItemId,
        pieces: leftovers,
      },
    },
  );
  expect(discarded.status, JSON.stringify(discarded.body)).toBe(200);
  await reconcileFeed();

  // Set a bake stock level for Hotcake (verifying single-owner link + production_plan).
  const putLevelRes = await putLevel(organisationId, owner.session, {
    inventoryItemId: hotcakeItem.inventoryItemId,
    productName: HOTCAKE,
    levelPieces: 24,
    piecesPerGroup: 8,
    workflowId: WORKFLOW_ID,
    kitchenLocation: LOCATION_CAFE,
    expectedRevision: null,
  });
  expect(putLevelRes.status, JSON.stringify(putLevelRes.body)).toBe(200);

  // 3. Verify kitchen_product_workflow permissions & optimistic concurrency.
  const operatorPut = await bindProductWorkflow({ organisationId }, operator, {
    locationId: LOCATION_CAFE,
    inventoryItemId: hotcakeItem.inventoryItemId,
    workflowId: WORKFLOW_ID,
    outputDestinationId: null,
    expectedRevision: 1,
  });
  expect(operatorPut.status).toBe(404);
  expect(operatorPut.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  const stalePut = await bindProductWorkflow({ organisationId }, owner, {
    locationId: LOCATION_CAFE,
    inventoryItemId: hotcakeItem.inventoryItemId,
    workflowId: WORKFLOW_ID,
    outputDestinationId: null,
    expectedRevision: 99,
  });
  expect(stalePut.status).toBe(409);
  expect(stalePut.body).toMatchObject({ error: "product_workflow_stale" });

  // Snapshot live Commerce stock before running any simulations.
  const stockBefore = await required(
    providerClient().readStockSnapshot(MERCHANT_ID),
  );
  const countsBefore = stockBefore.commerce.resources.inventoryPositions.map(
    (p) => ({
      id: p.id,
      onHand: p.balance.kind === "accounted" ? p.balance.onHand.amount : null,
    }),
  );

  // 4. Run analytics replay via control route (viewer refused; operator runs).
  const runAnalytics = async (
    person: Member,
    payload: Record<string, unknown>,
  ): Promise<{
    status: number;
    raw: unknown;
    parsed: AnalyticsScenarioRunResponse | null;
  }> => {
    const res = await send(
      `${base}/kitchen/scenarios/from-analytics`,
      person.session,
      "POST",
      payload,
    );
    return {
      status: res.status,
      raw: res.body,
      parsed:
        res.status === 200 ? parseAnalyticsScenarioRunResponse(res.body) : null,
    };
  };

  const viewerRun = await runAnalytics(viewer, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "historical_day",
    localDate: todayLocal,
    targetWeekday: null,
    lookbackDays: null,
    demandScalePct: 100,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: false,
    seed: 107,
  });
  expect(viewerRun.status).toBe(404);
  expect(viewerRun.raw).toMatchObject({
    error: "organisation_role_insufficient",
  });

  const historicalObserved = await runAnalytics(operator, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "historical_day",
    localDate: todayLocal,
    targetWeekday: null,
    lookbackDays: null,
    demandScalePct: 100,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: false,
    seed: 107,
  });
  expect(
    historicalObserved.status,
    JSON.stringify(historicalObserved.raw),
  ).toBe(200);
  const obs = historicalObserved.parsed;
  if (obs === null) throw new Error("Invalid analytics replay response");

  // Exact arrivals, linked SKU run, unmodelled SKU explicit, unverified banner, zero PII.
  const obsSerialized = JSON.stringify(obs);
  expect(obsSerialized).not.toContain(BUYER_EMAIL);
  expect(obsSerialized).not.toContain("order_");
  expect(obsSerialized).not.toContain("orderId");

  expect(obs.includeUncensoredDemand).toBe(false);
  expect(obs.linkedRuns).toHaveLength(1);
  const hotcakeRun = obs.linkedRuns[0];
  expect(hotcakeRun).toMatchObject({
    inventoryItemId: hotcakeItem.inventoryItemId,
    workflowId: WORKFLOW_ID,
    observedUnits: 6,
    uncensoredAddedUnits: 0,
    runStatus: "completed",
  });
  expect(hotcakeRun?.unverifiedNativeTasks).toBeGreaterThan(0);
  expect(obs.unverifiedBanner).toBe(
    `Unverified physics (${obs.totalUnverifiedNativeTasks} ${obs.totalUnverifiedNativeTasks === 1 ? "step" : "steps"} using assumed timing)`,
  );
  expect(obs.unmodelledSkus).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        inventoryItemId: houjichaItem.inventoryItemId,
        observedUnits: 2,
        uncensoredAddedUnits: 0,
      }),
    ]),
  );
  expect(obs.calibration.shelfWastePct).toBeGreaterThan(0);

  // 5. Opt-in Plan 106 uncensored demand adds lost pieces tagged "assumed".
  const historicalUncensored = await runAnalytics(operator, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "historical_day",
    localDate: todayLocal,
    targetWeekday: null,
    lookbackDays: null,
    demandScalePct: 100,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: true,
    seed: 107,
  });
  expect(
    historicalUncensored.status,
    JSON.stringify(historicalUncensored.raw),
  ).toBe(200);
  const unc = historicalUncensored.parsed;
  if (unc === null) throw new Error("Invalid uncensored replay response");
  expect(unc.includeUncensoredDemand).toBe(true);
  expect(unc.provenance).toBe("assumed");
  expect(unc.linkedRuns[0]?.observedUnits).toBe(6);
  expect(unc.linkedRuns[0]?.uncensoredAddedUnits).toBeGreaterThanOrEqual(2);

  // 6. Weekday curve & production plan modes both execute cleanly.
  const weekdayCurve = await runAnalytics(operator, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "weekday_curve",
    localDate: null,
    targetWeekday,
    lookbackDays: 28,
    demandScalePct: 150,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: false,
    seed: 107,
  });
  expect(weekdayCurve.status, JSON.stringify(weekdayCurve.raw)).toBe(200);
  expect(weekdayCurve.parsed?.demandScalePct).toBe(150);
  expect(weekdayCurve.parsed?.linkedRuns[0]?.runStatus).toBe("completed");

  const prodPlan = await runAnalytics(operator, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "production_plan",
    localDate: null,
    targetWeekday: null,
    lookbackDays: null,
    demandScalePct: 100,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: false,
    seed: 107,
  });
  expect(prodPlan.status, JSON.stringify(prodPlan.raw)).toBe(200);
  expect(prodPlan.parsed?.linkedRuns[0]?.observedUnits).toBe(24);
  expect(
    prodPlan.parsed?.linkedRuns[0]?.scheduledBatches,
  ).toBeGreaterThanOrEqual(1);

  // 7. Physics summary provenance: browser upload cannot spoof container_verified;
  //    container_verified upgrades browser_reported in place.
  const modelHash = parseSha256Hex(PINNED_COLD_CELL.modelHash);
  const controllerSourceHash = parseSha256Hex(
    PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
  );
  if (!modelHash.ok || !controllerSourceHash.ok) {
    throw new Error("Pinned hashes invalid");
  }
  const summaryKey = await nativeOperationSummaryKey({
    modelHash: modelHash.value,
    controllerSourceHash: controllerSourceHash.value,
    skill: authoredId("skill", "rack-transfer"),
    parameters: modelHash.value,
  });
  const summaryPayload = {
    schemaVersion: NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
    key: summaryKey,
    modelHash: modelHash.value,
    controllerSourceHash: controllerSourceHash.value,
    skill: "rack-transfer",
    parameters: modelHash.value,
    steps: 6250,
    durationMicroseconds: 12_500_000,
    events: [
      { kind: "pickup", step: 2100 },
      { kind: "placement", step: 6250 },
    ],
    outcome: { kind: "completed", measurements: [] },
    sourceCheckpointDigest: "c".repeat(64),
    recordedAt: 1_764_300_000_000,
    // Client attempts to spoof trusted container provenance over HTTP:
    provenance: "container_verified",
  };
  const browserUpload = await send(
    `${base}/bakery/physics-summaries`,
    operator.session,
    "POST",
    { summaries: [summaryPayload] },
  );
  expect(browserUpload.status, JSON.stringify(browserUpload.body)).toBe(200);
  expect(browserUpload.body).toEqual({ stored: 1, existing: 0 });

  const afterBrowserSummary = await runAnalytics(operator, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "historical_day",
    localDate: todayLocal,
    targetWeekday: null,
    lookbackDays: null,
    demandScalePct: 100,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: false,
    seed: 107,
  });
  expect(afterBrowserSummary.status).toBe(200);
  expect(afterBrowserSummary.parsed?.totalUnverifiedNativeTasks).toBe(0);
  expect(afterBrowserSummary.parsed?.unverifiedBanner).toBeNull();
  expect(
    afterBrowserSummary.parsed?.linkedRuns[0]?.verificationTasks.every(
      (t) => t.status === "verified" && t.provenance === "browser_reported",
    ),
  ).toBe(true);

  // Trusted container verification upgrades browser_reported -> container_verified.
  const upgraded = await storePhysicsSummaries(
    env,
    parsedOrg.value,
    [summaryPayload],
    "container_verified",
  );
  expect(upgraded).toEqual({ ok: true, stored: 0, upgraded: 1, existing: 0 });

  const afterContainerUpgrade = await runAnalytics(operator, {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    mode: "historical_day",
    localDate: todayLocal,
    targetWeekday: null,
    lookbackDays: null,
    demandScalePct: 100,
    shiftStartMinute,
    shiftHorizonSeconds: 86_400,
    includeUncensoredDemand: false,
    seed: 107,
  });
  expect(afterContainerUpgrade.status).toBe(200);
  expect(
    afterContainerUpgrade.parsed?.linkedRuns[0]?.verificationTasks.every(
      (t) => t.status === "verified" && t.provenance === "container_verified",
    ),
  ).toBe(true);

  // 8. Sous Chef agent runs headless (no open browser) for read, analytics run,
  //    and shared-draft binding update.
  await chatThrough(fixture, owner, "GETREADY");
  await chatThrough(fixture, owner, "READLINKS");
  expect(toolValue(lastOutput(journey, "READLINKS"))).toMatchObject({
    ok: true,
    locationId: LOCATION_CAFE,
  });

  await chatThrough(fixture, owner, "RUNANALYTICS");
  const agentRunOutput = toolValue(lastOutput(journey, "RUNANALYTICS"));
  expect(agentRunOutput).toMatchObject({
    ok: true,
    mode: "historical_day",
    totalUnverifiedNativeTasks: 0,
    unverifiedBanner: null,
  });
  expect(JSON.stringify(agentRunOutput)).not.toContain(BUYER_EMAIL);
  expect(JSON.stringify(agentRunOutput)).not.toContain("order_");

  // The link of a product is the operation `kitchen_product_workflow.bind`
  // (FND-12): the chat grants kitchen.product_workflow.edit, and the link
  // then waits on one card of the owner, which names the product and the
  // recipe in values. No link exists before the owner answers.
  const linkChat = await chatThrough(fixture, owner, "SETLINK");
  expect(lastOutput(journey, "SETLINK")).toContain("operation_staged");
  expect(
    (await readLinks(viewer)).bindings.map((b) => b.inventoryItemId),
  ).not.toContain(houjichaItem.inventoryItemId);
  expect(await waitingOperations({ organisationId }, owner)).toMatchObject([
    {
      operation: "kitchen_product_workflow.bind",
      level: 2,
      facts: [
        { label: { en: "Product" }, after: HOUJICHA, written: true },
        { label: { en: "Recipe workflow" }, before: null, written: true },
      ],
    },
  ]);
  expect(
    (await allowWaitingOperation({ organisationId }, owner, linkChat)).status,
  ).toBe(200);
  const agentLink = (await readLinks(viewer)).bindings.find(
    (b) => b.inventoryItemId === houjichaItem.inventoryItemId,
  );
  expect(agentLink).toMatchObject({
    locationId: LOCATION_CAFE,
    workflowId: WORKFLOW_ID,
    revision: 1,
  });

  // The owner removes the link on the page and sets it again: a second
  // remove finds no link, and a link that stands writes nothing.
  const link = {
    locationId: LOCATION_CAFE,
    inventoryItemId: houjichaItem.inventoryItemId,
  };
  const unlinked = await unbindProductWorkflow({ organisationId }, owner, {
    ...link,
    expectedRevision: 1,
  });
  expect(unlinked.body).toMatchObject({ outcome: { unbound: true } });
  const unlinkedAgain = await unbindProductWorkflow({ organisationId }, owner, {
    ...link,
    expectedRevision: null,
  });
  expect(unlinkedAgain.body).toMatchObject({ outcome: { unbound: false } });
  const relinked = await bindProductWorkflow({ organisationId }, owner, {
    ...link,
    workflowId: WORKFLOW_ID,
    outputDestinationId: null,
    expectedRevision: 0,
  });
  expect(relinked.body).toMatchObject({
    outcome: { revision: 1, changed: true },
  });
  const linkedAgain = await bindProductWorkflow({ organisationId }, owner, {
    ...link,
    workflowId: WORKFLOW_ID,
    outputDestinationId: null,
    expectedRevision: null,
  });
  expect(linkedAgain.body).toMatchObject({
    outcome: { revision: 1, changed: false },
  });

  // Readback confirms Houjicha is now linked and no longer unmodelled.
  const linksAfterAgent = await readLinks(viewer);
  expect(linksAfterAgent.bindings.map((b) => b.inventoryItemId)).toEqual(
    expect.arrayContaining([
      hotcakeItem.inventoryItemId,
      houjichaItem.inventoryItemId,
    ]),
  );

  // 9. Zero mutation to live Commerce stock across all simulation runs.
  const stockAfter = await required(
    providerClient().readStockSnapshot(MERCHANT_ID),
  );
  const countsAfter = stockAfter.commerce.resources.inventoryPositions.map(
    (p) => ({
      id: p.id,
      onHand: p.balance.kind === "accounted" ? p.balance.onHand.amount : null,
    }),
  );
  expect(countsAfter).toEqual(countsBefore);

  await writeArtifact("plan-107/phase-1b-analytics-replay.json", {
    locationId: LOCATION_CAFE,
    timeZone: TIME_ZONE,
    localDate: todayLocal,
    observedRun: obs,
    uncensoredRun: unc,
    afterBrowserSummary: afterBrowserSummary.parsed,
    afterContainerUpgrade: afterContainerUpgrade.parsed,
    agentRunOutput,
    agentLink,
  });
}

async function setupPatisserie(
  organisationId: string,
  owner: Member,
): Promise<void> {
  await connectCommerceFixture(organisationId, owner.userId, MERCHANT_ID);
  const admin = providerClient();
  await required(
    admin.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    }),
  );
  await publishCafeMenu(MERCHANT_ID, {
    kind: "schedule",
    timeZone: TIME_ZONE,
    slots: [
      {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        startsAt: "00:00",
        endsAt: "24:00",
      },
    ],
  });
  await configurePatisserieMenu(admin, MERCHANT_ID, new Date(), 14, {
    entityPlane: {
      client: new CommerceEntityPlaneClient({
        baseUrl: "http://commerce.test",
        serviceToken: "commerce-e2e-token",
        fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
      }),
      organisationId,
      principalId: owner.userId,
    },
  });
  await reconcileFeed();
}

async function applyAnalyticsFinancierWorkflow(
  organisationId: string,
  owner: Member,
): Promise<void> {
  const compiled = await compileFinancierRecipe(
    financierRecipeInput(3, 2, 900),
    PINNED_COLD_CELL,
  );
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.error));
  const response = await send(
    `${controlBase(organisationId)}/bakery/workflows/${WORKFLOW_ID}/apply`,
    owner.session,
    "POST",
    {
      document: importScenario(compiled.value, {
        title: "Financier Analytics",
        recipe: "financier",
      }),
      baseDigest: null,
    },
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
}

async function placeMenuOrder(
  key: string,
  slug: string,
  quantity: number,
): Promise<void> {
  await placePickupOrder(
    MERCHANT_ID,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: "menu_cafe_main",
        menuEntryId: `menu_entry_patisserie_${slug}`,
        modifierOptionIds: [],
        quantity,
      },
    ],
    { key, email: BUYER_EMAIL },
  );
}
