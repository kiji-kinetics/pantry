import type { CommerceSkuDemandTimelineV1 } from "@kiji-kinetics/commerce-contracts/records/api-sku-demand-timeline";
import { authoredId } from "./identity.ts";
import {
  addQuantity,
  normalizeQuantity,
  type MaterialQuantity,
} from "./quantity.ts";
import type {
  ArrivalSource,
  CompiledScenario,
  InitialLot,
  Provenance,
} from "./scenario.ts";
import {
  MAX_LOGICAL_MICROSECONDS,
  TICK_MICROSECONDS,
  ZERO_TIME,
  logicalTime,
  type LogicalTime,
} from "./time.ts";

/**
 * Pure analytics-to-simulation demand compiler (Plan 107 phase 1B).
 *
 * Converts anonymized per-SKU Commerce demand timelines, optional Plan 106
 * uncensored lost-piece estimates, production plan targets, live opening stock,
 * and measured reject/waste rates into deterministic arrival schedules, opening
 * stock snapshots, calibrated reject schedules, and an explicit list of
 * unmodelled SKUs (so shop demand is never silently dropped).
 *
 * Stores zero buyer PII and zero `order_id` values.
 */

type AnalyticsDemandMode =
  | "historical_day"
  | "weekday_curve"
  | "production_plan";

export type ProductWorkflowBindingInput = Readonly<{
  inventoryItemId: string;
  variantIds: readonly string[];
  productName: string;
  workflowId: string;
  outputDestinationId: string | null;
  batchYieldPieces: number;
}>;

type VariantCatalogEntryInput = Readonly<{
  variantId: string;
  inventoryItemId: string | null;
  title: string;
}>;

export type SellOutLostDemandInput = Readonly<{
  variantId: string;
  lostPieces: number;
  /** Optional local-minute offsets (from midnight) where sell-out occurred. */
  soldOutStartMinutes?: readonly number[];
}>;

type ProductionTargetInput = Readonly<{
  inventoryItemId: string;
  productName: string;
  targetPieces: number;
  piecesPerGroup?: number;
}>;

type OpeningStockBalanceInput = Readonly<{
  inventoryItemId: string;
  availablePieces: number;
}>;

type MeasuredWasteInput = Readonly<{
  sampleDays: number;
  orderCount: number;
  measuredBatchRejectPct: number;
  measuredShelfWastePct: number;
}>;

type CompileAnalyticsDemandInput = Readonly<{
  mode: AnalyticsDemandMode;
  locationId: string;
  timeZone: string;
  /** Local minute of day when the simulated shift begins (default 360 = 06:00). */
  shiftStartMinute?: number;
  /** Horizon in seconds from shift start (default 28_800 = 8 hours). */
  shiftHorizonSeconds?: number;
  /** Target weekday (0 = Sunday .. 6 = Saturday) when mode is "weekday_curve". */
  targetWeekday?: number;
  /** Demand multiplier percentage (100 = baseline, e.g. Plan 86 weekDemandPct). */
  demandScalePct?: number;
  /** Plan 107 D3 opt-in toggle: false = observed sales only. */
  includeUncensoredDemand?: boolean;
  /** Deterministic seed for calibrated reject schedules. */
  seed?: number;
  skuDemandTimeline: CommerceSkuDemandTimelineV1 | null;
  sellOutLostDemand?: readonly SellOutLostDemandInput[];
  productionTargets?: readonly ProductionTargetInput[];
  openingStock?: readonly OpeningStockBalanceInput[];
  measuredWaste?: MeasuredWasteInput | null;
  productWorkflows: readonly ProductWorkflowBindingInput[];
  variantCatalog?: readonly VariantCatalogEntryInput[];
}>;

type AnalyticsArrivalEvent = Readonly<{
  offsetSeconds: number;
  time: LogicalTime;
  quantity: number;
  provenance: Provenance;
}>;

type LinkedProductDemand = Readonly<{
  inventoryItemId: string;
  productName: string;
  workflowId: string;
  outputDestinationId: string | null;
  batchYieldPieces: number;
  observedUnits: number;
  uncensoredAddedUnits: number;
  openingStockPieces: number;
  netDemandUnits: number;
  scheduledBatches: number;
  arrivals: readonly AnalyticsArrivalEvent[];
}>;

