// The rule table of the year end and the tax returns (Plan 113, design
// section 2): each rate, limit and date that a check or a return reads is a
// row with its source, not a branch in the code. A change of the law is a
// new row with a start date. This file is the shape of a table and the one
// way to read it; the rows of a country and a tax year are data files beside
// it (`tax-rules-jp-2026.ts`).
import { Type, type Static } from "typebox";

import { StrictObject } from "@kiji-kinetics/contract-schema";
import {
  ledgerBooksFormSchema,
  ledgerDateSchema,
} from "@kiji-kinetics/ledger-contracts";

/**
 * Where a row comes from: the law article or the page of the tax office, its
 * address, and the day that it was read there. A secondary page is no
 * source.
 */
const taxRuleSourceSchema = StrictObject({
  cite: Type.String({ minLength: 1 }),
  url: Type.String({ pattern: "^https://" }),
  readOn: ledgerDateSchema,
});

/**
 * The date that the validity of a row compares with. The law states it in a
 * different way for each rule:
 *
 * - `business_year_start`: the first day of the business year (開始事業年度);
 * - `business_year_end`: the last day of the business year (終了事業年度);
 * - `tax_period_start`: the first day of the consumption tax period;
 * - `calendar_year`: a day of the calendar year of an income tax return (年分);
 * - `event`: the day of the sale, the purchase, the first use of an asset,
 *   the payment or the due date that the row names.
 */
const taxRuleDateOfSchema = Type.Union([
  Type.Literal("business_year_start"),
  Type.Literal("business_year_end"),
  Type.Literal("tax_period_start"),
  Type.Literal("calendar_year"),
  Type.Literal("event"),
]);

/**
 * The unit of a value. `month_day` is a fixed day of the year as month × 100
 * + day (315 is 15 March). `number` is a plain number, such as a part of a
 * fraction.
 */
const taxRuleUnitSchema = Type.Union([
  Type.Literal("percent"),
  Type.Literal("yen"),
  Type.Literal("months"),
  Type.Literal("years"),
  Type.Literal("days"),
  Type.Literal("people"),
  Type.Literal("month_day"),
  Type.Literal("number"),
]);

/**
 * `law`: the row is the law in force, read at its source. `announced`: the
 * government decided it and the tax office published it, but the law was not
 * passed on the day of the read; no return uses the row before a person
 * reads the law again.
 */
const taxRuleStatusSchema = Type.Union([
  Type.Literal("law"),
  Type.Literal("announced"),
]);

export const taxRuleSchema = StrictObject({
  /** `<tax>.<rule>.<part>`, stable: a check and a return name a row by it. */
  key: Type.String({ pattern: "^[a-z0-9_]+(\\.[a-z0-9_]+)+$" }),
  nameEn: Type.String({ minLength: 1 }),
  /** The term of the law, as the form and the tax office print it. */
  nameJa: Type.String({ minLength: 1 }),
  value: Type.Number(),
  unit: taxRuleUnitSchema,
  /** The forms of books that the row is for. */
  forms: Type.Array(ledgerBooksFormSchema, { minItems: 1 }),
  dateOf: taxRuleDateOfSchema,
  /** The first and the last day that the row is valid for, both inclusive. */
  validFrom: ledgerDateSchema,
  validUntil: ledgerDateSchema,
  status: taxRuleStatusSchema,
  /** The condition of the row in one or two sentences, or "". */
  note: Type.String(),
  sources: Type.Array(taxRuleSourceSchema, { minItems: 1 }),
});
export type TaxRule = Static<typeof taxRuleSchema>;

/**
 * A choice that the law gives. The options are in the order of the lowest
 * tax in the usual case of a small shop; the page calculates the yen effect
 * of each one from the shop's own books and can show a different order
 * (Plan 113, "The lowest lawful tax first").
 */
export const taxChoiceSchema = StrictObject({
  key: Type.String({ pattern: "^[a-z0-9_]+(\\.[a-z0-9_]+)+$" }),
  nameEn: Type.String({ minLength: 1 }),
  nameJa: Type.String({ minLength: 1 }),
  forms: Type.Array(ledgerBooksFormSchema, { minItems: 1 }),
  options: Type.Array(
    StrictObject({
      code: Type.String({ pattern: "^[a-z0-9_]+$" }),
      nameEn: Type.String({ minLength: 1 }),
      nameJa: Type.String({ minLength: 1 }),
      /** The condition and the effect of the option. */
      note: Type.String(),
      /** The keys of the rows that the option reads. */
      ruleKeys: Type.Array(Type.String()),
    }),
    { minItems: 2 },
  ),
  /** The date or the act that fixes the choice, or "" when it is free. */
  fixedBy: Type.String(),
  sources: Type.Array(taxRuleSourceSchema, { minItems: 1 }),
});
export type TaxChoice = Static<typeof taxChoiceSchema>;

/** The end of time of a row that the law gives no end. */
export const TAX_RULE_NO_END = "9999-12-31";

/**
 * The row of a key that is valid on a date, or undefined. The caller gives
 * the date that the row's `dateOf` names. Two rows of one key never share a
 * day (`areas/books/scripts/check-tax-rules.mjs`).
 */
export function taxRuleOn(
  rules: readonly TaxRule[],
  key: string,
  date: string,
): TaxRule | undefined {
  return rules.find(
    (rule) =>
      rule.key === key && rule.validFrom <= date && date <= rule.validUntil,
  );
}
