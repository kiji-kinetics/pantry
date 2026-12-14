import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import type { CostUnit } from "./costs.ts";

export const MARKET_INDICATOR_CATEGORIES = [
  "flour_grain",
  "dairy_egg",
  "cafe_bar",
  "sugar_sweetener",
  "chocolate_cocoa",
  "nuts_fruit_spice",
  "savoury_filling",
  "packaging",
] as const;

const marketIndicatorCategorySchema = Type.Union([
  Type.Literal("flour_grain"),
  Type.Literal("dairy_egg"),
  Type.Literal("cafe_bar"),
  Type.Literal("sugar_sweetener"),
  Type.Literal("chocolate_cocoa"),
  Type.Literal("nuts_fruit_spice"),
  Type.Literal("savoury_filling"),
  Type.Literal("packaging"),
]);

export type MarketIndicatorCategory = Static<
  typeof marketIndicatorCategorySchema
>;

const marketIndicatorDisplayUnitSchema = Type.Union([
  Type.Literal("kilogram"),
  Type.Literal("liter"),
  Type.Literal("each"),
]);

export type MarketIndicatorDisplayUnit = Static<
  typeof marketIndicatorDisplayUnitSchema
>;

const costUnitSchema = Type.Union([
  Type.Literal("each"),
  Type.Literal("gram"),
  Type.Literal("kilogram"),
  Type.Literal("milliliter"),
  Type.Literal("liter"),
]);

const marketIndicatorQuoteFields = {
  indicatorId: textLimit(Type.String({ minLength: 3, maxLength: 120 })),
  nameJa: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  nameEn: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  category: marketIndicatorCategorySchema,
  displayUnit: marketIndicatorDisplayUnitSchema,
  currency: Type.Literal("JPY"),
  medianJpyPerDisplayUnit: Type.Union([PositiveInteger, Type.Null()]),
  p25JpyPerDisplayUnit: Type.Union([PositiveInteger, Type.Null()]),
  p75JpyPerDisplayUnit: Type.Union([PositiveInteger, Type.Null()]),
  sampleCount: NonNegativeInteger,
  sourceCount: NonNegativeInteger,
  change30dBps: Type.Union([Type.Integer(), Type.Null()]),
  asOfAt: Type.Union([NonNegativeInteger, Type.Null()]),
  stale: Type.Boolean(),
};

export const marketIndicatorQuoteSchema = Type.Object(
  marketIndicatorQuoteFields,
);

export type MarketIndicatorQuote = Static<typeof marketIndicatorQuoteSchema>;

const marketIndicatorItemSchema = Type.Object({
  ...marketIndicatorQuoteFields,
  market: Type.Literal("JP"),
  aliases: Type.Array(textLimit(Type.String({ minLength: 1, maxLength: 80 })), {
    maxItems: 24,
  }),
  gradeNoteJa: textLimit(Type.String({ maxLength: 160 })),
  gradeNoteEn: textLimit(Type.String({ maxLength: 160 })),
  taxRateBps: Type.Union([Type.Literal(800), Type.Literal(1000)]),
  typicalPackQuantity: Type.Number({ exclusiveMinimum: 0 }),
  typicalPackUnit: costUnitSchema,
});

export type MarketIndicatorItem = Static<typeof marketIndicatorItemSchema>;

const marketIndicatorCatalogResponseSchema = Type.Object({
  market: Type.Literal("JP"),
  currency: Type.Literal("JPY"),
  items: Type.Array(marketIndicatorItemSchema, { maxItems: 500 }),
});

export type MarketIndicatorCatalogResponse = Static<
  typeof marketIndicatorCatalogResponseSchema
>;

const decodeMarketIndicatorCatalogResponse = recordParser(
  marketIndicatorCatalogResponseSchema,
  "marketIndicatorCatalogResponse",
);

export function parseMarketIndicatorCatalogResponse(
  raw: unknown,
): MarketIndicatorCatalogResponse {
  const decoded = decodeMarketIndicatorCatalogResponse(raw);
  if (!decoded.ok) {
    throw new TypeError(decoded.error.reason);
  }
  return decoded.value;
}

const marketPriceObservationInputSchema = Type.Object({
  indicatorId: textLimit(Type.String({ minLength: 3, maxLength: 120 })),
  sourceKey: textLimit(
    Type.String({
      minLength: 2,
      maxLength: 40,
      pattern: "^[a-z0-9_\\-]+$",
    }),
  ),
  externalSku: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  packQuantity: Type.Number({ exclusiveMinimum: 0 }),
  packUnit: costUnitSchema,
  priceJpy: PositiveInteger,
  taxIncluded: Type.Boolean(),
  inStock: Type.Boolean(),
  observedAt: textLimit(Type.String({ minLength: 10, maxLength: 40 })),
});

const marketPriceBatchInputSchema = Type.Object({
  batchId: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  scrapedAt: textLimit(Type.String({ minLength: 10, maxLength: 40 })),
  observations: Type.Array(marketPriceObservationInputSchema, {
    minItems: 1,
    maxItems: 2000,
  }),
});

export type MarketPriceBatchInput = Static<typeof marketPriceBatchInputSchema>;

const decodeMarketPriceBatch = recordParser(
  marketPriceBatchInputSchema,
  "marketPriceBatch",
);

export function parseMarketPriceBatch(raw: unknown): MarketPriceBatchInput {
  const decoded = decodeMarketPriceBatch(raw);
  if (!decoded.ok) {
    throw new TypeError(decoded.error.reason);
  }
  return decoded.value;
}

const marketIndicatorLinkWriteSchema = Type.Object({
  indicatorId: textLimit(Type.String({ minLength: 3, maxLength: 120 })),
});