type UnmodelledSkuDemand = Readonly<{
  variantId: string;
  inventoryItemId: string | null;
  title: string;
  observedUnits: number;
  uncensoredAddedUnits: number;
}>;

type OpeningStockSnapshotLot = Readonly<{
  inventoryItemId: string;
  availablePieces: number;
  provenance: "measured";
}>;

type AnalyticsWasteCalibration = Readonly<{
  rejectRatePct: number;
  shelfWastePct: number;
  sampleDays: number;
  orderCount: number;
  provenance: Provenance;
  /** Deterministic accept/reject schedule indexed by inspection sequence. */
  deterministicRejectSchedule: readonly boolean[];
}>;

type CompiledAnalyticsDemand = Readonly<{
  mode: AnalyticsDemandMode;
  locationId: string;
  timeZone: string;
  shiftStartMinute: number;
  shiftHorizonSeconds: number;
  demandScalePct: number;
  includeUncensoredDemand: boolean;
  provenance: Provenance;
  linkedProducts: readonly LinkedProductDemand[];
  unmodelledSkus: readonly UnmodelledSkuDemand[];
  openingStockLots: readonly OpeningStockSnapshotLot[];
  calibration: AnalyticsWasteCalibration;
}>;

const DEFAULT_SHIFT_START_MINUTE = 6 * 60;
const DEFAULT_SHIFT_HORIZON_SECONDS = 8 * 3_600;
const MIN_MEASURED_DAYS = 14;
const CALIBRATION_SCHEDULE_LENGTH = 64;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function snapLogicalTime(offsetSeconds: number, horizonSeconds: number): LogicalTime {
  const clamped = clamp(Math.round(offsetSeconds), 0, Math.max(0, horizonSeconds - 1));
  const micros = Math.min(
    MAX_LOGICAL_MICROSECONDS,
    Math.floor((clamped * 1_000_000) / TICK_MICROSECONDS) * TICK_MICROSECONDS,
  );
  const parsed = logicalTime(micros);
  return parsed.ok ? parsed.value : ZERO_TIME;
}

/** Deterministic 32-bit mulberry32 PRNG for reproducible reject schedules. */
function seededNext(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const out = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [out, (state + 0x6d2b79f5) | 0];
}

function buildRejectSchedule(
  rejectRatePct: number,
  seed: number,
): readonly boolean[] {
  const rate = clamp(rejectRatePct, 0, 100) / 100;
  if (rate <= 0) {
    return Array.from({ length: CALIBRATION_SCHEDULE_LENGTH }, () => false);
  }
  const schedule: boolean[] = [];
  let state = seed | 0;
  for (let i = 0; i < CALIBRATION_SCHEDULE_LENGTH; i++) {
    const [sample, nextState] = seededNext(state);
    state = nextState;
    schedule.push(sample < rate);
  }
  return schedule;
}

/** Resolves the calibrated inspection outcome for a given inspection index. */
export function deterministicInspectionOutcome(
  schedule: readonly boolean[],
  index: number,
): "accept" | "reject" {
  if (schedule.length === 0) return "accept";
  return schedule[index % schedule.length] ? "reject" : "accept";
}

function mergeArrivals(
  events: readonly AnalyticsArrivalEvent[],
): readonly AnalyticsArrivalEvent[] {
  const byKey = new Map<
    string,
    {
      offsetSeconds: number;
      time: LogicalTime;
      quantity: number;
      provenance: Provenance;
    }
  >();
  for (const event of events) {
    if (event.quantity <= 0) continue;
    const key = `${event.time}:${event.provenance}`;
    const existing = byKey.get(key);
    if (existing === undefined) {
      byKey.set(key, { ...event });
    } else {
      existing.quantity += event.quantity;
    }
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.time !== b.time) return a.time - b.time;
    return a.provenance.localeCompare(b.provenance);
  });
}

