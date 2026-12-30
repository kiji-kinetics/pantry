import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  isMarketIndicatorUnitCompatible,
  toMarketIndicatorQuote,
  type CostUnit,
  type MarketIndicatorCategory,
  type MarketIndicatorDisplayUnit,
  type MarketIndicatorItem,
  type MarketIndicatorQuote,
  type MarketPriceBatchInput,
} from "@kiji-kinetics/kitchen-control-api";
import { sha256Hex } from "@kiji-kinetics/std";
import { ensureJapanMarketIndicatorsSeeded } from "./japan-seed-basket";

export type MarketIndicatorStoreEnv = Pick<Env, "DB" | "POLICY_KV">;

const KV_CACHE_KEY = "market-indicators:jp:v1";
const KV_CACHE_TTL_SECONDS = 3_600;
const DAY_MS = 86_400_000;
const LIVE_WINDOW_MS = 30 * DAY_MS;
const STALE_AFTER_MS = 45 * DAY_MS;
const ROLLING_MEDIAN_WINDOW_MS = 90 * DAY_MS;
const RETENTION_WINDOW_MS = 180 * DAY_MS;
const MAX_OBSERVATION_AGE_MS = 7 * DAY_MS;
const MAX_OBSERVATION_FUTURE_MS = 24 * 3_600_000;
const OUTLIER_LOW_RATIO = 0.4;
const OUTLIER_HIGH_RATIO = 2.0;
const OUTLIER_MIN_PRIOR_SAMPLES = 3;

type IndicatorRow = Readonly<{
  indicator_id: string;
  market: string;
  currency: string;
  category: string;
  name_ja: string;
  name_en: string;
  aliases_json: string;
  grade_note_ja: string;
  grade_note_en: string;
  display_unit: string;
  tax_rate_bps: number;
  typical_pack_quantity: number;
  typical_pack_unit: string;
  median_jpy_per_display_unit: number | null;
  p25_jpy_per_display_unit: number | null;
  p75_jpy_per_display_unit: number | null;
  sample_count: number;
  source_count: number;
  change_30d_bps: number | null;
  as_of_at: number | null;
  stale: number;
}>;

type LinkRow = Readonly<{
  inventory_item_id: string;
  indicator_id: string;
}>;

type ObservationSummaryRow = Readonly<{
  source_key: string;
  external_sku: string;
  jpy_per_display_unit: number;
  observed_at: number;
}>;

export type MarketPriceBatchIngestResult = Readonly<{
  batchId: string;
  acceptedCount: number;
  quarantinedCount: number;
  rejectedCount: number;
  updatedIndicatorIds: readonly string[];
  rejectedReasons: readonly Readonly<{
    index: number;
    indicatorId: string;
    reason: string;
  }>[];
}>;

export type MarketIndicatorLinkError =
  | Readonly<{ code: "market_indicator_not_found"; detail: string }>
  | Readonly<{ code: "market_indicator_unit_mismatch"; detail: string }>;

