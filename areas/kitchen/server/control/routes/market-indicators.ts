import {
  MARKET_INDICATOR_CATEGORIES,
  parseMarketPriceBatch,
  type CostUnit,
  type MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeConfiguredBearer } from "@kiji-kinetics/kernel/fault-injection-auth";
import {
  errorResponse,
  jsonResponse,
  methodNotAllowed,
} from "@kiji-kinetics/kernel/http";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { resolveInventoryAccess } from "@kiji-kinetics/area-kitchen-contract/server/inventory-control";
import { queryJapanMarketIndicators } from "../../market-indicators/domain";
import {
  ingestMarketPriceBatch,
  type MarketIndicatorStoreEnv,
} from "../../market-indicators/store";

const VALID_CATEGORIES = new Set<string>(MARKET_INDICATOR_CATEGORIES);
const VALID_UNITS = new Set<string>([
  "each",
  "gram",
  "kilogram",
  "milliliter",
  "liter",
]);

/**
 * External industrial scraper push endpoint (Plan 140):
 * `POST /v1/internal/market-indicators/observations`
 * Accepts only typed numeric price observations mapped to curated canonical IDs.
 */
export async function handleMarketIndicatorObservations(
  request: Request,
  env: MarketIndicatorStoreEnv & Pick<Env, "MARKET_SCRAPER_TOKEN">,
): Promise<Response> {
  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }
  if ((env.MARKET_SCRAPER_TOKEN?.trim() ?? "").length === 0) {
    return errorResponse(
      "market_scraper_not_configured",
      "Market indicator ingestion is not configured.",
      503,
    );
  }
  const authorized = authorizeConfiguredBearer({
    authorization: request.headers.get("authorization"),
    configuredToken: env.MARKET_SCRAPER_TOKEN,
  });
  if (!authorized) {
    return errorResponse(
      "unauthorized",
      "Invalid or missing market scraper token.",
      401,
    );
  }
  const body = await readJsonRecord(request);
  if (!body.ok) {
    return errorResponse(
      "market_price_batch_invalid",
      "Request body must be a JSON object.",
      422,
    );
  }
  let batch;
  try {
    batch = parseMarketPriceBatch(body.value);
  } catch (error) {
    return errorResponse(
      "market_price_batch_invalid",
      error instanceof Error ? error.message : "Invalid price batch payload.",
      422,
    );
  }
  const result = await ingestMarketPriceBatch(env, batch, Date.now());
  return jsonResponse({ ok: true, ...result }, 200);
}

/**
 * Lists or filters the curated Japan indicator price catalogue for a shop.
 * `GET /v1/control/organisations/:id/commerce/costs/market-indicators`
 */
export async function handleMarketIndicatorsList(
  request: Request,
  env: Env,
  organisationId: string,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationId,
    "operator",
  );
  if (!access.ok) return access.response;

  const url = new URL(request.url);
  const query = url.searchParams.get("q");
  const rawCategory = url.searchParams.get("category");
  const rawUnit = url.searchParams.get("unit");

  const category: MarketIndicatorCategory | null =
    rawCategory !== null && VALID_CATEGORIES.has(rawCategory)
      ? (rawCategory as MarketIndicatorCategory)
      : null;
  const compatibleBaseUnit: CostUnit | null =
    rawUnit !== null && VALID_UNITS.has(rawUnit)
      ? (rawUnit as CostUnit)
      : null;

  const catalog = await queryJapanMarketIndicators(env, {
    query,
    category,
    compatibleBaseUnit,
    nowMs: Date.now(),
  });
  return controlJson({ ok: true, ...catalog });
}