function batchEventsFromPieceEvents(
  pieceEvents: readonly AnalyticsArrivalEvent[],
  openingStockPieces: number,
  batchYieldPieces: number,
  horizonSeconds: number,
): Readonly<{
  arrivals: readonly AnalyticsArrivalEvent[];
  netDemandUnits: number;
  scheduledBatches: number;
}> {
  const safeYield = Math.max(1, Math.round(batchYieldPieces));
  let stockRemaining = Math.max(0, Math.floor(openingStockPieces));
  let carryPieces = 0;
  let netDemandUnits = 0;
  let scheduledBatches = 0;
  const rawBatchEvents: AnalyticsArrivalEvent[] = [];

  for (const event of pieceEvents) {
    let needed = event.quantity;
    if (stockRemaining > 0) {
      const covered = Math.min(stockRemaining, needed);
      stockRemaining -= covered;
      needed -= covered;
    }
    if (needed <= 0) continue;
    netDemandUnits += needed;
    carryPieces += needed;
    const batchesNow = Math.ceil(carryPieces / safeYield);
    if (batchesNow > 0) {
      scheduledBatches += batchesNow;
      carryPieces -= batchesNow * safeYield;
      rawBatchEvents.push({
        offsetSeconds: event.offsetSeconds,
        time: snapLogicalTime(event.offsetSeconds, horizonSeconds),
        quantity: batchesNow,
        provenance: event.provenance,
      });
    }
  }

  return {
    arrivals: mergeArrivals(rawBatchEvents),
    netDemandUnits,
    scheduledBatches,
  };
}

function distributeLostPieces(
  lostPieces: number,
  soldOutStartMinutes: readonly number[] | undefined,
  shiftStartMinute: number,
  shiftHorizonSeconds: number,
): readonly AnalyticsArrivalEvent[] {
  const rounded = Math.max(0, Math.round(lostPieces));
  if (rounded === 0) return [];
  const starts =
    soldOutStartMinutes !== undefined && soldOutStartMinutes.length > 0
      ? soldOutStartMinutes
      : [shiftStartMinute + Math.floor(shiftHorizonSeconds / 120)];
  const perSlot = Math.floor(rounded / starts.length);
  let remainder = rounded % starts.length;
  const events: AnalyticsArrivalEvent[] = [];
  for (const minute of starts) {
    const qty = perSlot + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    if (qty <= 0) continue;
    const offsetSeconds = clamp(
      (minute - shiftStartMinute) * 60,
      0,
      Math.max(0, shiftHorizonSeconds - 1),
    );
    events.push({
      offsetSeconds,
      time: snapLogicalTime(offsetSeconds, shiftHorizonSeconds),
      quantity: qty,
      provenance: "assumed",
    });
  }
  return mergeArrivals(events);
}

/**
 * Compiles Commerce demand, optional Plan 106 uncensored lost demand, live
 * opening stock, production targets, and measured waste into a deterministic
 * analytics demand bundle ready to drive Tier-1 or Tier-2 engine runs.
 */
