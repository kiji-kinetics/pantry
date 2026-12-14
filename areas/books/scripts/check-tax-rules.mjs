#!/usr/bin/env node
// Fails when the rule table of Plan 113 is not sound data
// (`pnpm lint:books-tax-rules`). The table is the one place of each rate,
// limit and date of the year end and the returns, so this check holds:
//
// - each row, choice, form, asset class and rate fits its schema;
// - each source is a page of the law (e-Gov), the National Tax Agency, the
//   Tokyo tax office or the local tax body, with the day that it was read;
// - two rows of one key share no day, the unit and the date kind of a key
//   stay the same, and a row does not end before it starts;
// - an option of a choice names rows that exist;
// - the invoice transition has a row on each day of the first tax year.
import { Value } from "typebox/value";

import {
  JP_ASSET_CLASSES,
  JP_DEPRECIATION_RATES,
  JP_USEFUL_LIFE_ORDER_URL,
  jpAssetClassSchema,
  jpDepreciationRateSchema,
} from "../contract/ui/tax-depreciation-jp.ts";
import {
  JP_COMPANY_TAX_FORMS,
  JP_SOLE_PROPRIETOR_TAX_FORMS,
  taxFormSchema,
} from "../contract/ui/tax-forms-jp.ts";
import {
  JP_TAX_CHOICES_2026,
  JP_TAX_RULES_2026,
} from "../contract/ui/tax-rules-jp-2026.ts";
import {
  TAX_RULE_NO_END,
  taxChoiceSchema,
  taxRuleOn,
  taxRuleSchema,
} from "../contract/ui/tax-rules.ts";

const SOURCE_HOSTS = [
  "laws.e-gov.go.jp",
  "www.nta.go.jp",
  "www.e-tax.nta.go.jp",
  "www.tax.metro.tokyo.lg.jp",
  "www.lta.go.jp",
];

const problems = [];

function checkEach(name, schema, values, label) {
  for (const value of values)
    if (!Value.Check(schema, value))
      problems.push(
        `${name} ${label(value)}: ${[...Value.Errors(schema, value)]
          .map((issue) => `${issue.instancePath} ${issue.message}`)
          .join("; ")}`,
      );
}

function checkSource(owner, source) {
  if (!SOURCE_HOSTS.includes(new URL(source.url).host))
    problems.push(`${owner}: ${source.url} is not a page of a source`);
}

checkEach("rule", taxRuleSchema, JP_TAX_RULES_2026, (rule) => rule.key);
checkEach("choice", taxChoiceSchema, JP_TAX_CHOICES_2026, (each) => each.key);
const forms = [...JP_COMPANY_TAX_FORMS, ...JP_SOLE_PROPRIETOR_TAX_FORMS];
checkEach("form", taxFormSchema, forms, (form) => form.code);
checkEach(
  "asset class",
  jpAssetClassSchema,
  JP_ASSET_CLASSES,
  (each) => each.code,
);
checkEach(
  "depreciation rate",
  jpDepreciationRateSchema,
  JP_DEPRECIATION_RATES,
  (rate) => rate.years,
);
checkSource("the useful lives", { url: JP_USEFUL_LIFE_ORDER_URL });

const byKey = new Map();
for (const rule of JP_TAX_RULES_2026) {
  for (const source of rule.sources) checkSource(rule.key, source);
  if (rule.validUntil < rule.validFrom)
    problems.push(`${rule.key}: the row ends before it starts`);
  const rows = byKey.get(rule.key) ?? [];
  for (const other of rows) {
    if (other.unit !== rule.unit || other.dateOf !== rule.dateOf)
      problems.push(
        `${rule.key}: two rows differ in the unit or the date kind`,
      );
    if (
      other.validFrom <= rule.validUntil &&
      rule.validFrom <= other.validUntil
    )
      problems.push(
        `${rule.key}: the rows from ${other.validFrom} and from ${rule.validFrom} share a day`,
      );
  }
  byKey.set(rule.key, [...rows, rule]);
}

for (const choice of JP_TAX_CHOICES_2026) {
  for (const source of choice.sources) checkSource(choice.key, source);
  for (const option of choice.options)
    for (const key of option.ruleKeys)
      if (!byKey.has(key))
        problems.push(
          `${choice.key}/${option.code}: no row has the key ${key}`,
        );
}

function unique(name, values) {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) problems.push(`${name} ${value} is there two times`);
    seen.add(value);
  }
}
unique(
  "the choice",
  JP_TAX_CHOICES_2026.map((choice) => choice.key),
);
unique(
  "the form",
  forms.map((form) => form.code),
);
unique(
  "the asset class",
  JP_ASSET_CLASSES.map((each) => each.code),
);
for (const form of forms) checkSource(form.code, form.source);
for (const each of JP_ASSET_CLASSES)
  if (!JP_DEPRECIATION_RATES.some((rate) => rate.years === each.years))
    problems.push(
      `the asset class ${each.code}: no rate for ${each.years} years`,
    );

// A key has no gap: from its first row to its last, each first day of a
// calendar year (the year of a sole proprietor, or a company year from
// January) finds a row. A rule that begins later has no row before its
// first day, and a rule that ended has none after its last.
for (const key of byKey.keys()) {
  const rows = JP_TAX_RULES_2026.filter((rule) => rule.key === key);
  const first = rows.reduce(
    (min, rule) => (rule.validFrom < min ? rule.validFrom : min),
    TAX_RULE_NO_END,
  );
  const last = rows.reduce(
    (max, rule) => (rule.validUntil > max ? rule.validUntil : max),
    first,
  );
  for (const day of ["2025-01-01", "2026-01-01", "2027-01-01", "2028-01-01"])
    if (
      day >= first &&
      day <= last &&
      rows.every((rule) => rule.validFrom > day || rule.validUntil < day)
    )
      problems.push(`${key}: no row on ${day}`);
}

// The steps of the invoice transition come from the ledger contract; a
// purchase of the first tax year must find one.
for (const day of ["2026-04-01", "2026-09-30", "2026-10-01", "2028-03-31"])
  if (
    taxRuleOn(
      JP_TAX_RULES_2026,
      "consumption.invoice.transition.credit_percent",
      day,
    ) === undefined
  )
    problems.push(`the invoice transition has no row on ${day}`);

if (problems.length > 0) {
  console.error("The rule table of the Books has problems:");
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(
  `books tax rules: ${JP_TAX_RULES_2026.length} rows of ${byKey.size} keys, ` +
    `${JP_TAX_CHOICES_2026.length} choices, ${forms.length} forms, ` +
    `${JP_ASSET_CLASSES.length} asset classes.`,
);
