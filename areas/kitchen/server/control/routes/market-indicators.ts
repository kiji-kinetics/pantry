import {
  MARKET_INDICATOR_CATEGORIES,
  parseMarketIndicatorLinkWrite,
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
import {
  linkOrganisationMarketIndicator,
  queryJapanMarketIndicators,
  unlinkOrganisationMarketIndicator,
  type LinkMarketIndicatorDomainError,
} from "../../market-indicators/domain";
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

/**
 * Links (`PUT`) or unlinks (`DELETE`) a stock item to a Japan market indicator.
 * `PUT|DELETE /v1/control/organisations/:id/commerce/costs/market-indicators/links/:inventoryItemId`
 */
export async function handleMarketIndicatorLink(
  request: Request,
  env: Env,
  organisationId: string,
  inventoryItemIdRaw: string,
): Promise<Response> {
  if (request.method !== "PUT" && request.method !== "DELETE") {
    return controlError("method_not_allowed", 405);
  }
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationId,
    "operator",
  );
  if (!access.ok) return access.response;

  let inventoryItemId: string;
  try {
    inventoryItemId = decodeURIComponent(inventoryItemIdRaw).trim();
  } catch {
    return controlError("market_indicator_link_invalid", 422);
  }
  if (inventoryItemId.length === 0 || inventoryItemId.length > 160) {
    return controlError("market_indicator_link_invalid", 422);
  }

  const regionalDb = access.value.authorized.executionScope.database;
  const orgId = String(access.value.authorized.organisationId);

  if (request.method === "DELETE") {
    await unlinkOrganisationMarketIndicator(regionalDb, orgId, inventoryItemId);
    return controlJson({ ok: true, inventoryItemId, indicator: null });
  }

  const body = await readJsonRecord(request);
  if (!body.ok) {
    return controlError("market_indicator_link_invalid", 422);
  }
  let write;
  try {
    write = parseMarketIndicatorLinkWrite(body.value);
  } catch (error) {
    return controlJson(
      {
        ok: false,
        error: "market_indicator_link_invalid",
        detail:
          error instanceof Error
            ? error.message
            : "The market indicator link payload is invalid.",
      },
      422,
    );
  }

  const saved = await linkOrganisationMarketIndicator(env, regionalDb, {
    adminClient: access.value.client,
    organisationId: orgId,
    merchantId: access.value.binding.merchantId,
    inventoryItemId,
    indicatorId: write.indicatorId,
    userId: String(access.value.authorized.authenticated.session.userId),
    nowMs: Date.now(),
  });
  if (!saved.ok) {
    return linkErrorResponse(saved.error);
  }
  return controlJson({
    ok: true,
    inventoryItemId,
    indicator: saved.value,
  });
}

function linkErrorResponse(error: LinkMarketIndicatorDomainError): Response {
  const status =
    error.code === "commerce_unavailable"
      ? 503
      : error.code === "supply_item_not_found" ||
          error.code === "market_indicator_not_found"
        ? 404
        : 422;
  return controlJson(
    {
      ok: false,
      error: error.code,
      detail: error.detail,
    },
    status,
  );
}
