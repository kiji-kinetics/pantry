import type { CommerceResourcesV1 } from "@kiji-kinetics/commerce-client";
import type {
  CheckoutQuoteSnapshot,
  CheckoutStoredValueTender,
} from "@kiji-kinetics/commerce-contracts";
import { storefrontPercentageTax } from "@kiji-kinetics/commerce-contracts/percentage-tax";

import type { CommerceDatabase } from "../database.ts";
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

type StageResult<T> =
  | Readonly<{ kind: "applied"; value: T }>
  | Readonly<{ kind: "rejected"; field: string }>;

type DiscountStage = Readonly<{
  lines: readonly QuoteLine[];
  discountTotal: number;
  holds: readonly DiscountHold[];
  freeShippingId: string | null;
  customerId: string | null;
}>;

export function discountStage(
  database: CommerceDatabase,
  merchantId: string,
  input: Readonly<{
    checkoutId: string;
    request: CheckoutDiscountRequest | undefined;
    at: string;
    currency: string;
    destinationCountry?: string;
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
        freeShippingId: null,
        customerId: request.customerId,
      },
    };
  const evaluation = evaluateCheckoutDiscounts(database, merchantId, {
    checkoutId: input.checkoutId,
    request,
    at: input.at,
    currency: input.currency,
    destinationCountry: input.destinationCountry ?? null,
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
      freeShippingId: evaluation.freeShippingId,
      customerId: request.customerId,
    },
  };
}

type DiscountAndTaxStage = DiscountStage &
  Readonly<{
    subtotal: number;
    tax: number;
    total: number;
  }>;

export function discountAndTaxStage(
  database: CommerceDatabase,
  merchantId: string,
  input: Parameters<typeof discountStage>[2] &
    Readonly<{
      subtotal: number;
      tax: Parameters<typeof storefrontPercentageTax>[1];
    }>,
): StageResult<DiscountAndTaxStage> {
  const discounted = discountStage(database, merchantId, input);
  if (discounted.kind === "rejected") return discounted;
  const subtotal = input.subtotal - discounted.value.discountTotal;
  const taxed = storefrontPercentageTax(subtotal, input.tax);
  if (taxed === undefined) return { kind: "rejected", field: "checkout.tax" };
  return {
    kind: "applied",
    value: {
      ...discounted.value,
      subtotal,
      tax: taxed.tax,
      total: taxed.total,
    },
  };
}

type StoredValueStage = Readonly<{
  tenders: readonly CheckoutStoredValueTender[];
  quote: CheckoutQuoteSnapshot["storedValue"];
}>;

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
