import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  META_SAVED_AT_CELL_KEY,
  isCostsSheetCellEntry,
  isCostsSheetCellKey,
  type CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import {
  COST_SCENARIO_LIMITS,
  MARKET_INDICATOR_CATEGORIES,
  type CostUnit,
  type MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { STORED_ACCESS_ENDED_NOTE } from "@kiji-kinetics/agent-tools/tool-effect";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type {
  CostsSheetEditRequest,
  MarketIndicatorsSearchRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/costs-tools";

const COST_UNITS: ReadonlySet<string> = new Set([
  "each",
  "gram",
  "kilogram",
  "milliliter",
  "liter",
]);

const MARKET_INDICATOR_CATEGORY_SET: ReadonlySet<string> = new Set(
  MARKET_INDICATOR_CATEGORIES,
);

function parseMarketIndicatorsSearchArgs(
  input: unknown,
): MarketIndicatorsSearchRequest {
  if (!isRecord(input)) {
    throw new TypeError("market_indicators_search arguments are invalid");
  }
  const allowed = new Set(["query", "category", "unit"]);
  if (!Object.keys(input).every((key) => allowed.has(key))) {
    throw new TypeError("market_indicators_search arguments are invalid");
  }
  const rawQuery = input.query;
  if (
    rawQuery !== undefined &&
    rawQuery !== null &&
    (typeof rawQuery !== "string" || rawQuery.length > 120)
  ) {
    throw new TypeError("market_indicators_search query is invalid");
  }
  const rawCategory = input.category;
  if (
    rawCategory !== undefined &&
    rawCategory !== null &&
    (typeof rawCategory !== "string" ||
      !MARKET_INDICATOR_CATEGORY_SET.has(rawCategory))
  ) {
    throw new TypeError("market_indicators_search category is invalid");
  }
  const rawUnit = input.unit;
  if (
    rawUnit !== undefined &&
    rawUnit !== null &&
    (typeof rawUnit !== "string" || !COST_UNITS.has(rawUnit))
  ) {
    throw new TypeError("market_indicators_search unit is invalid");
  }
  return {
    query:
      typeof rawQuery === "string" && rawQuery.trim().length > 0
        ? rawQuery.trim()
        : null,
    category:
      typeof rawCategory === "string"
        ? (rawCategory as MarketIndicatorCategory)
        : null,
    unit: typeof rawUnit === "string" ? (rawUnit as CostUnit) : null,
  };
}

export const marketIndicatorsSearch = defineKitchenTool({
  name: "market_indicators_search",
  description:
    "Search Kiji Pantry's curated Japan indicator ingredient price catalogue (tax-excluded JPY median and P25-P75 band per kg, L, or each) for ballpark recipe costing and market benchmarks. " +
    "Always state clearly when a recipe or supply cost relies on a market indicator estimate rather than an invoiced lot or saved supplier pack price.",
  input: jsonSchema({
    type: "object",
    properties: {
      query: textLimit({
        type: ["string", "null"],
        maxLength: 120,
      }),
      category: {
        type: ["string", "null"],
        enum: [...MARKET_INDICATOR_CATEGORIES, null],
      },
      unit: {
        type: ["string", "null"],
        enum: ["each", "gram", "kilogram", "milliliter", "liter", null],
      },
    },
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseMarketIndicatorsSearchArgs,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "market indicators search is unavailable",
  handler: ({ searchMarketIndicators }) =>
    searchMarketIndicators === undefined
      ? undefined
      : (request) => searchMarketIndicators(request),
});

export const costsSheetEdit = defineKitchenTool({
  name: "costs_sheet_edit",
  description:
    "Edit cells in the Organisation's shared multiplayer Costs & margins workbook draft so open Portal tabs see the changes and your cursor immediately before anyone clicks Save changes. " +
    "Pass changes as [{ cellKey, value }], where value is a string or null to clear the draft override back to the saved baseline. " +
    `Valid cellKey values: 'overhead:dailyLabor' (minor integer), 'overhead:dailyRent' (minor integer), 'scenario:bakeShelfWastePct' (0-${COST_SCENARIO_LIMITS.bakeShelfWastePct}), 'scenario:prepRejectPct' (0-${COST_SCENARIO_LIMITS.prepRejectPct}), 'scenario:channelFeeBps' (0-${COST_SCENARIO_LIMITS.channelFeeBps}), 'scenario:includedTaxBps' (0-${COST_SCENARIO_LIMITS.includedTaxBps}), 'scenario:applyBulkTiers' ('true'|'false'), ` +
    "'product:<productId>:daily' (0-100000), 'product:<productId>:day:<0..6>' (Mon=0..Sun=6), 'product:<productId>:spoil' ('default' or 0-9500 bps), 'product:<productId>:price' (minor integer), " +
    "'product:<productId>:sensitivity' (how much sales fall when the price rises, for the price test: 'little'|'normal'|'a_lot', or 'default' for the saved level), " +
    "'product:<productId>:cogs' ('default' or minor integer override), 'product:<productId>:waste' ('default' or minor integer override), 'product:<productId>:fx:<units|spoil|price|cogs|waste|unitNet|margin|netDay>' ('default' or '=...' formula), " +
    "'forecast:<opening_cash|demand_curve|supplier_terms|extra_shift_pct|extra_shift_minor|capex_minor>', 'forecast:week_idx:<0..11>' (10-500%), or " +
    "'supply:<inventoryItemId>:<packQuantity|packUnit|packPriceMajor|bulkMin7dQuantity|bulkPackQuantity|bulkPackPriceMajor>', or " +
    "'recipe:<recipeId>:input:<inventoryItemId>' (the quantity of one recipe line in one batch, a decimal above 0 in the unit of that line; the Recipes stage lists each cell). " +
    "This edits the shared working draft only; live Offer prices, saved plans and recipes change only when staff click Save changes or when you call costs_plan_save / supply_cost_save / recipe_save." +
    STORED_ACCESS_ENDED_NOTE,
  input: jsonSchema({
    type: "object",
    properties: {
      changes: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: {
          type: "object",
          properties: {
            cellKey: textLimit({
              type: "string",
              minLength: 1,
              maxLength: 220,
            }),
            value: textLimit({
              type: ["string", "null"],
              maxLength: 160,
            }),
          },
          required: ["cellKey", "value"],
          additionalProperties: false,
        },
      },
    },
    required: ["changes"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseCostsSheetEditArgs,
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSupplyCostSave,
  },
  unavailable: "costs sheet edit is unavailable",
  prepare: ({ editCostsSheet }) =>
    editCostsSheet === undefined
      ? undefined
      : (request, call) =>
          editCostsSheet(request, call.operationId, call.execution),
});

const NO_ARGUMENTS = jsonSchema({
  type: "object",
  properties: {},
  required: [],
  additionalProperties: false,
});

export const costsGoogleSheetPush = defineKitchenTool({
  name: "costs_google_sheet_push",
  description:
    "Push the saved Costs & margins model (assumptions, menu, weekly units, supplies, BOM and the 12-week forecast, with live formulas) to the Google Sheet that a person linked on the Costs & margins page, as the Push to Sheet button does. " +
    "It sends only saved values, not the draft: save first with costs_plan_save or supply_cost_save if the person wants their changes in the Sheet. " +
    "Only a person creates, links or unlinks the Sheet, on the page. If no Sheet is linked or Google Drive is not connected, tell the person.",
  input: NO_ARGUMENTS,
  decode: () => null,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The receipt answers a repeat, and a second push writes the same saved model again.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSupplyCostSave,
  },
  unavailable: "costs Google Sheet push is unavailable",
  prepare: ({ pushCostsGoogleSheet }) =>
    pushCostsGoogleSheet === undefined
      ? undefined
      : (_request, call) => pushCostsGoogleSheet(call.operationId),
});

export const costsGoogleSheetPull = defineKitchenTool({
  name: "costs_google_sheet_pull",
  description:
    "Pull the cells that people edited in the linked Google Sheet into the shared Costs & margins draft, as the Pull to draft button does. " +
    "Only numbers, units, curve and terms names that are valid draft cells come in; Pantry skips every other value. " +
    "It changes the draft only: call costs_read to see the pulled draftCells, and tell the person to check them and click Save changes. " +
    "If no Sheet is linked or Google Drive is not connected, tell the person." +
    STORED_ACCESS_ENDED_NOTE,
  input: NO_ARGUMENTS,
  decode: () => null,
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSupplyCostSave,
  },
  unavailable: "costs Google Sheet pull is unavailable",
  prepare: ({ pullCostsGoogleSheet }) =>
    pullCostsGoogleSheet === undefined
      ? undefined
      : (_request, call) =>
          pullCostsGoogleSheet(call.operationId, call.execution),
});

function parseCostsSheetEditArgs(input: unknown): CostsSheetEditRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["changes"]) ||
    !Array.isArray(input.changes) ||
    input.changes.length === 0 ||
    input.changes.length > 100
  ) {
    throw new TypeError("costs_sheet_edit arguments are invalid");
  }
  const changes: CostsSheetCellChange[] = input.changes.map((raw: unknown) => {
    if (
      !isRecord(raw) ||
      !hasExactKeys(raw, ["cellKey", "value"]) ||
      typeof raw.cellKey !== "string"
    ) {
      throw new TypeError("costs_sheet_edit change entry is invalid");
    }
    const cellKey = raw.cellKey.trim();
    if (cellKey === META_SAVED_AT_CELL_KEY || !isCostsSheetCellKey(cellKey)) {
      throw new TypeError(`costs_sheet_edit cellKey is invalid: ${cellKey}`);
    }
    if (raw.value === null) {
      return { cellKey, value: null };
    }
    if (typeof raw.value !== "string") {
      throw new TypeError(`costs_sheet_edit value for ${cellKey} is invalid`);
    }
    const trimmed = raw.value.trim();
    if (!isCostsSheetCellEntry(cellKey, trimmed)) {
      throw new TypeError(
        `costs_sheet_edit value '${trimmed}' is invalid for ${cellKey}`,
      );
    }
    return { cellKey, value: trimmed };
  });
  return { changes };
}
