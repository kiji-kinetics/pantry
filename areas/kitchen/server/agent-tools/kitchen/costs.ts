import { textLimit } from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import {
  MARKET_INDICATOR_CATEGORIES,
  type CostUnit,
  type MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { MarketIndicatorsSearchRequest } from "@kiji-kinetics/area-kitchen-contract/server/costs-tools";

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