export function compileAnalyticsDemand(
  input: CompileAnalyticsDemandInput,
): CompiledAnalyticsDemand {
  const shiftStartMinute = Math.max(
    0,
    Math.min(1_439, Math.round(input.shiftStartMinute ?? DEFAULT_SHIFT_START_MINUTE)),
  );
  const shiftHorizonSeconds = Math.max(
    60,
    Math.round(input.shiftHorizonSeconds ?? DEFAULT_SHIFT_HORIZON_SECONDS),
  );
  const demandScalePct = clamp(input.demandScalePct ?? 100, 10, 500);
  const scaleFactor = demandScalePct / 100;
  const includeUncensoredDemand = input.includeUncensoredDemand === true;
  const seed = input.seed ?? 107;

  const bindingByVariant = new Map<string, ProductWorkflowBindingInput>();
  const bindingByInventoryItem = new Map<string, ProductWorkflowBindingInput>();
  for (const binding of input.productWorkflows) {
    bindingByInventoryItem.set(binding.inventoryItemId, binding);
    for (const variantId of binding.variantIds) {
      bindingByVariant.set(variantId, binding);
    }
  }

  const catalogByVariant = new Map<string, VariantCatalogEntryInput>();
  for (const entry of input.variantCatalog ?? []) {
    catalogByVariant.set(entry.variantId, entry);
  }

  const openingByItem = new Map<string, number>();
  const openingStockLots: OpeningStockSnapshotLot[] = [];
  for (const stock of input.openingStock ?? []) {
    const available = Math.max(0, Math.floor(stock.availablePieces));
    openingByItem.set(
      stock.inventoryItemId,
      (openingByItem.get(stock.inventoryItemId) ?? 0) + available,
    );
    if (available > 0) {
      openingStockLots.push({
        inventoryItemId: stock.inventoryItemId,
        availablePieces: available,
        provenance: "measured",
      });
    }
  }

  const waste = input.measuredWaste ?? null;
  const sampleDays = waste?.sampleDays ?? 0;
  const orderCount = waste?.orderCount ?? 0;
  const hasMeasuredHistory = sampleDays >= MIN_MEASURED_DAYS && orderCount > 0;
  const demandProvenance: Provenance =
    input.mode === "production_plan"
      ? "assumed"
      : hasMeasuredHistory
        ? "measured"
        : "assumed";

  const calibration: AnalyticsWasteCalibration = {
    rejectRatePct: clamp(waste?.measuredBatchRejectPct ?? 0, 0, 100),
    shelfWastePct: clamp(waste?.measuredShelfWastePct ?? 0, 0, 100),
    sampleDays,
    orderCount,
    provenance: hasMeasuredHistory ? "measured" : "assumed",
    deterministicRejectSchedule: buildRejectSchedule(
      waste?.measuredBatchRejectPct ?? 0,
      seed,
    ),
  };

  // Accumulate observed piece events per linked inventoryItemId and unmodelled variantId.
  const linkedPieceEvents = new Map<string, AnalyticsArrivalEvent[]>();
  const linkedObservedUnits = new Map<string, number>();
  const linkedUncensoredUnits = new Map<string, number>();
  const unmodelledByVariant = new Map<
    string,
    { observedUnits: number; uncensoredAddedUnits: number }
  >();

  function addPieceEvent(
    variantId: string,
    offsetSeconds: number,
    units: number,
    provenance: Provenance,
    isUncensored: boolean,
  ): void {
    if (units <= 0) return;
    const binding = bindingByVariant.get(variantId);
    if (binding === undefined) {
      const prior = unmodelledByVariant.get(variantId) ?? {
        observedUnits: 0,
        uncensoredAddedUnits: 0,
      };
      if (isUncensored) prior.uncensoredAddedUnits += units;
      else prior.observedUnits += units;
      unmodelledByVariant.set(variantId, prior);
      return;
    }
    const clampedOffset = clamp(
      Math.round(offsetSeconds),
      0,
      Math.max(0, shiftHorizonSeconds - 1),
    );
    const list = linkedPieceEvents.get(binding.inventoryItemId) ?? [];
    list.push({
      offsetSeconds: clampedOffset,
      time: snapLogicalTime(clampedOffset, shiftHorizonSeconds),
      quantity: units,
      provenance,
    });
    linkedPieceEvents.set(binding.inventoryItemId, list);
    if (isUncensored) {
      linkedUncensoredUnits.set(
        binding.inventoryItemId,
        (linkedUncensoredUnits.get(binding.inventoryItemId) ?? 0) + units,
      );
    } else {
      linkedObservedUnits.set(
        binding.inventoryItemId,
        (linkedObservedUnits.get(binding.inventoryItemId) ?? 0) + units,
      );
    }
  }

  const timeline = input.skuDemandTimeline;
  if (input.mode === "historical_day" && timeline !== null) {
    if (timeline.mode === "exact") {
      for (const arrival of timeline.arrivals) {
        const scaled = Math.max(1, Math.round(arrival.units * scaleFactor));
        const offsetFromShift = arrival.offsetSeconds - shiftStartMinute * 60;
        addPieceEvent(
          arrival.variantId,
          offsetFromShift,
          scaled,
          "measured",
          false,
        );
      }
    } else {
      for (const bucket of timeline.buckets) {
        const scaled = Math.round(bucket.units * scaleFactor);
        const offsetFromShift = (bucket.bucketStartMinute - shiftStartMinute) * 60;
        addPieceEvent(
          bucket.variantId,
          offsetFromShift,
          scaled,
          "measured",
          false,
        );
      }
    }
  } else if (
    input.mode === "weekday_curve" &&
    timeline !== null &&
    timeline.mode === "buckets"
  ) {
    const matchingBuckets =
      input.targetWeekday === undefined
        ? timeline.buckets
        : timeline.buckets.filter((b) => b.weekday === input.targetWeekday);
    const distinctDates = new Set(matchingBuckets.map((b) => b.localDate));
    const dayDivisor = Math.max(1, distinctDates.size);
    const aggregated = new Map<string, { variantId: string; minute: number; units: number }>();
    for (const bucket of matchingBuckets) {
      const key = `${bucket.variantId}:${bucket.bucketStartMinute}`;
      const entry = aggregated.get(key) ?? {
        variantId: bucket.variantId,
        minute: bucket.bucketStartMinute,
        units: 0,
      };
      entry.units += bucket.units;
      aggregated.set(key, entry);
    }
    for (const entry of aggregated.values()) {
      const averaged = Math.round((entry.units / dayDivisor) * scaleFactor);
      if (averaged <= 0) continue;
      const offsetFromShift = (entry.minute - shiftStartMinute) * 60;
      addPieceEvent(
        entry.variantId,
        offsetFromShift,
        averaged,
        hasMeasuredHistory ? "measured" : "assumed",
        false,
      );
    }
  } else if (input.mode === "production_plan") {
    for (const target of input.productionTargets ?? []) {
      const scaled = Math.max(0, Math.round(target.targetPieces * scaleFactor));
      if (scaled <= 0) continue;
      const binding = bindingByInventoryItem.get(target.inventoryItemId);
      if (binding === undefined) {
        const key = `inventory:${target.inventoryItemId}`;
        const prior = unmodelledByVariant.get(key) ?? {
          observedUnits: 0,
          uncensoredAddedUnits: 0,
        };
        prior.observedUnits += scaled;
        unmodelledByVariant.set(key, prior);
        catalogByVariant.set(key, {
          variantId: key,
          inventoryItemId: target.inventoryItemId,
          title: target.productName,
        });
        continue;
      }
      const list = linkedPieceEvents.get(binding.inventoryItemId) ?? [];
      list.push({
        offsetSeconds: 0,
        time: ZERO_TIME,
        quantity: scaled,
        provenance: "assumed",
      });
      linkedPieceEvents.set(binding.inventoryItemId, list);
      linkedObservedUnits.set(
        binding.inventoryItemId,
        (linkedObservedUnits.get(binding.inventoryItemId) ?? 0) + scaled,
      );
    }
  }

  // Plan 106 opt-in uncensored demand (D3): always labelled "assumed".
  if (includeUncensoredDemand && input.sellOutLostDemand !== undefined) {
    for (const lost of input.sellOutLostDemand) {
      const scaledLost = Math.round(lost.lostPieces * scaleFactor);
      if (scaledLost <= 0) continue;
      const distributed = distributeLostPieces(
        scaledLost,
        lost.soldOutStartMinutes,
        shiftStartMinute,
        shiftHorizonSeconds,
      );
      for (const ev of distributed) {
        addPieceEvent(
          lost.variantId,
          ev.offsetSeconds,
          ev.quantity,
          "assumed",
          true,
        );
      }
    }
  }

  const linkedProducts: LinkedProductDemand[] = [];
  for (const binding of input.productWorkflows) {
    const pieceEvents = mergeArrivals(
      linkedPieceEvents.get(binding.inventoryItemId) ?? [],
    );
    const observedUnits = linkedObservedUnits.get(binding.inventoryItemId) ?? 0;
    const uncensoredAddedUnits =
      linkedUncensoredUnits.get(binding.inventoryItemId) ?? 0;
    const openingStockPieces = openingByItem.get(binding.inventoryItemId) ?? 0;
    const batched = batchEventsFromPieceEvents(
      pieceEvents,
      openingStockPieces,
      binding.batchYieldPieces,
      shiftHorizonSeconds,
    );
    linkedProducts.push({
      inventoryItemId: binding.inventoryItemId,
      productName: binding.productName,
      workflowId: binding.workflowId,
      outputDestinationId: binding.outputDestinationId,
      batchYieldPieces: Math.max(1, Math.round(binding.batchYieldPieces)),
      observedUnits,
      uncensoredAddedUnits,
      openingStockPieces,
      netDemandUnits: batched.netDemandUnits,
      scheduledBatches: batched.scheduledBatches,
      arrivals: batched.arrivals,
    });
  }

  const unmodelledSkus: UnmodelledSkuDemand[] = [...unmodelledByVariant.entries()]
    .map(([variantId, counts]) => {
      const meta = catalogByVariant.get(variantId);
      return {
        variantId,
        inventoryItemId: meta?.inventoryItemId ?? null,
        title: meta?.title ?? variantId,
        observedUnits: counts.observedUnits,
        uncensoredAddedUnits: counts.uncensoredAddedUnits,
      };
    })
    .sort((a, b) => {
      const totalDiff =
        b.observedUnits +
        b.uncensoredAddedUnits -
        (a.observedUnits + a.uncensoredAddedUnits);
      return totalDiff !== 0 ? totalDiff : a.variantId.localeCompare(b.variantId);
    });

  const hasUncensoredAdded =
    linkedProducts.some((p) => p.uncensoredAddedUnits > 0) ||
    unmodelledSkus.some((s) => s.uncensoredAddedUnits > 0);
  const finalDemandProvenance: Provenance = hasUncensoredAdded
    ? "assumed"
    : demandProvenance;

  return {
    mode: input.mode,
    locationId: input.locationId,
    timeZone: input.timeZone,
    shiftStartMinute,
    shiftHorizonSeconds,
    demandScalePct,
    includeUncensoredDemand,
    provenance: finalDemandProvenance,
    linkedProducts,
    unmodelledSkus,
    openingStockLots,
    calibration,
  };
}

