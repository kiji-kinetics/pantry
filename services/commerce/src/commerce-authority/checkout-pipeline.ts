// The checkout pipeline's shared stages (Plan 77 step 2). Pickup and
// shipping checkouts price their lines in their own way, then run the same
// stages in the same order: discounts off the lines, tax and shipping on what
// is left, the total, and stored value against the total. Each stage returns
// its part of the quote and the holds that it takes. A stage whose plugin the
// merchant paused (step 3) takes nothing and holds nothing.
import type { CommerceResourcesV1 } from "@kiji-kinetics/commerce-client";
import type {
  CheckoutQuoteSnapshot,
  CheckoutStoredValueTender,
} from "@kiji-kinetics/commerce-contracts";

import type { CommerceDatabase } from "../database.ts";
import { activeCompanyOf } from "../plugins/companies/index.ts";
import { pluginActive } from "../plugins/plugin-state.ts";
import {
  evaluateCheckoutDiscounts,
  type CheckoutDiscountRequest,
  type DiscountHold,
} from "../plugins/discounts/index.ts";
import {
  evaluateCheckoutStoredValue,
  type CheckoutStoredValueRequest,
} from "../plugins/stored-value/index.ts";

type Money = Readonly<{ amountMinor: number; currency: string }>;
type QuoteLine = CheckoutQuoteSnapshot["lines"][number];

/**
 * B2B company prices (Plan 76 phase 8 slice 2): a signed-in member of an
 * active company pays the company's unit price of each listed catalog line,
 * when the checkout is in the company's currency. It runs on shop prices,
 * before the discounts.
 */
export function companyPriceStage(
  database: CommerceDatabase,
  merchantId: string,
  input: Readonly<{
    customerId: string | null;
    currency: string;
    lines: readonly QuoteLine[];
  }>,
): readonly QuoteLine[] {
  if (!pluginActive(database, merchantId, "companies")) return input.lines;
  const company = activeCompanyOf(database, merchantId, input.customerId);
  if (company === undefined || company.prices.currency !== input.currency)
    return input.lines;
  return input.lines.map((line) => {
    const source = line.source;
    if (source.kind !== "catalog" || line.priceOverride !== undefined)
      return line;
    const item = company.prices.items.find(
      (candidate) => candidate.variantId === source.variantId,
    );
    return item === undefined
      ? line
      : {
          ...line,
          unitPrice: {
            amountMinor: item.amountMinor,
            currency: input.currency,
          },
          lineTotal: {
            amountMinor: item.amountMinor * line.quantity.amount,
            currency: input.currency,
          },
        };
  });
}

type StageResult<T> =
  | Readonly<{ kind: "applied"; value: T }>
  | Readonly<{ kind: "rejected"; field: string }>;

type DiscountStage = Readonly<{
  /** The lines with each discount taken off its line total. */
  lines: readonly QuoteLine[];
  discountTotal: number;
  holds: readonly DiscountHold[];
  customerId: string | null;
}>;

/** Discounts come off the lines before tax, so tax is on what is paid. */
export function discountStage(
  database: CommerceDatabase,
  merchantId: string,
  input: Readonly<{
    checkoutId: string;
    request: CheckoutDiscountRequest | undefined;
    at: string;
    currency: string;
    lines: readonly QuoteLine[];
    variants: CommerceResourcesV1["variants"];
  }>,
): StageResult<DiscountStage> {
  const request = input.request ?? { codes: [], customerId: null };
  if (!pluginActive(database, merchantId, "discounts"))
    return {
      kind: "applied",
      value: {
        lines: input.lines,
        discountTotal: 0,
        holds: [],
        customerId: request.customerId,
      },
    };
  const evaluation = evaluateCheckoutDiscounts(database, merchantId, {
    checkoutId: input.checkoutId,
    request,
    at: input.at,
    currency: input.currency,
    lines: input.lines.map((line) => ({
      productId:
        line.source.kind === "order_balance"
          ? null
          : (input.variants.find(
              (variant) =>
                line.source.kind !== "order_balance" &&
                variant.id === line.source.variantId,
            )?.productId ?? null),
      amountMinor: line.lineTotal.amountMinor,
    })),
  });
  if (evaluation.kind === "rejected") return evaluation;
  let discountTotal = 0;
  const lines = input.lines.map((line, index) => {
    const discount = evaluation.lineDiscounts[index] ?? 0;
    if (discount === 0) return line;
    discountTotal += discount;
    return {
      ...line,
      lineTotal: {
        amountMinor: line.lineTotal.amountMinor - discount,
        currency: input.currency,
      },
      discount: { amountMinor: discount, currency: input.currency },
    };
  });
  return {
    kind: "applied",
    value: {
      lines,
      discountTotal,
      holds: evaluation.holds,
      customerId: request.customerId,
    },
  };
}

type StoredValueStage = Readonly<{
  tenders: readonly CheckoutStoredValueTender[];
  /** The quote's stored value part, when an account pays. */
  quote: CheckoutQuoteSnapshot["storedValue"];
}>;

/** Gift cards and store credit pay the taxed total; they are not discounts. */
export function storedValueStage(
  database: CommerceDatabase,
  merchantId: string,
  input: Readonly<{
    checkoutId: string;
    request: CheckoutStoredValueRequest | undefined;
    at: string;
    total: Money;
  }>,
): StageResult<StoredValueStage> {
  const evaluation =
    input.request === undefined ||
    !pluginActive(database, merchantId, "stored_value")
      ? { kind: "applied" as const, tenders: [] }
      : evaluateCheckoutStoredValue(database, merchantId, {
          checkoutId: input.checkoutId,
          request: input.request,
          at: input.at,
          total: input.total,
        });
  if (evaluation.kind === "rejected") return evaluation;
  const amount = evaluation.tenders.reduce(
    (sum, tender) => sum + tender.amount.amountMinor,
    0,
  );
  const { currency } = input.total;
  return {
    kind: "applied",
    value: {
      tenders: evaluation.tenders,
      quote:
        evaluation.tenders.length === 0
          ? undefined
          : {
              tenders: [...evaluation.tenders],
              amount: { amountMinor: amount, currency },
              due: { amountMinor: input.total.amountMinor - amount, currency },
            },
    },
  };
}
