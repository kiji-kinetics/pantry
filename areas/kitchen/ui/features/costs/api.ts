import {
  parseKitchenScenarioListResponse,
  parseMarketIndicatorCatalogResponse,
  type CostUnit,
  type CostsSheetSaved,
  type KitchenScenarioListResponse,
  type MarketIndicatorCatalogResponse,
  type SimulationCostProjection,
} from "@kiji-kinetics/kitchen-control-api";
import {
  controlRead,
  type ControlMutationIntent,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import {
  operationRefusalWords,
  requestOperation,
} from "@kiji-kinetics/control/portal/operation-client";
import { isRecord } from "@kiji-kinetics/std";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { COSTS_MESSAGES, type CostsText } from "./costs-messages";

/*
 * The calls and the notices of Costs & margins. A notice is in the Portal's
 * language when the person acts.
 */
function text(): CostsText {
  return COSTS_MESSAGES[portalLanguage()];
}

export type CostsMutation = (
  path: string,
  body: unknown,
  intent: ControlMutationIntent,
) => Promise<unknown>;

export function costsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/costs`;
}

export function costsError(error: unknown): string {
  return error instanceof Error ? error.message : text().saved.unavailable;
}

/** The notice of a sheet save that saved some records before a refusal. */
export function partlySavedNotice(
  saved: CostsSheetSaved,
  reason: string,
): string {
  const words = text().saved;
  const parts: string[] = [];
  const prices = saved.offerIds.length;
  const packs = saved.inventoryItemIds.length;
  const recipes = saved.recipeIds?.length ?? 0;
  if (prices > 0) parts.push(words.prices(prices));
  if (packs > 0) parts.push(words.packs(packs));
  if (recipes > 0) parts.push(words.recipes(recipes));
  return words.partly(parts, reason);
}

/** A product type as a name: "baked_goods" reads "Baked goods". */
export function sectionName(section: string, words: CostsText): string {
  if (section.length === 0) return words.general;
  const spaced = section.replace(/_/gu, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** A number with the short name of its unit: "1,850 g". */
function quantityWithUnit(amount: number, unit: CostUnit): string {
  const number = amount.toLocaleString(portalLocale(), {
    maximumFractionDigits: 4,
  });
  return `${number} ${text().unitShort[unit]}`;
}

export function formatCostQuantity(amount: number, unit: CostUnit): string {
  return quantityWithUnit(
    Math.abs(amount) >= 100
      ? Math.round(amount * 10) / 10
      : Math.round(amount * 100) / 100,
    unit,
  );
}

/**
 * A quantity as a baker measures it at the bench, for the recipe card only:
 * a cost, a sheet and a saved record keep the exact number.
 *
 * A weight or a volume reads as a kitchen scale shows it: whole grams or
 * millilitres from 10 up, and one decimal below 10. So 308.333 g is "308 g",
 * 76.667 g is "77 g" and 2.5 g stays "2.5 g". A quantity in kg or L rounds in
 * the same way, as grams or millilitres: 1.8499 kg is "1.85 kg". An amount
 * too small for a scale keeps its number. A count rounds up to whole pieces
 * and has no unit: a part of a box is one box.
 */
export function formatScaleQuantity(amount: number, unit: CostUnit): string {
  if (unit === "each")
    // The engine keeps three decimals: 1.002 pieces is one piece.
    return Math.ceil(Math.round(amount * 100) / 100).toLocaleString(
      portalLocale(),
    );
  const small = unit === "gram" || unit === "milliliter" ? 1 : 1_000;
  const read = amount * small;
  const shown =
    Math.abs(read) >= 9.95 ? Math.round(read) : Math.round(read * 10) / 10;
  return quantityWithUnit(shown === 0 ? amount : shown / small, unit);
}

/** The cost of one base unit as a price per kg, per L or each: "¥800 / kg". */
export function formatCostRate(
  rate: number,
  baseUnit: CostUnit,
  currency: string,
): string {
  const [scale, unit]: [number, CostUnit] =
    baseUnit === "gram"
      ? [1000, "kilogram"]
      : baseUnit === "milliliter"
        ? [1000, "liter"]
        : [1, baseUnit];
  return `${formatMoneyMinor(Math.round(rate * scale), currency)} / ${text().unitShort[unit]}`;
}

export function compatibleUnitsForBase(baseUnit: CostUnit): readonly CostUnit[] {
  switch (baseUnit) {
    case "gram":
    case "kilogram":
      return ["gram", "kilogram"];
    case "milliliter":
    case "liter":
      return ["milliliter", "liter"];
    case "each":
      return ["each"];
  }
}

/** A Google Sheets action of the Costs page. Each one is an operation (FND-12). */
export type CostsGoogleSheetsRequest =
  | Readonly<{ kind: "google_sheets_create" }>
  | Readonly<{
      kind: "google_sheets_link";
      spreadsheetIdOrUrl: string;
      pushNow: boolean;
      autoPushOnSave: boolean;
    }>
  | Readonly<{ kind: "google_sheets_push" }>
  | Readonly<{ kind: "google_sheets_pull" }>
  | Readonly<{ kind: "google_sheets_settings"; autoPushOnSave: boolean }>
  | Readonly<{ kind: "google_sheets_settings"; unlink: true }>;

/** The operation of a Google Sheets action, with its input. */
function sheetsOperation(
  request: CostsGoogleSheetsRequest,
): readonly [operation: string, input: unknown] {
  switch (request.kind) {
    case "google_sheets_create":
      return [
        "costs_google_sheet.link",
        { spreadsheet: null, pushNow: true, autoPushOnSave: true },
      ];
    case "google_sheets_link":
      return [
        "costs_google_sheet.link",
        {
          spreadsheet: request.spreadsheetIdOrUrl,
          pushNow: request.pushNow,
          autoPushOnSave: request.autoPushOnSave,
        },
      ];
    case "google_sheets_push":
      return ["costs_google_sheet.push", {}];
    case "google_sheets_pull":
      return ["costs_google_sheet.pull", {}];
    case "google_sheets_settings":
      return "unlink" in request
        ? ["costs_google_sheet.unlink", {}]
        : [
            "costs_google_sheet.auto_push_set",
            { autoPushOnSave: request.autoPushOnSave },
          ];
  }
}

/** Runs one Google Sheets action and gives the notice that the page shows. */
export async function runCostsGoogleSheetsAction(
  organisationId: string,
  request: CostsGoogleSheetsRequest,
): Promise<string> {
  const [operation, input] = sheetsOperation(request);
  let result: Readonly<Record<string, unknown>>;
  try {
    result = await requestOperation(
      organisationId,
      operation,
      input,
      crypto.randomUUID(),
    );
  } catch (error) {
    // The words of a refusal say what the person does next.
    const words = operationRefusalWords(error);
    throw words === null ? error : new Error(words[portalLanguage()]);
  }
  const notice = text().sheets.notice;
  switch (request.kind) {
    case "google_sheets_create":
      return notice.created;
    case "google_sheets_link":
      return request.pushNow ? notice.linkedPushed : notice.linked;
    case "google_sheets_push":
      return notice.pushed;
    case "google_sheets_pull": {
      const count =
        typeof result.changedCount === "number" ? result.changedCount : 0;
      return count > 0 ? notice.pulled(count) : notice.matches;
    }
    case "google_sheets_settings":
      return "unlink" in request
        ? notice.unlinked
        : request.autoPushOnSave
          ? notice.autoOn
          : notice.autoOff;
  }
}

/** The notice of Save changes, with the result of its Google Sheet push. */
export function savedNotice(savedSummary: string, result: unknown): {
  notice: string;
  isError: boolean;
} {
  const words = text().saved;
  if (isRecord(result) && result.googleSheetPushed === true) {
    return { notice: words.pushed(savedSummary), isError: false };
  }
  if (
    isRecord(result) &&
    typeof result.googleSheetSyncError === "string" &&
    result.googleSheetSyncError.length > 0
  ) {
    return {
      notice: words.pushFailed(savedSummary, result.googleSheetSyncError),
      isError: true,
    };
  }
  return { notice: savedSummary, isError: false };
}

/** Plan 107 Phase 2: list saved Kitchen scenarios for the Simulated Costs overlay. */
export async function readSimulatedScenarios(
  organisationId: string,
  signal?: AbortSignal,
): Promise<KitchenScenarioListResponse | null> {
  const raw = await controlRead(
    controlPath(organisationId, "kitchen/scenarios"),
    signal,
  );
  return parseKitchenScenarioListResponse(raw);
}

/** Plan 107 Phase 2: fetch the Simulated Costs & margins projection of one scenario. */
export async function readScenarioCostsProjection(
  organisationId: string,
  scenarioId: string,
  signal?: AbortSignal,
): Promise<SimulationCostProjection | null> {
  const raw = await controlRead(
    controlPath(
      organisationId,
      `kitchen/scenarios/${encodeURIComponent(scenarioId)}/costs-projection`,
    ),
    signal,
  );
  if (isRecord(raw) && raw.ok === true && isRecord(raw.projection)) {
    return raw.projection as SimulationCostProjection;
  }
  return null;
}

/** Plan 140: read compatible Japan market indicator entries for an item unit. */
export async function readJapanMarketIndicatorsCatalog(
  organisationId: string,
  unit: CostUnit,
  signal?: AbortSignal,
): Promise<MarketIndicatorCatalogResponse | null> {
  const path = `${costsPath(organisationId)}/market-indicators?unit=${encodeURIComponent(unit)}`;
  const raw = await controlRead(path, signal);
  if (!isRecord(raw) || raw.ok !== true) return null;
  return parseMarketIndicatorCatalogResponse({
    market: raw.market,
    currency: raw.currency,
    items: raw.items,
  });
}

/**
 * Plan 140: links a stock item to one entry of the price catalogue, or
 * removes its link with null (`market_indicator.link`).
 */
export async function setSupplyMarketIndicator(
  organisationId: string,
  inventoryItemId: string,
  indicatorId: string | null,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "market_indicator.link",
    { inventoryItemId, indicatorId },
    idempotencyKey,
  );
}
