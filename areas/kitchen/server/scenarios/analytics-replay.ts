import { lowerWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import {
  applyAnalyticsDemandToScenario,
  compileAnalyticsDemand,
  deterministicInspectionOutcome,
  type ProductWorkflowBindingInput,
  type SellOutLostDemandInput,
} from "@kiji-kinetics/production-simulation/analytics-demand";
import {
  runRecordedSchedule,
  unverifiedPhysicsBanner,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { localClock } from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import type { CommerceSkuDemandTimelineV1 } from "@kiji-kinetics/commerce-client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { isIanaTimezone } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  AnalyticsScenarioRunRequest,
  AnalyticsScenarioRunResponse,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { r2PhysicsSummaryStore } from "../bakery/physics-summaries";
import { readCurrentWorkflow } from "../bakery/workflow-revisions";
import { listBakeStockLevels } from "../bakes/records";
import { lostPiecesOf } from "../bakes/sell-outs";
import { readCostsOverview } from "../cost-commands";
import {
  listKitchenProductWorkflows,
  resolveCommerceCatalogForLocation,
} from "./product-workflows";

/**
 * Plan 107 phase 1B: compiles and runs a Tier-1 headless simulation directly
 * from Kiji Pantry sales, stock, waste and Plan 106 sell-out analytics.
 *
 * Strictly read-only toward Commerce: mutates zero stock, zero orders, and
 * dispatches zero physical hardware. Emits zero buyer PII or raw `order_id`.
 */

export type AnalyticsScenarioError = Readonly<{
  code:
    | "analytics_scenario_invalid"
    | "commerce_not_connected"
    | "commerce_unavailable";
  message: string;
}>;

const DAY_MS = 86_400_000;

/**
 * Resolves the UTC epoch millisecond matching `YYYY-MM-DDT00:00:00` in an IANA
 * timezone (including DST transitions) using `localClock`.
 */
function localMidnightUtcMs(localDate: string, timeZone: string): number {
  const approx = Date.parse(`${localDate}T00:00:00.000Z`);
  let guess = approx;
  for (let pass = 0; pass < 3; pass += 1) {
    const clock = localClock(guess, timeZone);
    const diff = approx - clock.asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

function nextLocalDate(localDate: string): string {
  const utc = Date.parse(`${localDate}T00:00:00.000Z`) + DAY_MS;
  return new Date(utc).toISOString().slice(0, 10);
}

function localMinuteOfDay(isoInstant: string, timeZone: string): number {
  const ms = Date.parse(isoInstant);
  if (!Number.isFinite(ms)) return 0;
  const clock = localClock(ms, timeZone);
  return Math.floor(((clock.asUtc % DAY_MS) + DAY_MS) % DAY_MS / 60_000);
}

export async function runAnalyticsScenario(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    actor: string;
    request: AnalyticsScenarioRunRequest;
    now?: number;
  }>,
): Promise<Result<AnalyticsScenarioRunResponse, AnalyticsScenarioError>> {
  const { env, scope, request } = input;
  const now = input.now ?? Date.now();
  if (!isIanaTimezone(request.timeZone)) {
    return {
      ok: false,
      error: {
        code: "analytics_scenario_invalid",
        message: "Provide a valid IANA time zone (for example Asia/Tokyo).",
      },
    };
  }
  if (request.mode === "historical_day" && request.localDate === null) {
    return {
      ok: false,
      error: {
        code: "analytics_scenario_invalid",
        message: "historical_day mode requires localDate (YYYY-MM-DD).",
      },
    };
  }

  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!binding.ok) {
    return {
      ok: false,
      error: {
        code: "commerce_not_connected",
        message: "Connect Commerce before running analytics-informed scenarios.",
      },
    };
  }
  const caller = {
    kind: "organisation",
    organisationId: scope.organisationId,
    actor: input.actor,
  } as const;
  const client = createCommerceClient(env, undefined, caller);
  const plane = createCommerceEntityPlaneClient(env, undefined, caller);
  if (client === null || plane === null) {
    return {
      ok: false,
      error: {
        code: "commerce_unavailable",
        message: "Commerce client is unavailable.",
      },
    };
  }
  const merchantId = binding.value.merchantId;

  // Determine exact query window in UTC.
  const lookbackDays = request.lookbackDays ?? 28;
  let windowStartIso: string;
  let windowEndIso: string;
  if (request.mode === "historical_day" && request.localDate !== null) {
    const startMs = localMidnightUtcMs(request.localDate, request.timeZone);
    const endMs = localMidnightUtcMs(
      nextLocalDate(request.localDate),
      request.timeZone,
    );
    windowStartIso = new Date(startMs).toISOString();
    windowEndIso = new Date(endMs).toISOString();
  } else {
    const todayLocal = localClock(now, request.timeZone).date;
    const endMs = localMidnightUtcMs(
      nextLocalDate(todayLocal),
      request.timeZone,
    );
    const startDate = new Date(
      Date.parse(`${todayLocal}T00:00:00.000Z`) - (lookbackDays - 1) * DAY_MS,
    )
      .toISOString()
      .slice(0, 10);
    const startMs = localMidnightUtcMs(startDate, request.timeZone);
    windowStartIso = new Date(startMs).toISOString();
    windowEndIso = new Date(endMs).toISOString();
  }

  const [
    snapshotResult,
    overviewResult,
    workflowBindings,
    bakeLevels,
    timelineResult,
    sellOutResult,
  ] = await Promise.all([
    client.readStockSnapshot(merchantId),
    readCostsOverview({
      adminClient: client,
      entityPlaneClient: plane,
      organisationId: scope.organisationId,
      merchantId,
      nowMs: now,
      db: scope.database,
    }),
    listKitchenProductWorkflows(
      scope.database,
      scope.organisationId,
      request.locationId,
    ),
    listBakeStockLevels(scope.database, scope.organisationId),
    request.mode === "production_plan"
      ? Promise.resolve(null)
      : client.readSkuDemandTimeline(
          merchantId,
          request.mode === "historical_day"
            ? {
                mode: "exact",
                locationId: request.locationId,
                timeZone: request.timeZone,
                start: windowStartIso,
                end: windowEndIso,
              }
            : {
                mode: "buckets",
                locationId: request.locationId,
                timeZone: request.timeZone,
                start: windowStartIso,
                end: windowEndIso,
                bucketMinutes: 30,
              },
        ),
    request.includeUncensoredDemand && request.mode !== "production_plan"
      ? client.readSellOutReport(merchantId, {
          locationId: request.locationId,
          timeZone: request.timeZone,
          start: windowStartIso,
          end: windowEndIso,
        })
      : Promise.resolve(null),
  ]);

  if (!snapshotResult.ok) {
    return {
      ok: false,
      error: {
        code: "commerce_unavailable",
        message: "Could not read Commerce catalog and stock snapshot.",
      },
    };
  }
  if (timelineResult !== null && !timelineResult.ok) {
    return {
      ok: false,
      error: {
        code: "commerce_unavailable",
        message: "Could not read SKU demand timeline from Commerce.",
      },
    };
  }

  const timeline: CommerceSkuDemandTimelineV1 | null =
    timelineResult !== null && timelineResult.ok ? timelineResult.value : null;

  const resolvedCatalog = resolveCommerceCatalogForLocation(
    snapshotResult.value,
    request.locationId,
    merchantId,
  );
  const catalogByAnyItemId = new Map<
    string,
    (typeof resolvedCatalog.catalogProducts)[number]
  >();
  for (const item of resolvedCatalog.catalogProducts) {
    catalogByAnyItemId.set(item.inventoryItemId, item);
  }
  for (const rawItem of snapshotResult.value.commerce.resources.inventoryItems) {
    const canonical = commerceCanonicalResourceId(merchantId, rawItem.id);
    const resolvedItem = catalogByAnyItemId.get(canonical);
    if (resolvedItem !== undefined) {
      catalogByAnyItemId.set(rawItem.id, resolvedItem);
    }
  }

  // Convert D1 kitchen_product_workflow bindings using live Commerce catalog data.
  const productWorkflows: ProductWorkflowBindingInput[] = workflowBindings.map(
    (bindingRow) => {
      const live = catalogByAnyItemId.get(bindingRow.inventoryItemId);
      const level = bakeLevels.find(
        (l) =>
          l.inventoryItemId === bindingRow.inventoryItemId ||
          (live !== undefined && l.inventoryItemId === live.inventoryItemId),
      );
      return {
        inventoryItemId: live?.inventoryItemId ?? bindingRow.inventoryItemId,
        variantIds: live?.variantIds ?? [],
        productName:
          live?.productName ?? level?.productName ?? bindingRow.inventoryItemId,
        workflowId: bindingRow.workflowId,
        outputDestinationId: bindingRow.outputDestinationId,
        batchYieldPieces: live?.batchYieldPieces ?? level?.piecesPerGroup ?? 1,
      };
    },
  );

  // Plan 106 opt-in uncensored demand using Plan 106's exact `lostPiecesOf`.
  const sellOutLostDemand: SellOutLostDemandInput[] = [];
  if (
    request.includeUncensoredDemand &&
    sellOutResult !== null &&
    sellOutResult.ok
  ) {
    const report = sellOutResult.value;
    const todayLocal = localClock(now, report.timeZone).date;
    const byVariant = new Map<
      string,
      { lostPieces: number; dayCount: number; startMinutes: number[] }
    >();
    for (const day of report.days) {
      if (
        request.mode === "historical_day" &&
        request.localDate !== null &&
        day.localDate !== request.localDate
      ) {
        continue;
      }
      if (
        request.mode === "weekday_curve" &&
        request.targetWeekday !== null
      ) {
        const weekday = new Date(`${day.localDate}T00:00:00.000Z`).getUTCDay();
        if (weekday !== request.targetWeekday) continue;
      }
      const lost = lostPiecesOf(
        day,
        report,
        day.localDate === todayLocal,
        now,
      );
      if (lost <= 0) continue;
      const entry = byVariant.get(day.variantId) ?? {
        lostPieces: 0,
        dayCount: 0,
        startMinutes: [],
      };
      entry.lostPieces += lost;
      entry.dayCount += 1;
      for (const period of day.soldOut) {
        entry.startMinutes.push(localMinuteOfDay(period.at, report.timeZone));
      }
      byVariant.set(day.variantId, entry);
    }
    for (const [variantId, entry] of byVariant) {
      const lostPieces =
        request.mode === "weekday_curve"
          ? Math.round(entry.lostPieces / Math.max(1, entry.dayCount))
          : entry.lostPieces;
      if (lostPieces > 0) {
        sellOutLostDemand.push({
          variantId,
          lostPieces,
          soldOutStartMinutes: entry.startMinutes,
        });
      }
    }
  }

  // Opening stock snapshot from live Commerce inventory positions.
  const openingStock = resolvedCatalog.catalogProducts.map((item) => ({
    inventoryItemId: item.inventoryItemId,
    availablePieces: item.availablePieces,
  }));

  // Production targets from bake_stock_level when mode is production_plan.
  const productionTargets = bakeLevels.map((level) => {
    const live = catalogByAnyItemId.get(level.inventoryItemId);
    return {
      inventoryItemId: live?.inventoryItemId ?? level.inventoryItemId,
      productName: live?.productName ?? level.productName,
      targetPieces: level.levelPieces,
      piecesPerGroup: level.piecesPerGroup,
    };
  });

  // Measured waste calibration from Plan 86 Costs overview.
  const waste = overviewResult.ok ? overviewResult.value.measuredWaste : null;
  const orderCount =
    timeline === null
      ? 0
      : timeline.mode === "exact"
        ? timeline.arrivals.length
        : timeline.buckets.reduce((sum, b) => sum + b.orders, 0);
  const sampleDays =
    request.mode === "historical_day"
      ? 1
      : request.mode === "weekday_curve"
        ? lookbackDays
        : (waste?.windowDays ?? 0);

  const demand = compileAnalyticsDemand({
    mode: request.mode,
    locationId: request.locationId,
    timeZone: request.timeZone,
    shiftStartMinute: request.shiftStartMinute ?? undefined,
    shiftHorizonSeconds: request.shiftHorizonSeconds ?? undefined,
    targetWeekday: request.targetWeekday ?? undefined,
    demandScalePct: request.demandScalePct ?? undefined,
    includeUncensoredDemand: request.includeUncensoredDemand,
    seed: request.seed ?? undefined,
    skuDemandTimeline: timeline,
    sellOutLostDemand,
    productionTargets,
    openingStock,
    measuredWaste:
      waste === null
        ? null
        : {
            sampleDays: Math.max(sampleDays, waste.windowDays),
            orderCount: Math.max(
              orderCount,
              Math.round(waste.plannedBatchUnits),
            ),
            measuredBatchRejectPct: waste.measuredBatchRejectPct ?? 0,
            measuredShelfWastePct: waste.measuredShelfWastePct ?? 0,
          },
    productWorkflows,
    variantCatalog: resolvedCatalog.variantCatalog,
  });

  // Run each linked applied workflow through the Tier-1 recorded engine.
  const summaryStore = r2PhysicsSummaryStore(env, scope.organisationId);
  const linkedRuns: AnalyticsScenarioRunResponse["linkedRuns"][number][] = [];
  let totalVerifiedNativeTasks = 0;
  let totalUnverifiedNativeTasks = 0;

  for (const linked of demand.linkedProducts) {
    const current = await readCurrentWorkflow(
      env,
      scope.database,
      scope.organisationId,
      linked.workflowId,
    );
    if (current === null) {
      linkedRuns.push({
        inventoryItemId: linked.inventoryItemId,
        productName: linked.productName,
        workflowId: linked.workflowId,
        observedUnits: linked.observedUnits,
        uncensoredAddedUnits: linked.uncensoredAddedUnits,
        openingStockPieces: linked.openingStockPieces,
        netDemandUnits: linked.netDemandUnits,
        scheduledBatches: linked.scheduledBatches,
        runStatus: "workflow_missing",
        completedAtSeconds: 0,
        ordersCompleted: 0,
        ordersTotal: 0,
        verifiedNativeTasks: 0,
        unverifiedNativeTasks: 0,
        unverifiedBanner: null,
        verificationTasks: [],
      });
      continue;
    }

    const lowered = lowerWorkflowDocument(current.document);
    const scenario = applyAnalyticsDemandToScenario(lowered, demand, linked);
    const ran = await runRecordedSchedule(scenario, {
      summaryStore,
      horizonSeconds: demand.shiftHorizonSeconds,
      inspectionOutcome: (_task, index) =>
        deterministicInspectionOutcome(
          demand.calibration.deterministicRejectSchedule,
          index,
        ),
    });

    if (!ran.ok) {
      linkedRuns.push({
        inventoryItemId: linked.inventoryItemId,
        productName: linked.productName,
        workflowId: linked.workflowId,
        observedUnits: linked.observedUnits,
        uncensoredAddedUnits: linked.uncensoredAddedUnits,
        openingStockPieces: linked.openingStockPieces,
        netDemandUnits: linked.netDemandUnits,
        scheduledBatches: linked.scheduledBatches,
        runStatus: `refused:${ran.error.kind}`,
        completedAtSeconds: 0,
        ordersCompleted: 0,
        ordersTotal: 0,
        verifiedNativeTasks: 0,
        unverifiedNativeTasks: 0,
        unverifiedBanner: null,
        verificationTasks: [],
      });
      continue;
    }

    const report = ran.value;
    totalVerifiedNativeTasks += report.verification.verifiedNativeTasks;
    totalUnverifiedNativeTasks += report.verification.unverifiedNativeTasks;
    linkedRuns.push({
      inventoryItemId: linked.inventoryItemId,
      productName: linked.productName,
      workflowId: linked.workflowId,
      observedUnits: linked.observedUnits,
      uncensoredAddedUnits: linked.uncensoredAddedUnits,
      openingStockPieces: linked.openingStockPieces,
      netDemandUnits: linked.netDemandUnits,
      scheduledBatches: linked.scheduledBatches,
      runStatus: report.status,
      completedAtSeconds: report.completedAtSeconds,
      ordersCompleted: report.ordersCompleted,
      ordersTotal: report.ordersTotal,
      verifiedNativeTasks: report.verification.verifiedNativeTasks,
      unverifiedNativeTasks: report.verification.unverifiedNativeTasks,
      unverifiedBanner: report.verification.unverifiedBanner,
      verificationTasks: report.verification.tasks.map((task) => ({
        taskId: task.taskId,
        cellId: task.cellId,
        skill: task.skill,
        status: task.status,
        provenance: task.provenance,
        durationSeconds: task.durationSeconds,
      })),
    });
  }

  return {
    ok: true,
    value: {
      ok: true,
      locationId: demand.locationId,
      timeZone: demand.timeZone,
      mode: demand.mode,
      demandScalePct: demand.demandScalePct,
      includeUncensoredDemand: demand.includeUncensoredDemand,
      provenance: demand.provenance,
      truncated: timeline?.truncated ?? false,
      calibration: {
        rejectRatePct: demand.calibration.rejectRatePct,
        shelfWastePct: demand.calibration.shelfWastePct,
        sampleDays: demand.calibration.sampleDays,
        orderCount: demand.calibration.orderCount,
        provenance: demand.calibration.provenance,
      },
      openingStockLots: [...demand.openingStockLots],
      linkedRuns,
      unmodelledSkus: [...demand.unmodelledSkus],
      totalVerifiedNativeTasks,
      totalUnverifiedNativeTasks,
      unverifiedBanner: unverifiedPhysicsBanner(totalUnverifiedNativeTasks),
    },
  };
}