type MarketIndicatorLinkWrite = Static<
  typeof marketIndicatorLinkWriteSchema
>;

const decodeMarketIndicatorLinkWrite = recordParser(
  marketIndicatorLinkWriteSchema,
  "marketIndicatorLinkWrite",
);

export function parseMarketIndicatorLinkWrite(
  raw: unknown,
): MarketIndicatorLinkWrite {
  const decoded = decodeMarketIndicatorLinkWrite(raw);
  if (!decoded.ok) {
    throw new TypeError(decoded.error.reason);
  }
  return decoded.value;
}

export function isMarketIndicatorUnitCompatible(
  displayUnit: MarketIndicatorDisplayUnit,
  baseUnit: CostUnit,
): boolean {
  if (displayUnit === "kilogram") {
    return baseUnit === "gram" || baseUnit === "kilogram";
  }
  if (displayUnit === "liter") {
    return baseUnit === "milliliter" || baseUnit === "liter";
  }
  return baseUnit === "each";
}

/**
 * Converts a Japan indicator's tax-excluded JPY rate per display unit
 * (`kilogram`, `liter`, or `each`) into the stock item's base unit rate.
 */
export function indicatorRatePerBaseUnitMinor(
  indicator: Pick<
    MarketIndicatorQuote,
    "displayUnit" | "medianJpyPerDisplayUnit"
  >,
  baseUnit: CostUnit,
): number | null {
  if (
    indicator.medianJpyPerDisplayUnit === null ||
    indicator.medianJpyPerDisplayUnit <= 0
  ) {
    return null;
  }
  if (!isMarketIndicatorUnitCompatible(indicator.displayUnit, baseUnit)) {
    return null;
  }
  if (
    (indicator.displayUnit === "kilogram" && baseUnit === "gram") ||
    (indicator.displayUnit === "liter" && baseUnit === "milliliter")
  ) {
    return indicator.medianJpyPerDisplayUnit / 1000;
  }
  return indicator.medianJpyPerDisplayUnit;
}

export function toMarketIndicatorQuote(
  item: MarketIndicatorItem,
): MarketIndicatorQuote {
  return {
    indicatorId: item.indicatorId,
    nameJa: item.nameJa,
    nameEn: item.nameEn,
    category: item.category,
    displayUnit: item.displayUnit,
    currency: item.currency,
    medianJpyPerDisplayUnit: item.medianJpyPerDisplayUnit,
    p25JpyPerDisplayUnit: item.p25JpyPerDisplayUnit,
    p75JpyPerDisplayUnit: item.p75JpyPerDisplayUnit,
    sampleCount: item.sampleCount,
    sourceCount: item.sourceCount,
    change30dBps: item.change30dBps,
    asOfAt: item.asOfAt,
    stale: item.stale,
  };
}

function normalizeMatchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-_/・,、()（）]+/gu, " ")
    .trim();
}

export function filterMarketIndicators(
  catalogue: readonly MarketIndicatorItem[],
  options: Readonly<{
    query?: string | null;
    category?: MarketIndicatorCategory | null;
    compatibleBaseUnit?: CostUnit | null;
  }>,
): readonly MarketIndicatorItem[] {
  const normalizedQuery =
    options.query != null ? normalizeMatchText(options.query) : "";
  const tokens =
    normalizedQuery.length > 0 ? normalizedQuery.split(" ").filter(Boolean) : [];

  return catalogue.filter((item) => {
    if (options.category != null && item.category !== options.category) {
      return false;
    }
    if (
      options.compatibleBaseUnit != null &&
      !isMarketIndicatorUnitCompatible(
        item.displayUnit,
        options.compatibleBaseUnit,
      )
    ) {
      return false;
    }
    if (tokens.length === 0) return true;
    const haystack = normalizeMatchText(
      [
        item.indicatorId,
        item.nameJa,
        item.nameEn,
        item.gradeNoteJa,
        item.gradeNoteEn,
        ...item.aliases,
      ].join(" "),
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Deterministic top-N suggestions for linking an unpriced stock item to a
 * canonical Japan indicator entry.
 */
export function suggestMarketIndicatorsForItem(
  itemName: string,
  baseUnit: CostUnit,
  catalogue: readonly MarketIndicatorItem[],
  limit = 3,
): readonly MarketIndicatorItem[] {
  const normalizedName = normalizeMatchText(itemName);
  const nameTokens = normalizedName.split(" ").filter((t) => t.length > 0);
  const scored: { item: MarketIndicatorItem; score: number }[] = [];

  for (const item of catalogue) {
    if (!isMarketIndicatorUnitCompatible(item.displayUnit, baseUnit)) continue;
    if (item.medianJpyPerDisplayUnit === null) continue;
    const candidates = [item.nameJa, item.nameEn, ...item.aliases].map(
      normalizeMatchText,
    );
    let score = 0;
    for (const candidate of candidates) {
      if (candidate.length === 0) continue;
      if (candidate === normalizedName) {
        score = Math.max(score, 100);
      } else if (
        normalizedName.includes(candidate) ||
        candidate.includes(normalizedName)
      ) {
        score = Math.max(score, 60);
      } else if (nameTokens.length > 0) {
        let hits = 0;
        for (const token of nameTokens) {
          if (candidate.includes(token)) hits += 1;
        }
        if (hits > 0) {
          score = Math.max(score, Math.round((hits / nameTokens.length) * 45));
        }
      }
    }
    if (score > 0) scored.push({ item, score });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.item.sampleCount - a.item.sampleCount ||
      a.item.indicatorId.localeCompare(b.item.indicatorId),
  );
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.item);
}
