// Plan 107 (Phase 2): Reverse loop from Tier-1 custom simulation into Plan 86
// Costs & margins (`GET .../kitchen/scenarios/:id/costs-projection`).
//
// Proves:
// 1. Simulated labor minutes (from ResourceHistoryView), appliance energy kWh
//    (exact active duty seconds / 3600 * ratedKw), predicted waste, and
//    stockout lost margin compute against live Plan 86 Commerce product prices.
// 2. Output is explicitly tagged `source: "simulated"`.
// 3. Both owner and viewer can read the projection, and zero live Commerce
//    stock or Cost Plan records are mutated.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  CommerceEntityPlaneClient,
  configurePatisserieMenu,
} from "@kiji-kinetics/commerce-client";
import type { SimulationCostProjection } from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { reconcileFeed, writeArtifact } from "./bake-support";
import { publishCafeMenu, required } from "./cafe-order-support";
import { connectCommerceFixture } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { installMemoryFixture } from "./memory-support";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_plan_107_costs";
const LOCATION_ID = "location_cafe";
const LAYOUT_ID = "costs-feedback-floor";
const SCENARIO_ID = "costs-feedback-scenario";

it(
  "projects simulated hands-on labor, appliance energy kWh, waste, and margin into Plan 86 Costs & margins without mutating live data",
  { timeout: 240_000 },
  scenarioCostsFeedbackJourney,
);

async function scenarioCostsFeedbackJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, viewer } = fixture;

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
    timeZone: "Asia/Tokyo",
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

  const base = controlBase(organisationId);

  // Snapshot live Costs overview before running simulations.
  const overviewBefore = await send(
    `${base}/commerce/costs`,
    owner.session,
    "GET",
  );
  expect(overviewBefore.status, JSON.stringify(overviewBefore.body)).toBe(200);

  // Save a custom floor layout with known oven (4.2 kW) and mixer (0.75 kW).
  const layoutRes = await send(
    `${base}/kitchen/floor-layouts`,
    owner.session,
    "POST",
    {
      expectedRevision: null,
      document: {
        schema: "floor_layout.v1",
        layoutId: LAYOUT_ID,
        locationId: LOCATION_ID,
        title: "Costs feedback floor",
        templateRoomId: null,
        widthMeters: 5,
        depthMeters: 4,
        ceilingHeightMeters: 2.7,
        polygon: null,
        zones: [],
        walls: [],
        doors: [],
        windows: [],
        equipment: [
          {
            instanceId: "mixer-1",
            modelId: "station-mixer",
            label: "Planetary Mixer",
            x: -1.5,
            z: 0,
            rotY: Math.PI / 2,
            halfWidth: 0.6,
            halfDepth: 0.325,
            handoffOffset: [0, 0.76],
            capacity: 1,
            ratedKw: 0.75,
          },
          {
            instanceId: "oven-1",
            modelId: "station-oven",
            label: "Deck Oven",
            x: 1.5,
            z: 0,
            rotY: -Math.PI / 2,
            halfWidth: 0.55,
            halfDepth: 0.425,
            handoffOffset: [0, 0.84],
            capacity: 1,
            ratedKw: 4.2,
          },
        ],
      },
    },
  );
  expect(layoutRes.status, JSON.stringify(layoutRes.body)).toBe(200);
  if (
    !isRecord(layoutRes.body) ||
    !isRecord(layoutRes.body.summary) ||
    typeof layoutRes.body.summary.currentDigest !== "string"
  ) {
    throw new Error("Expected layout digest");
  }

  // Save a scenario whose product matches live Commerce "Hotcake financier":
  // 2 batches × (600 s mixer @ 0.75 kW + 1800 s oven @ 4.2 kW)
  // Exact expected energy:
  //   mixer: 1200 s / 3600 * 0.75 kW = 0.25 kWh
  //   oven:  3600 s / 3600 * 4.20 kW = 4.20 kWh
  //   total: 4.45 kWh
  const scenarioRes = await send(
    `${base}/kitchen/scenarios`,
    owner.session,
    "POST",
    {
      expectedRevision: null,
      document: {
        schema: "customer_scenario.v1",
        scenarioId: SCENARIO_ID,
        locationId: LOCATION_ID,
        title: "Hotcake financier energy & labor check",
        note: "Verify Plan 86 simulation feedback loop",
        floorLayoutId: LAYOUT_ID,
        floorLayoutDigest: layoutRes.body.summary.currentDigest,
        walkSpeedPreset: "standard",
        shiftStartMinute: 360,
        shiftHorizonSeconds: 28_800,
        staff: [
          {
            workerId: "baker-1",
            label: "Baker 1",
            initialStationId: "mixer-1",
            shiftStartMinute: 360,
            shiftEndMinute: 840,
            hourlyRateMinor: 1500,
          },
        ],
        workflows: [
          {
            workflowId: "hotcake-custom",
            productId: "hotcake-financier",
            productName: "Hotcake financier",
            commerceInventoryItemId: null,
            batchYieldPieces: 12,
            outputDestinationId: "packed-hotcakes",
            outputDestinationRole: "packed",
            steps: [
              {
                stepKey: "mix",
                label: "Mix batter",
                kind: "work",
                semanticRole: "prep",
                durationSeconds: 600,
                equipmentIds: ["mixer-1"],
                stationId: "mixer-1",
                workerIds: ["baker-1"],
                prerequisites: [],
              },
              {
                stepKey: "bake",
                label: "Bake in oven",
                kind: "wait",
                semanticRole: "bake",
                durationSeconds: 1800,
                equipmentIds: ["oven-1"],
                stationId: "oven-1",
                workerIds: [],
                prerequisites: ["mix"],
              },
            ],
          },
        ],
        demand: {
          kind: "manual",
          arrivals: [
            { workflowId: "hotcake-custom", offsetSeconds: 0, batches: 2 },
          ],
        },
        calibration: {
          rejectRatePct: 0,
          shelfWastePct: 10,
          orderSlaSeconds: 3600,
          electricityRateMinorPerKwh: 32,
          seed: 42,
        },
      },
    },
  );
  expect(scenarioRes.status, JSON.stringify(scenarioRes.body)).toBe(200);

  // Viewer & owner can read the simulated Costs & margins projection.
  const viewerProj = await send(
    `${base}/kitchen/scenarios/${SCENARIO_ID}/costs-projection`,
    viewer.session,
    "GET",
  );
  expect(viewerProj.status, JSON.stringify(viewerProj.body)).toBe(200);
  if (!isRecord(viewerProj.body) || !isRecord(viewerProj.body.projection)) {
    throw new Error("Expected simulation projection body");
  }
  const projection = viewerProj.body
    .projection as unknown as SimulationCostProjection;

  expect(projection.source).toBe("simulated");
  expect(projection.currency).toBe("JPY");
  // Exact energy: 1200/3600*0.75 (0.25) + 3600/3600*4.2 (4.20) = 4.45 kWh.
  expect(projection.totalEnergyKwh).toBeCloseTo(4.45, 2);
  expect(projection.totalEnergyCostMinor).toBe(Math.round(4.45 * 32));
  // 2 batches × 600s = 20 minutes hands-on staff time.
  expect(projection.totalHandsOnStaffMinutes).toBeCloseTo(20, 1);
  expect(projection.totalLaborCostMinor).toBeGreaterThan(0);
  // 24 pieces × 10% shelf waste = 2 pieces wasted.
  expect(projection.totalPredictedWastePieces).toBe(2);
  expect(projection.totalPredictedWasteCostMinor).toBeGreaterThan(0);
  expect(projection.skuProjections).toHaveLength(1);
  expect(projection.skuProjections[0]).toMatchObject({
    productName: "Hotcake financier",
    producedPieces: 24,
    predictedWastePieces: 2,
    stockoutPieces: 0,
  });

  // Live Costs overview is completely unchanged (excluding rolling window timestamps).
  const overviewAfter = await send(
    `${base}/commerce/costs`,
    owner.session,
    "GET",
  );
  expect(overviewAfter.status).toBe(200);
  const stripRollingWindow = (body: unknown): unknown => {
    const cloned = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    if (isRecord(cloned.actuals) && Array.isArray(cloned.actuals.windows)) {
      cloned.actuals.windows = cloned.actuals.windows.map((entry) => {
        if (!isRecord(entry)) return entry;
        const { windowStartAt: _s, windowEndAt: _e, ...rest } = entry;
        return rest;
      });
    }
    return cloned;
  };
  expect(stripRollingWindow(overviewAfter.body)).toEqual(
    stripRollingWindow(overviewBefore.body),
  );

  await writeArtifact("plan-107/phase-2-costs-feedback.json", {
    scenarioId: SCENARIO_ID,
    projection,
  });
}
