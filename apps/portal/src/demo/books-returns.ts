import {
  ledgerBusinessYear,
  ledgerBusinessYears,
  type LedgerBusinessYear,
  type LedgerStatementLine,
} from "@kiji-kinetics/ledger-contracts";
import { assetReturn } from "@kiji-kinetics/area-books-contract/ui/asset-return";
import {
  COMPANY_CARRY_NONE,
  companyReturn,
  type CompanyYearInputs,
} from "@kiji-kinetics/area-books-contract/ui/company-return";
import {
  consumptionReturn,
  consumptionReturnDue,
  rulesOn,
  type ConsumptionRateTotals,
} from "@kiji-kinetics/area-books-contract/ui/consumption-tax";
import {
  BOOKS_YEAR_FACTS_DEFAULT,
  type BooksReturnView,
  type BooksYearFactsView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";

import {
  demoCompanyAssets,
  demoFixedAssets,
  demoYear,
  type DemoYearBooks,
} from "./books-year";

const FACTS = BOOKS_YEAR_FACTS_DEFAULT;

export function demoYearFacts(year: string): BooksYearFactsView {
  return { year, facts: FACTS, updatedAt: null };
}

function rateTotals(
  demo: DemoYearBooks,
  business: LedgerBusinessYear,
  ratePercent: number | undefined,
  facts: Readonly<{ badDebts: number; badDebtRecoveries: number }>,
): ConsumptionRateTotals {
  let sales = 0;
  let purchases = 0;
  for (const entry of demo.entries) {
    if (entry.period < business.firstMonth || entry.period > business.lastMonth)
      continue;
    for (const line of entry.lines) {
      const category = demo.taxCategories.find(
        (each) => each.code === line.taxCategory,
      );
      if (category === undefined || category.ratePercent !== ratePercent)
        continue;
      const credit = line.side === "credit" ? line.amount : -line.amount;
      if (category.group === "sales") sales += credit;
      if (category.group === "purchase") purchases -= credit;
    }
  }
  return {
    sales,
    salesReturns: 0,
    purchases,
    purchaseReturns: 0,
    transitional: [],
    ...facts,
  };
}

function consumptionOf(demo: DemoYearBooks, year: string): BooksReturnView {
  const { books } = demo;
  const { consumption } = FACTS;
  const business = ledgerBusinessYear(books, year);
  const [reduced, standard] = rulesOn(`${business.firstMonth}-01`)?.rates ?? [];
  const whole = (rate: typeof reduced) =>
    rate === undefined ? undefined : rate.whole / 100;
  return consumptionReturn({
    year: business.year,
    method: books.taxMethod,
    firstMonth: business.firstMonth,
    months: business.months,
    reduced: rateTotals(demo, business, whole(reduced), {
      badDebts: consumption.badDebtsReduced,
      badDebtRecoveries: consumption.badDebtRecoveriesReduced,
    }),
    standard: rateTotals(demo, business, whole(standard), {
      badDebts: consumption.badDebtsStandard,
      badDebtRecoveries: consumption.badDebtRecoveriesStandard,
    }),
    exportSales: 0,
    nonTaxableSales: 0,
    interimNational: consumption.interimNational,
    interimLocal: consumption.interimLocal,
    classes: [],
    dueDate: consumptionReturnDue(business.lastMonth),
    form: books.form,
    smallIssuer: consumption.smallIssuer,
    baseSales: consumption.baseSales,
  });
}

function lineAmount(lines: readonly LedgerStatementLine[], code: string) {
  return lines.find((each) => each.code === code)?.amount ?? 0;
}

function companyInputs(
  demo: DemoYearBooks,
  business: LedgerBusinessYear,
): CompanyYearInputs {
  const { statements } = demoYear(demo, business.year);
  const retained = statements.equity.find(
    (each) => each.accountCode === demo.books.retainedEarningsAccountCode,
  );
  const { corporate } = FACTS;
  return {
    ...business,
    capital: lineAmount(statements.balanceSheet, "capital_stock"),
    netIncome: statements.netIncome,
    retainedOpening: retained?.opening ?? 0,
    retainedClosing: retained?.closing ?? 0,
    incomeTaxesExpense: 0,
    provisionAdded: 0,
    provisionPaid: 0,
    provisionOpening: 0,
    provisionClosing: 0,
    interim: {
      corporate: corporate.interimCorporate,
      localCorporate: corporate.interimLocalCorporate,
      defence: corporate.interimDefence,
      inhabitant: corporate.interimInhabitant,
      perCapita: corporate.interimPerCapita,
      enterprise: corporate.interimEnterprise,
      specialBusiness: corporate.interimSpecialBusiness,
    },
    staff: corporate.staffCount,
    withheldIncomeTax: corporate.withheldIncomeTax,
    depreciationExcess: 0,
    directorPayExcess: 0,
    entertainment: 0,
    entertainmentDining: corporate.entertainmentDining,
    assets: demoCompanyAssets(demo, business.year),
  };
}

export function demoReturn(
  demo: DemoYearBooks,
  year: string,
  name: "consumption" | "corporate" | "local" | "assets",
): BooksReturnView {
  if (name === "consumption") return consumptionOf(demo, year);
  if (name === "assets")
    return assetReturn({
      year,
      form: demo.books.form,
      assets: demoFixedAssets(demo, year),
    });
  const { books } = demo;
  const target = ledgerBusinessYear(books, year);
  let carry = COMPANY_CARRY_NONE;
  for (const business of ledgerBusinessYears(books, target.lastMonth))
    if (business.year !== target.year)
      carry = companyReturn(companyInputs(demo, business), carry).carry;
  return companyReturn(companyInputs(demo, target), carry)[name];
}
