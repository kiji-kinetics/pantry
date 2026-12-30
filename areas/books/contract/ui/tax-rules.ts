import { Type, type Static } from "typebox";

import { StrictObject } from "@kiji-kinetics/contract-schema";
import {
  ledgerBooksFormSchema,
  ledgerDateSchema,
} from "@kiji-kinetics/ledger-contracts";

const taxRuleSourceSchema = StrictObject({
  cite: Type.String({ minLength: 1 }),
  url: Type.String({ pattern: "^https://" }),
  readOn: ledgerDateSchema,
});

const taxRuleDateOfSchema = Type.Union([
  Type.Literal("business_year_start"),
  Type.Literal("business_year_end"),
  Type.Literal("tax_period_start"),
  Type.Literal("calendar_year"),
  Type.Literal("event"),
]);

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

const taxRuleStatusSchema = Type.Union([
  Type.Literal("law"),
  Type.Literal("announced"),
]);

export const taxRuleSchema = StrictObject({
  key: Type.String({ pattern: "^[a-z0-9_]+(\\.[a-z0-9_]+)+$" }),
  nameEn: Type.String({ minLength: 1 }),
  nameJa: Type.String({ minLength: 1 }),
  value: Type.Number(),
  unit: taxRuleUnitSchema,
  forms: Type.Array(ledgerBooksFormSchema, { minItems: 1 }),
  dateOf: taxRuleDateOfSchema,
  validFrom: ledgerDateSchema,
  validUntil: ledgerDateSchema,
  status: taxRuleStatusSchema,
  note: Type.String(),
  sources: Type.Array(taxRuleSourceSchema, { minItems: 1 }),
});
export type TaxRule = Static<typeof taxRuleSchema>;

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
      note: Type.String(),
      ruleKeys: Type.Array(Type.String()),
    }),
    { minItems: 2 },
  ),
  fixedBy: Type.String(),
  sources: Type.Array(taxRuleSourceSchema, { minItems: 1 }),
});
export type TaxChoice = Static<typeof taxChoiceSchema>;

export const TAX_RULE_NO_END = "9999-12-31";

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
