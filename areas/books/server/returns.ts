import {
  ledgerBusinessStart,
  ledgerBusinessYears,
  ledgerPurchaseInvoiceState,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import {
  consumptionReturn,
  consumptionReturnDue,
  defaultPurchaseUse,
  type ConsumptionClassSales,
  type ConsumptionInputs,
  type ConsumptionPurchasePart,
  type ConsumptionRateTotals,
} from "@kiji-kinetics/area-books-contract/ui/consumption-tax";
import {
  isBooksYearFactsRequest,
  mergeBooksYearFacts,
  type BooksPurchaseUse,
  type BooksPurchaseUseRow,
  type BooksReturnView,
  type BooksYearFacts,
  type BooksYearFactsView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { readYearFacts, writeYearFacts } from "./data/year-facts";
import { smallAmountOpen, transitionYearlyLimit } from "./invoice-state";
import type { BooksResult, BooksScope } from "./ledger-scope";
import type { SetUpState } from "./receipts";
import { bindBooksYear, readYearEntries } from "./year-books";

const EXPORT_SALES = "sales_export";
const NON_TAXABLE_SALES = "sales_non_taxable";
const REDUCED_RATE = 8;
const STANDARD_RATE = 10;

type SubSales = { sales: number; returns: number };
type MutablePurchases = {
  purchases: number;
  purchaseReturns: number;
  transitional: Map<number, { purchases: number; returns: number }>;
};
type MutableRate = MutablePurchases & {
  sales: number;
  salesReturns: number;
  bySubAccount: Map<string, SubSales>;
  common: MutablePurchases;
  nonTaxable: MutablePurchases;
};

function emptyPurchases(): MutablePurchases {
  return { purchases: 0, purchaseReturns: 0, transitional: new Map() };
}

function emptyRate(): MutableRate {
  return {
    sales: 0,
    salesReturns: 0,
    ...emptyPurchases(),
    bySubAccount: new Map(),
    common: emptyPurchases(),
    nonTaxable: emptyPurchases(),
  };
}

function purchaseUses(
  state: SetUpState,
  facts: BooksYearFacts,
): (accountCode: string) => BooksPurchaseUse {
  const chosen = new Map(
    facts.consumption.purchaseUseByAccount.map((each) => [
      each.accountCode,
      each.use,
    ]),
  );
  const kinds = new Map(
    state.accounts.map((account) => [account.code, account.kind]),
  );
  return (accountCode) =>
    chosen.get(accountCode) ??
    defaultPurchaseUse(accountCode, kinds.get(accountCode) ?? "expense");
}

function consumptionTotals(
  state: SetUpState,
  entries: readonly LedgerEntry[],
  rules: Readonly<{
    limit: number | null;
    smallAmountOpen: boolean;
    useOf: (accountCode: string) => BooksPurchaseUse;
  }>,
): Readonly<{
  reduced: MutableRate;
  standard: MutableRate;
  exportSales: number;
  nonTaxableSales: number;
  paidByAccount: Map<string, number>;
}> {
  const paidByAccount = new Map<string, number>();
  const reduced = emptyRate();
  const standard = emptyRate();
  let exportSales = 0;
  let nonTaxableSales = 0;
  const sellers = new Map<string, { counted: number; returned: number }>();
  const underLimit = (seller: string, amount: number, back: boolean) => {
    if (rules.limit === null || seller === "") return amount;
    const totals = sellers.get(seller) ?? { counted: 0, returned: 0 };
    sellers.set(seller, totals);
    if (back) {
      totals.returned += amount;
      return amount;
    }
    const kept =
      amount < 0
        ? -Math.min(-amount, Math.max(0, totals.counted))
        : Math.min(
            amount,
            Math.max(0, rules.limit + totals.returned - totals.counted),
          );
    totals.counted += kept;
    return kept;
  };
  for (const entry of entries)
    for (const line of entry.lines) {
      const category = state.taxCategories.find(
        (each) => each.code === line.taxCategory,
      );
      if (category === undefined || category.group === "outside") continue;
      const credit = line.side === "credit" ? line.amount : -line.amount;
      if (category.code === EXPORT_SALES) exportSales += credit;
      if (category.code === NON_TAXABLE_SALES) nonTaxableSales += credit;
      const rate =
        category.ratePercent === REDUCED_RATE
          ? reduced
          : category.ratePercent === STANDARD_RATE
            ? standard
            : null;
      if (rate === null) continue;
      if (category.group === "sales" || category.group === "sales_return") {
        const key = line.subAccountCode ?? "";
        const sub = rate.bySubAccount.get(key) ?? { sales: 0, returns: 0 };
        if (category.group === "sales") {
          rate.sales += credit;
          sub.sales += credit;
        } else {
          rate.salesReturns -= credit;
          sub.returns -= credit;
        }
        rate.bySubAccount.set(key, sub);
      }
      if (category.group !== "purchase" && category.group !== "purchase_return")
        continue;
      const back = category.group === "purchase_return";
      const amount = back ? credit : -credit;
      const use = rules.useOf(line.accountCode);
      const part =
        use === "common"
          ? rate.common
          : use === "non_taxable"
            ? rate.nonTaxable
            : null;
      paidByAccount.set(
        line.accountCode,
        (paidByAccount.get(line.accountCode) ?? 0) + (back ? -amount : amount),
      );
      const code =
        line.invoiceState ??
        ledgerPurchaseInvoiceState(state.invoiceStates, {
          bookDate: entry.bookDate,
          total: line.amount,
          registrationNumber: entry.registrationNumber,
          hasPaper: entry.documentIds.length > 0,
          smallAmountOpen: rules.smallAmountOpen,
        });
      const percent =
        state.invoiceStates
          .find((each) => each.code === code)
          ?.creditSteps.find((step) => step.until >= entry.bookDate)
          ?.creditPercent ?? 0;
      const counted =
        percent === 100
          ? amount
          : percent > 0
            ? underLimit(entry.counterparty, amount, back)
            : 0;
      for (const purchases of part === null ? [rate] : [rate, part])
        addPurchase(purchases, percent, counted, back);
    }
  return { reduced, standard, exportSales, nonTaxableSales, paidByAccount };
}

function addPurchase(
  purchases: MutablePurchases,
  percent: number,
  amount: number,
  back: boolean,
): void {
  if (percent === 100) {
    if (back) purchases.purchaseReturns += amount;
    else purchases.purchases += amount;
    return;
  }
  if (percent <= 0) return;
  const step = purchases.transitional.get(percent) ?? {
    purchases: 0,
    returns: 0,
  };
  if (back) step.returns += amount;
  else step.purchases += amount;
  purchases.transitional.set(percent, step);
}

function purchasePart(purchases: MutablePurchases): ConsumptionPurchasePart {
  return {
    purchases: purchases.purchases,
    purchaseReturns: purchases.purchaseReturns,
    transitional: [...purchases.transitional]
      .sort(([left], [right]) => right - left)
      .map(([creditPercent, each]) => ({ creditPercent, ...each })),
  };
}

function rateTotals(
  rate: MutableRate,
  badDebts: number,
  badDebtRecoveries: number,
): ConsumptionRateTotals {
  return {
    sales: rate.sales,
    salesReturns: rate.salesReturns,
    ...purchasePart(rate),
    common: purchasePart(rate.common),
    nonTaxable: purchasePart(rate.nonTaxable),
    badDebts,
    badDebtRecoveries,
  };
}

function classSales(
  facts: BooksYearFacts,
  reduced: MutableRate,
  standard: MutableRate,
): ConsumptionClassSales[] {
  const { consumption } = facts;
  const classOf = (subAccountCode: string, fallback: number) =>
    consumption.simplifiedClassBySubAccount.find(
      (each) => each.subAccountCode === subAccountCode,
    )?.businessClass ?? fallback;
  const classes = new Map<number, { reduced: SubSales; standard: SubSales }>();
  const add = (rate: "reduced" | "standard", totals: MutableRate) => {
    const fallback =
      rate === "reduced"
        ? consumption.simplifiedClassReduced
        : consumption.simplifiedClassStandard;
    for (const [subAccountCode, sales] of totals.bySubAccount) {
      const businessClass = classOf(subAccountCode, fallback);
      const each = classes.get(businessClass) ?? {
        reduced: { sales: 0, returns: 0 },
        standard: { sales: 0, returns: 0 },
      };
      each[rate].sales += sales.sales;
      each[rate].returns += sales.returns;
      classes.set(businessClass, each);
    }
  };
  add("reduced", reduced);
  add("standard", standard);
  return [...classes]
    .sort(([left], [right]) => left - right)
    .map(([businessClass, each]) => ({ businessClass, ...each }));
}

async function consumptionInputs(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<ConsumptionInputs>> {
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  const { ledger, booksId, state, year: business } = bound.value;
  const { books } = state;
  const stored = await readYearFacts(scope.db, scope.organisationId, year);
  const facts = stored.facts.consumption;
  const base = {
    year,
    method: books.taxMethod,
    firstMonth: ledgerBusinessStart(business),
    months: business.months,
    interimNational: facts.interimNational,
    interimLocal: facts.interimLocal,
    dueDate: consumptionReturnDue(business.lastMonth, books.form),
    form: books.form,
    smallIssuer: facts.smallIssuer,
    baseSales: facts.baseSales,
  };
  if (books.taxMethod === "exempt") {
    const none = rateTotals(emptyRate(), 0, 0);
    return {
      ok: true,
      value: {
        ...base,
        exportSales: 0,
        nonTaxableSales: 0,
        reduced: none,
        standard: none,
        classes: [],
      },
    };
  }
  const entries = await readYearEntries(ledger, booksId, business, "posted");
  if (!entries.ok) return entries;
  const yearStart = `${business.firstMonth}-01`;
  const open = await smallAmountOpen(ledger, booksId, state, yearStart);
  if (!open.ok) return open;
  const useOf = purchaseUses(state, stored.facts);
  const totals = consumptionTotals(state, entries.value, {
    limit: transitionYearlyLimit(state, yearStart),
    smallAmountOpen: open.value,
    useOf,
  });
  const uses: BooksPurchaseUseRow[] = [...totals.paidByAccount].map(
    ([accountCode, paid]) => ({ accountCode, use: useOf(accountCode), paid }),
  );
  return {
    ok: true,
    value: {
      ...base,
      exportSales: totals.exportSales,
      nonTaxableSales: totals.nonTaxableSales,
      reduced: rateTotals(
        totals.reduced,
        facts.badDebtsReduced,
        facts.badDebtRecoveriesReduced,
      ),
      standard: rateTotals(
        totals.standard,
        facts.badDebtsStandard,
        facts.badDebtRecoveriesStandard,
      ),
      classes: classSales(stored.facts, totals.reduced, totals.standard),
      purchaseUses: uses,
    },
  };
}

function withinTwoYears(first: string | null, month: string): boolean {
  const index = (each: string) =>
    Number(each.slice(0, 4)) * 12 + Number(each.slice(5, 7));
  return first !== null && index(month) < index(first) + 24;
}

async function lockedInputs(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<ConsumptionInputs>> {
  const inputs = await consumptionInputs(scope, year);
  if (!inputs.ok || inputs.value.method === "exempt") return inputs;
  const general = consumptionReturn({
    ...inputs.value,
    method: "standard",
    smallIssuer: "no",
  });
  if (general.creditMethod === undefined) return inputs;
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  let first: string | null = null;
  for (const each of ledgerBusinessYears(bound.value.state.books, year)) {
    if (each.year >= year) break;
    const earlier = await consumptionInputs(scope, each.year);
    if (!earlier.ok) return earlier;
    const start = earlier.value.firstMonth;
    const { creditMethod } = consumptionReturn({
      ...earlier.value,
      lumpSumLocked: withinTwoYears(first, start),
    });
    if (creditMethod === "lump_sum") first ??= start;
    if (creditMethod === "individual") first = null;
  }
  return {
    ok: true,
    value: {
      ...inputs.value,
      lumpSumLocked: withinTwoYears(first, inputs.value.firstMonth),
    },
  };
}

export async function readConsumptionReturn(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksReturnView>> {
  const inputs = await lockedInputs(scope, year);
  return inputs.ok
    ? { ok: true, value: consumptionReturn(inputs.value) }
    : inputs;
}

export async function readConsumptionMethodEffect(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<number | null>> {
  const inputs = await lockedInputs(scope, year);
  if (!inputs.ok) return inputs;
  if (inputs.value.method === "exempt") return { ok: true, value: null };
  const total = (method: "standard" | "simplified") =>
    consumptionReturn({
      ...inputs.value,
      method,
      smallIssuer: "no",
    }).totals.find((each) => each.code === "consumption_total")?.amount;
  const standard = total("standard");
  const simplified = total("simplified");
  if (standard === undefined || simplified === undefined)
    return { ok: true, value: null };
  return {
    ok: true,
    value:
      inputs.value.method === "standard"
        ? simplified - standard
        : standard - simplified,
  };
}

export async function readBooksYearFacts(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksYearFactsView>> {
  const stored = await readYearFacts(scope.db, scope.organisationId, year);
  return { ok: true, value: { year, ...stored } };
}

export async function saveBooksYearFacts(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    year: string;
    facts: unknown;
    now: number;
  }>,
): Promise<BooksResult<BooksYearFactsView>> {
  const bound = await bindBooksYear(scope, input.year);
  if (!bound.ok) return bound;
  const before = await readYearFacts(
    scope.db,
    scope.organisationId,
    input.year,
  );
  const merged = isBooksYearFactsRequest(input.facts)
    ? mergeBooksYearFacts(before.facts, input.facts)
    : null;
  if (merged === null)
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  const stored = await writeYearFacts(scope.db, {
    organisationId: scope.organisationId,
    year: input.year,
    facts: merged,
    userId: input.userId,
    now: input.now,
  });
  if (stored.updatedAt === input.now) await scope.changed?.(null);
  return { ok: true, value: { year: input.year, ...stored } };
}