function parseAliases(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function rowToItem(row: IndicatorRow, nowMs: number): MarketIndicatorItem {
  const asOfAt = row.as_of_at === null ? null : Number(row.as_of_at);
  const stale =
    row.stale === 1 ||
    (asOfAt !== null && nowMs - asOfAt > STALE_AFTER_MS);
  return {
    indicatorId: row.indicator_id,
    market: "JP",
    currency: "JPY",
    category: row.category as MarketIndicatorCategory,
    nameJa: row.name_ja,
    nameEn: row.name_en,
    aliases: parseAliases(row.aliases_json),
    gradeNoteJa: row.grade_note_ja,
    gradeNoteEn: row.grade_note_en,
    displayUnit: row.display_unit as MarketIndicatorDisplayUnit,
    taxRateBps: row.tax_rate_bps === 1000 ? 1000 : 800,
    typicalPackQuantity: Number(row.typical_pack_quantity),
    typicalPackUnit: row.typical_pack_unit as CostUnit,
    medianJpyPerDisplayUnit:
      row.median_jpy_per_display_unit === null
        ? null
        : Number(row.median_jpy_per_display_unit),
    p25JpyPerDisplayUnit:
      row.p25_jpy_per_display_unit === null
        ? null
        : Number(row.p25_jpy_per_display_unit),
    p75JpyPerDisplayUnit:
      row.p75_jpy_per_display_unit === null
        ? null
        : Number(row.p75_jpy_per_display_unit),
    sampleCount: Number(row.sample_count),
    sourceCount: Number(row.source_count),
    change30dBps:
      row.change_30d_bps === null ? null : Number(row.change_30d_bps),
    asOfAt,
    stale,
  };
}

async function loadCatalogueFromGlobalDb(
  globalDatabase: GlobalDatabase,
  nowMs: number,
): Promise<readonly MarketIndicatorItem[]> {
  await ensureJapanMarketIndicatorsSeeded(globalDatabase, nowMs);
  const rows = await globalDatabase
    .prepare(
      `SELECT indicator_id, market, currency, category,
              name_ja, name_en, aliases_json,
              grade_note_ja, grade_note_en,
              display_unit, tax_rate_bps,
              typical_pack_quantity, typical_pack_unit,
              median_jpy_per_display_unit, p25_jpy_per_display_unit,
              p75_jpy_per_display_unit, sample_count, source_count,
              change_30d_bps, as_of_at, stale
         FROM market_indicator_item
        WHERE active = 1
        ORDER BY category ASC, indicator_id ASC`,
    )
    .all<IndicatorRow>();
  return (rows.results ?? []).map((row) => rowToItem(row, nowMs));
}

async function writeCatalogueCache(
  kv: KVNamespace,
  items: readonly MarketIndicatorItem[],
): Promise<void> {
  await kv.put(KV_CACHE_KEY, JSON.stringify(items), {
    expirationTtl: KV_CACHE_TTL_SECONDS,
  });
}

/**
 * Reads the shared Japan indicator catalogue, preferring `POLICY_KV` and
 * falling back to Global D1 (`DB`) on a cache miss.
 */
export async function readJapanMarketIndicators(
  env: MarketIndicatorStoreEnv,
  nowMs: number,
): Promise<readonly MarketIndicatorItem[]> {
  try {
    const cached = await env.POLICY_KV.get(KV_CACHE_KEY);
    if (cached !== null) {
      const parsed: unknown = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return (parsed as MarketIndicatorItem[]).map((item) => ({
          ...item,
          stale:
            item.stale ||
            (item.asOfAt !== null && nowMs - item.asOfAt > STALE_AFTER_MS),
        }));
      }
    }
  } catch {
    // Fall through to Global D1 if KV cache is malformed or unavailable.
  }
  const items = await loadCatalogueFromGlobalDb(env.DB, nowMs);
  await writeCatalogueCache(env.POLICY_KV, items);
  return items;
}

function packQuantityInDisplayUnit(
  packQuantity: number,
  packUnit: CostUnit,
  displayUnit: MarketIndicatorDisplayUnit,
): number | null {
  if (!isMarketIndicatorUnitCompatible(displayUnit, packUnit)) return null;
  if (displayUnit === "kilogram") {
    return packUnit === "gram" ? packQuantity / 1000 : packQuantity;
  }
  if (displayUnit === "liter") {
    return packUnit === "milliliter" ? packQuantity / 1000 : packQuantity;
  }
  return packQuantity;
}

function percentileSorted(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const idx = (sorted.length - 1) * p;
  const low = Math.floor(idx);
  const high = Math.ceil(idx);
  if (low === high) return Math.round(sorted[low]!);
  const frac = idx - low;
  return Math.round(sorted[low]! + (sorted[high]! - sorted[low]!) * frac);
}

function weekStartIso(ms: number): string {
  const date = new Date(ms);
  const day = date.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + diffToMonday,
    ),
  );
  return monday.toISOString().slice(0, 10);
}

async function stableObservationId(
  batchId: string,
  indicatorId: string,
  sourceKey: string,
  externalSku: string,
): Promise<string> {
  const hex = await sha256Hex(
    `${batchId}|${indicatorId}|${sourceKey}|${externalSku}`,
  );
  return `mobs_${hex.slice(0, 32)}`;
}

/**
 * Ingests a scraper batch of typed numeric price observations, strips tax,
 * quarantines outliers against the 90-day rolling median, updates Global D1
 * rollups and history, and refreshes the `POLICY_KV` snapshot.
 */