function scaleQuantity(
  qty: MaterialQuantity,
  factor: number,
): MaterialQuantity {
  if (factor <= 1) return qty;
  let total = qty;
  for (let i = 1; i < factor; i += 1) {
    const added = addQuantity(total, qty);
    if (!added.ok) return total;
    total = added.value;
  }
  return total;
}

/**
 * Applies compiled analytics arrivals for a linked product onto a lowered
 * workflow scenario, returning a new CompiledScenario ready for `admitScenario`
 * and `runRecordedSchedule`. Keeps the base scenario untouched.
 */
export function applyAnalyticsDemandToScenario(
  baseScenario: CompiledScenario,
  demand: CompiledAnalyticsDemand,
  linked: LinkedProductDemand,
): CompiledScenario {
  const targetWorkflow = baseScenario.workflows[0];
  if (targetWorkflow === undefined) return baseScenario;

  // Collapse arrivals with the same timestamp into a single explicit arrival.
  const byTime = new Map<LogicalTime, number>();
  for (const ev of linked.arrivals) {
    byTime.set(ev.time, (byTime.get(ev.time) ?? 0) + ev.quantity);
  }
  const explicitArrivals = [...byTime.entries()]
    .sort(([a], [b]) => a - b)
    .map(([time, quantity]) => ({ time, quantity }));

  // Preserve base scenario structure; replace arrival sources when analytics
  // produced at least one batch arrival. For coupled multi-workflow scenarios
  // (those with cross-workflow dependencies, e.g. prep + bake loads), scale
  // every coupled arrival source and replicate intra-wave dependencies across
  // each requested wave so downstream consumers match upstream prep batches.
  const isCoupledWaveScenario =
    baseScenario.arrivals.length > 1 && baseScenario.dependencies.length > 0;
  const arrivalSources: ArrivalSource[] =
    explicitArrivals.length === 0
      ? [...baseScenario.arrivals]
      : baseScenario.arrivals.length > 0
        ? baseScenario.arrivals.map((source, index) =>
            index === 0 || isCoupledWaveScenario
              ? {
                  id: source.id,
                  workflow: source.workflow,
                  kind: "explicit" as const,
                  arrivals: explicitArrivals,
                }
              : source,
          )
        : [
            {
              id: authoredId("arrival-source", "analytics-demand"),
              workflow: targetWorkflow.id,
              kind: "explicit" as const,
              arrivals: explicitArrivals,
            },
          ];

  // Compute how many primary workflow runs analytics requested relative to the
  // base scenario so finite demo ingredient lots and intermediate storages
  // scale instead of artificially stalling higher-demand what-if replays.
  const basePrimaryCount =
    baseScenario.arrivals[0]?.kind === "explicit"
      ? Math.max(
          1,
          baseScenario.arrivals[0].arrivals.reduce(
            (sum, entry) => sum + entry.quantity,
            0,
          ),
        )
      : 1;
  const requestedPrimaryCount = explicitArrivals.reduce(
    (sum, entry) => sum + entry.quantity,
    0,
  );
  const stockScaleFactor =
    requestedPrimaryCount > basePrimaryCount
      ? Math.ceil(requestedPrimaryCount / basePrimaryCount)
      : 1;

  // Replicate intra-wave dependencies for additional waves in coupled scenarios.
  const dependencies = [...baseScenario.dependencies];
  if (isCoupledWaveScenario && requestedPrimaryCount > basePrimaryCount) {
    const existingKeys = new Set(
      dependencies.map(
        (dep) =>
          `${dep.task.source}#${dep.task.sequence}/${dep.task.key}<-${dep.prerequisite.source}#${dep.prerequisite.sequence}/${dep.prerequisite.key}`,
      ),
    );
    const waveZeroDeps = baseScenario.dependencies.filter(
      (dep) => dep.task.sequence === 0 && dep.prerequisite.sequence === 0,
    );
    for (let seq = basePrimaryCount; seq < requestedPrimaryCount; seq += 1) {
      for (const dep of waveZeroDeps) {
        const key = `${dep.task.source}#${seq}/${dep.task.key}<-${dep.prerequisite.source}#${seq}/${dep.prerequisite.key}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        dependencies.push({
          task: { ...dep.task, sequence: seq },
          prerequisite: { ...dep.prerequisite, sequence: seq },
        });
      }
    }
  }

  // Scale base ingredient lots and material storages proportionally when
  // analytics requests more batches than the base scenario provisioned.
  const openingLots: InitialLot[] = baseScenario.stock.map((lot) =>
    stockScaleFactor <= 1
      ? lot
      : { ...lot, quantity: scaleQuantity(lot.quantity, stockScaleFactor) },
  );

  const storages =
    stockScaleFactor <= 1
      ? baseScenario.storages
      : baseScenario.storages.map((storage) => {
          if (storage.capacity.kind !== "material") return storage;
          return {
            ...storage,
            capacity: {
              ...storage.capacity,
              quantity: scaleQuantity(
                storage.capacity.quantity,
                stockScaleFactor,
              ),
            },
          };
        });

  // Snapshot live opening stock into an optional read-only lot when the base
  // scenario already defines matching storage/product capacity.
  if (linked.openingStockPieces > 0) {
    const pieceQty = normalizeQuantity({
      amount: linked.openingStockPieces,
      scale: 0,
      unit: "each",
    });
    if (pieceQty.ok) {
      const matchingStorage = storages.find(
        (s) =>
          s.capacity.kind === "material" &&
          s.capacity.quantity.unit === "each",
      );
      if (
        matchingStorage !== undefined &&
        matchingStorage.capacity.kind === "material"
      ) {
        const cap = matchingStorage.capacity.quantity.amount;
        const clamped = Math.min(cap, linked.openingStockPieces);
        const clampedQty = normalizeQuantity({
          amount: clamped,
          scale: 0,
          unit: "each",
        });
        const existingLot = openingLots.some(
          (lot) => lot.storage === matchingStorage.id,
        );
        if (clampedQty.ok && clamped > 0 && !existingLot) {
          openingLots.push({
            id: authoredId("lot", "analytics-opening-stock"),
            product: matchingStorage.capacity.product,
            quantity: clampedQty.value,
            storage: matchingStorage.id,
          });
        }
      }
    }
  }

  const horizonUs = Math.min(
    MAX_LOGICAL_MICROSECONDS,
    Math.floor((demand.shiftHorizonSeconds * 1_000_000) / TICK_MICROSECONDS) *
      TICK_MICROSECONDS,
  );
  const horizon = logicalTime(horizonUs);

  return {
    ...baseScenario,
    limits: {
      ...baseScenario.limits,
      horizon: horizon.ok ? horizon.value : baseScenario.limits.horizon,
    },
    storages,
    stock: openingLots,
    arrivals: arrivalSources,
    dependencies,
  };
}
