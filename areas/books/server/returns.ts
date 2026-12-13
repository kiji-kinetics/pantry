// The tax returns of a business year (Plan 113 phases 4 to 6). A return is
// calculated on the read of a person, from the entries of the year, the
// facts that the person typed and the rule table; it writes nothing. The
// calculation is in the contract (`consumption-tax.ts`), so the page shows
// the same boxes. This module turns the books into the totals that the
// forms start from.
import {
  ledgerBusinessYear,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import {
  consumptionReturn,
  consumptionReturnDue,
  type ConsumptionClassSales,
  type ConsumptionInputs,
  type ConsumptionRateTotals,
} from "@kiji-kinetics/area-books-contract/ui/consumption-tax";
import { isRecord } from "@kiji-kinetics/std";
import {
  parseBooksYearFacts,
  type BooksReturnView,
  type BooksYearFacts,
  type BooksYearFactsView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { readYearFacts, writeYearFacts } from "./data/year-facts";
import { purchaseInvoiceState } from "./invoice-state";
import {
  boundLedger,
  failure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState, type SetUpState } from "./receipts";
import { readYearEntries } from "./year-books";

/** The tax categories of the `jp` pack with no tax that count as sales. */
const EXPORT_SALES = "sales_export";
const NON_TAXABLE_SALES = "sales_non_taxable";
/** The whole rates of the two columns of the forms, in percent. */
const REDUCED_RATE = 8;
const STANDARD_RATE = 10;

type SubSales = { sales: number; returns: number };
type MutableRate = {
  sales: number;
  salesReturns: number;
  /** The sales and their returns by the sub-account of the line ("" for none). */
  bySubAccount: Map<string, SubSales>;
  purchases: number;
  purchaseReturns: number;
  transitional: Map<number, { purchases: number; returns: number }>;
};

function emptyRate(): MutableRate {
  return {
    sales: 0,
    salesReturns: 0,
    purchases: 0,
    purchaseReturns: 0,
    transitional: new Map(),
    bySubAccount: new Map(),
  };
}

/**
 * The totals of the consumption tax return from the lines of a year. A
 * sales line counts on the credit side and a purchase line on the debit
 * side; the other side takes away. A purchase counts by its invoice state
 * on the date of its entry: the whole tax, the part of the transition rule,
 * or none. A purchase line with no state gets the state of the one rule of
 * `invoice-state.ts`.
 */
function consumptionTotals(
  state: SetUpState,
  entries: readonly LedgerEntry[],
): Readonly<{
  reduced: MutableRate;
  standard: MutableRate;
  exportSales: number;
  nonTaxableSales: number;
}> {
  const reduced = emptyRate();
  const standard = emptyRate();
  let exportSales = 0;
  let nonTaxableSales = 0;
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
      const code =
        line.invoiceState ??
        purchaseInvoiceState(state.invoiceStates, {
          bookDate: entry.bookDate,
          total: line.amount,
          registrationNumber: entry.registrationNumber,
          hasPaper: entry.documentIds.length > 0,
        });
      const percent =
        state.invoiceStates
          .find((each) => each.code === code)
          ?.creditSteps.find((step) => step.until >= entry.bookDate)
          ?.creditPercent ?? 0;
      if (percent === 100) {
        if (back) rate.purchaseReturns += amount;
        else rate.purchases += amount;
      } else if (percent > 0) {
        const step = rate.transitional.get(percent) ?? {
          purchases: 0,
          returns: 0,
        };
        if (back) step.returns += amount;
        else step.purchases += amount;
        rate.transitional.set(percent, step);
      }
    }
  return { reduced, standard, exportSales, nonTaxableSales };
}

function rateTotals(
  rate: MutableRate,
  badDebts: number,
): ConsumptionRateTotals {
  return {
    sales: rate.sales,
    salesReturns: rate.salesReturns,
    purchases: rate.purchases,
    purchaseReturns: rate.purchaseReturns,
    transitional: [...rate.transitional]
      .sort(([left], [right]) => right - left)
      .map(([creditPercent, each]) => ({ creditPercent, ...each })),
    badDebts,
  };
}

/**
 * The sales of each business class. The class of a sale is the class of its
 * sub-account when the facts of the year name it, else the class of its
 * rate.
 */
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

/** The inputs of the consumption tax return of a business year, from the books. */
async function consumptionInputs(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<ConsumptionInputs>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const read = await ledger.readYear(booksId, year);
  if (!read.ok) return { ok: false, error: failure(read) };
  const { books } = state.value;
  const business = ledgerBusinessYear(books, read.value.firstMonth);
  const stored = await readYearFacts(scope.db, scope.organisationId, year);
  const facts = stored.facts.consumption;
  const base = {
    year,
    method: books.taxMethod,
    firstMonth: business.firstMonth,
    months: business.months,
    interimNational: facts.interimNational,
    interimLocal: facts.interimLocal,
    dueDate: consumptionReturnDue(business.lastMonth),
  };
  // An exempt shop has no return: its entries are not read.
  if (books.taxMethod === "exempt") {
    const none = rateTotals(emptyRate(), 0);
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
  const entries = await readYearEntries(ledger, booksId, business);
  if (!entries.ok) return entries;
  const totals = consumptionTotals(state.value, entries.value);
  return {
    ok: true,
    value: {
      ...base,
      exportSales: totals.exportSales,
      nonTaxableSales: totals.nonTaxableSales,
      reduced: rateTotals(totals.reduced, facts.badDebtsReduced),
      standard: rateTotals(totals.standard, facts.badDebtsStandard),
      classes: classSales(stored.facts, totals.reduced, totals.standard),
    },
  };
}

/** The consumption tax return of a business year; it writes nothing. */
export async function readConsumptionReturn(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksReturnView>> {
  const inputs = await consumptionInputs(scope, year);
  return inputs.ok
    ? { ok: true, value: consumptionReturn(inputs.value) }
    : inputs;
}

/**
 * The yen that the other method of the consumption tax would move, from the
 * books of a business year so far: the tax of the other method less the tax
 * of the method of the books. A negative number means that the other method
 * is cheaper. Null when a method gives no return for these books.
 */
export async function readConsumptionMethodEffect(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<number | null>> {
  const inputs = await consumptionInputs(scope, year);
  if (!inputs.ok) return inputs;
  if (inputs.value.method === "exempt") return { ok: true, value: null };
  const total = (method: "standard" | "simplified") =>
    consumptionReturn({ ...inputs.value, method }).totals.find(
      (each) => each.code === "consumption_total",
    )?.amount;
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

/** The facts of a business year, with the defaults for a year that has none. */
export async function readBooksYearFacts(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksYearFactsView>> {
  const stored = await readYearFacts(scope.db, scope.organisationId, year);
  return { ok: true, value: { year, ...stored } };
}

/**
 * Stores facts of a business year of the books. The request may hold one
 * part, such as `consumption`: each fact that it names replaces the stored
 * one, and a value that does not fit refuses the whole request
 * (`books_request_invalid`). The same facts write nothing.
 */
export async function saveBooksYearFacts(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    year: string;
    facts: unknown;
    now: number;
  }>,
): Promise<BooksResult<BooksYearFactsView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  // Only a business year of the books has facts.
  const read = await bound.value.ledger.readYear(
    bound.value.booksId,
    input.year,
  );
  if (!read.ok) return { ok: false, error: failure(read) };
  const before = await readYearFacts(
    scope.db,
    scope.organisationId,
    input.year,
  );
  const sent = isRecord(input.facts) ? input.facts : {};
  const merged = parseBooksYearFacts({
    consumption: {
      ...before.facts.consumption,
      ...(isRecord(sent.consumption) ? sent.consumption : {}),
    },
    corporate: {
      ...before.facts.corporate,
      ...(isRecord(sent.corporate) ? sent.corporate : {}),
    },
  });
  if (!merged.ok)
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  const stored = await writeYearFacts(scope.db, {
    organisationId: scope.organisationId,
    year: input.year,
    facts: merged.value,
    userId: input.userId,
    now: input.now,
  });
  if (stored.updatedAt === input.now) await scope.changed?.(null);
  return { ok: true, value: { year: input.year, ...stored } };
}