export async function ingestMarketPriceBatch(
  env: MarketIndicatorStoreEnv,
  batch: MarketPriceBatchInput,
  nowMs: number,
): Promise<MarketPriceBatchIngestResult> {
  await ensureJapanMarketIndicatorsSeeded(env.DB, nowMs);
  const catalogue = await loadCatalogueFromGlobalDb(env.DB, nowMs);
  const itemById = new Map(
    catalogue.map((item) => [item.indicatorId, item] as const),
  );

  // Preload 90-day rolling medians for referenced indicators.
  const referencedIds = [
    ...new Set(batch.observations.map((obs) => obs.indicatorId)),
  ].filter((id) => itemById.has(id));
  const rollingMedianByIndicator = new Map<
    string,
    Readonly<{ median: number; count: number }>
  >();

  const rollingCutoff = nowMs - ROLLING_MEDIAN_WINDOW_MS;
  for (const indicatorId of referencedIds) {
    const prior = await env.DB.prepare(
      `SELECT jpy_per_display_unit
         FROM market_indicator_observation
        WHERE indicator_id = ?1
          AND quarantined = 0
          AND in_stock = 1
          AND observed_at >= ?2
        ORDER BY jpy_per_display_unit ASC`,
    )
      .bind(indicatorId, rollingCutoff)
      .all<{ jpy_per_display_unit: number }>();
    const values = (prior.results ?? []).map((r) =>
      Number(r.jpy_per_display_unit),
    );
    if (values.length > 0) {
      rollingMedianByIndicator.set(indicatorId, {
        median: percentileSorted(values, 0.5),
        count: values.length,
      });
    }
  }

  let acceptedCount = 0;
  let quarantinedCount = 0;
  const rejectedReasons: {
    index: number;
    indicatorId: string;
    reason: string;
  }[] = [];
  const touchedIndicatorIds = new Set<string>();
  const insertStatements: D1PreparedStatement[] = [];

  for (let index = 0; index < batch.observations.length; index += 1) {
    const obs = batch.observations[index]!;
    const item = itemById.get(obs.indicatorId);
    if (item === undefined) {
      rejectedReasons.push({
        index,
        indicatorId: obs.indicatorId,
        reason: "unknown_indicator_id",
      });
      continue;
    }
    const observedMs = Date.parse(obs.observedAt);
    if (
      !Number.isFinite(observedMs) ||
      observedMs < nowMs - MAX_OBSERVATION_AGE_MS ||
      observedMs > nowMs + MAX_OBSERVATION_FUTURE_MS
    ) {
      rejectedReasons.push({
        index,
        indicatorId: obs.indicatorId,
        reason: "observed_at_out_of_range",
      });
      continue;
    }
    const displayQty = packQuantityInDisplayUnit(
      obs.packQuantity,
      obs.packUnit,
      item.displayUnit,
    );
    if (displayQty === null || displayQty <= 0) {
      rejectedReasons.push({
        index,
        indicatorId: obs.indicatorId,
        reason: "incompatible_pack_unit",
      });
      continue;
    }

    const priceExTax = obs.taxIncluded
      ? Math.max(
          1,
          Math.round((obs.priceJpy * 10_000) / (10_000 + item.taxRateBps)),
        )
      : obs.priceJpy;
    const normalized = Math.max(1, Math.round(priceExTax / displayQty));

    const rolling = rollingMedianByIndicator.get(item.indicatorId);
    let quarantined = 0;
    if (
      rolling !== undefined &&
      rolling.count >= OUTLIER_MIN_PRIOR_SAMPLES &&
      (normalized < rolling.median * OUTLIER_LOW_RATIO ||
        normalized > rolling.median * OUTLIER_HIGH_RATIO)
    ) {
      quarantined = 1;
      quarantinedCount += 1;
    } else {
      acceptedCount += 1;
    }

    const observationId = await stableObservationId(
      batch.batchId,
      item.indicatorId,
      obs.sourceKey,
      obs.externalSku,
    );
    insertStatements.push(
      env.DB.prepare(
        `INSERT OR REPLACE INTO market_indicator_observation (
           observation_id, indicator_id, source_key, external_sku,
           pack_quantity, pack_unit, price_jpy_ex_tax, jpy_per_display_unit,
           in_stock, quarantined, observed_at, batch_id
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
      ).bind(
        observationId,
        item.indicatorId,
        obs.sourceKey,
        obs.externalSku,
        obs.packQuantity,
        obs.packUnit,
        priceExTax,
        normalized,
        obs.inStock ? 1 : 0,
        quarantined,
        observedMs,
        batch.batchId,
      ),
    );
    touchedIndicatorIds.add(item.indicatorId);
  }

  if (insertStatements.length > 0) {
    await env.DB.batch(insertStatements);
  }

  // Recompute live rollups & weekly history for each touched indicator.
  const liveCutoff = nowMs - LIVE_WINDOW_MS;
  const retentionCutoff = nowMs - RETENTION_WINDOW_MS;
  const currentWeek = weekStartIso(nowMs);
  const prior30dMin = weekStartIso(nowMs - 42 * DAY_MS);
  const prior30dMax = weekStartIso(nowMs - 21 * DAY_MS);
  const updatedIndicatorIds: string[] = [];

  for (const indicatorId of touchedIndicatorIds) {
    const rows = await env.DB.prepare(
      `SELECT source_key, external_sku, jpy_per_display_unit, observed_at
         FROM market_indicator_observation
        WHERE indicator_id = ?1
          AND quarantined = 0
          AND in_stock = 1
          AND observed_at >= ?2
        ORDER BY observed_at DESC`,
    )
      .bind(indicatorId, liveCutoff)
      .all<ObservationSummaryRow>();

    // Deduplicate to the latest observation per (source_key, external_sku).
    const latestBySku = new Map<string, ObservationSummaryRow>();
    for (const row of rows.results ?? []) {
      const key = `${row.source_key}::${row.external_sku}`;
      if (!latestBySku.has(key)) latestBySku.set(key, row);
    }

    const deduped = [...latestBySku.values()];
    if (deduped.length === 0) continue;

    const prices = deduped
      .map((r) => Number(r.jpy_per_display_unit))
      .sort((a, b) => a - b);
    const median = percentileSorted(prices, 0.5);
    const p25 = percentileSorted(prices, 0.25);
    const p75 = percentileSorted(prices, 0.75);
    const sampleCount = deduped.length;
    const sourceCount = new Set(deduped.map((r) => r.source_key)).size;
    const asOfAt = Math.max(...deduped.map((r) => Number(r.observed_at)));

    const priorHistory = await env.DB.prepare(
      `SELECT median_jpy_per_display_unit
         FROM market_indicator_history
        WHERE indicator_id = ?1
          AND week_start BETWEEN ?2 AND ?3
        ORDER BY week_start DESC
        LIMIT 1`,
    )
      .bind(indicatorId, prior30dMin, prior30dMax)
      .first<{ median_jpy_per_display_unit: number }>();

    const change30dBps =
      priorHistory !== null && Number(priorHistory.median_jpy_per_display_unit) > 0
        ? Math.round(
            ((median - Number(priorHistory.median_jpy_per_display_unit)) /
              Number(priorHistory.median_jpy_per_display_unit)) *
              10_000,
          )
        : null;

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE market_indicator_item
            SET median_jpy_per_display_unit = ?1,
                p25_jpy_per_display_unit = ?2,
                p75_jpy_per_display_unit = ?3,
                sample_count = ?4,
                source_count = ?5,
                change_30d_bps = ?6,
                as_of_at = ?7,
                stale = 0,
                updated_at = ?8
          WHERE indicator_id = ?9`,
      ).bind(
        median,
        p25,
        p75,
        sampleCount,
        sourceCount,
        change30dBps,
        asOfAt,
        nowMs,
        indicatorId,
      ),
      env.DB.prepare(
        `INSERT OR REPLACE INTO market_indicator_history (
           indicator_id, week_start,
           median_jpy_per_display_unit, p25_jpy_per_display_unit,
           p75_jpy_per_display_unit, sample_count
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      ).bind(indicatorId, currentWeek, median, p25, p75, sampleCount),
      env.DB.prepare(
        `DELETE FROM market_indicator_observation
          WHERE indicator_id = ?1 AND observed_at < ?2`,
      ).bind(indicatorId, retentionCutoff),
    ]);
    updatedIndicatorIds.push(indicatorId);
  }

  if (updatedIndicatorIds.length > 0) {
    const refreshed = await loadCatalogueFromGlobalDb(env.DB, nowMs);
    await writeCatalogueCache(env.POLICY_KV, refreshed);
  }

  return {
    batchId: batch.batchId,
    acceptedCount,
    quarantinedCount,
    rejectedCount: rejectedReasons.length,
    updatedIndicatorIds,
    rejectedReasons,
  };
}

async function readOrganisationMarketIndicatorLinks(
  db: OrganisationDatabase,
  organisationId: string,
): Promise<ReadonlyMap<string, string>> {
  const rows = await db
    .prepare(
      `SELECT inventory_item_id, indicator_id
         FROM bakery_item_market_indicator
        WHERE organisation_id = ?1`,
    )
    .bind(organisationId)
    .all<LinkRow>();
  const map = new Map<string, string>();
  for (const row of rows.results ?? []) {
    map.set(String(row.inventory_item_id), String(row.indicator_id));
  }
  return map;
}

/**
 * Resolves the linked Japan market indicator quotes for one Organisation.
 * When an Organisation has zero links, skips Global D1 / KV completely.
 */
export async function resolveOrganisationMarketIndicatorQuotes(
  env: MarketIndicatorStoreEnv,
  db: OrganisationDatabase,
  organisationId: string,
  nowMs: number,
): Promise<Readonly<Record<string, MarketIndicatorQuote>>> {
  const links = await readOrganisationMarketIndicatorLinks(db, organisationId);
  if (links.size === 0) return {};
  const catalogue = await readJapanMarketIndicators(env, nowMs);
  const byId = new Map(
    catalogue.map((item) => [item.indicatorId, item] as const),
  );
  const quotes: Record<string, MarketIndicatorQuote> = {};
  for (const [inventoryItemId, indicatorId] of links) {
    const item = byId.get(indicatorId);
    if (item !== undefined) {
      quotes[inventoryItemId] = toMarketIndicatorQuote(item);
    }
  }
  return quotes;
}

export async function saveOrganisationMarketIndicatorLink(
  env: MarketIndicatorStoreEnv,
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: string;
    inventoryItemId: string;
    itemBaseUnit: CostUnit;
    indicatorId: string;
    userId: string;
    nowMs: number;
  }>,
): Promise<Result<MarketIndicatorQuote, MarketIndicatorLinkError>> {
  const catalogue = await readJapanMarketIndicators(env, input.nowMs);
  const indicator = catalogue.find(
    (entry) => entry.indicatorId === input.indicatorId,
  );
  if (indicator === undefined) {
    return {
      ok: false,
      error: {
        code: "market_indicator_not_found",
        detail: `No Japan market indicator exists for '${input.indicatorId}'.`,
      },
    };
  }
  if (
    !isMarketIndicatorUnitCompatible(indicator.displayUnit, input.itemBaseUnit)
  ) {
    return {
      ok: false,
      error: {
        code: "market_indicator_unit_mismatch",
        detail: `Indicator '${indicator.indicatorId}' (${indicator.displayUnit}) is incompatible with stock base unit '${input.itemBaseUnit}'.`,
      },
    };
  }
  await db
    .prepare(
      `INSERT INTO bakery_item_market_indicator (
         organisation_id, inventory_item_id, indicator_id,
         linked_by_user_id, linked_at, updated_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
       ON CONFLICT (organisation_id, inventory_item_id)
       DO UPDATE SET
         indicator_id = excluded.indicator_id,
         linked_by_user_id = excluded.linked_by_user_id,
         updated_at = excluded.updated_at`,
    )
    .bind(
      input.organisationId,
      input.inventoryItemId,
      indicator.indicatorId,
      input.userId,
      input.nowMs,
    )
    .run();

  return { ok: true, value: toMarketIndicatorQuote(indicator) };
}

/** The indicator of one stock item, or null when the item has none. */
export async function readOrganisationMarketIndicatorLink(
  db: OrganisationDatabase,
  organisationId: string,
  inventoryItemId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT indicator_id FROM bakery_item_market_indicator
        WHERE organisation_id = ?1 AND inventory_item_id = ?2`,
    )
    .bind(organisationId, inventoryItemId)
    .first<{ indicator_id: string }>();
  return row?.indicator_id ?? null;
}

export async function deleteOrganisationMarketIndicatorLink(
  db: OrganisationDatabase,
  organisationId: string,
  inventoryItemId: string,
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM bakery_item_market_indicator
        WHERE organisation_id = ?1 AND inventory_item_id = ?2`,
    )
    .bind(organisationId, inventoryItemId)
    .run();
}
