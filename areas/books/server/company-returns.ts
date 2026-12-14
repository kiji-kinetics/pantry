// The corporate tax return and the Tokyo return of a company (Plan 113
// phases 5 and 6), and the tax entries of the year end. The calculation is
// in the contract (`company-return.ts`); this module reads what it starts
// from: the statements of the engine, the entries of the year, the assets
// with their write-off and the facts that a person typed. The taxes of a
// year carry into the next one (its losses, the business tax that the next
// year deducts), so a return is calculated from the first year of the books
// on. It is a calculation on read and stores nothing.
import {
  ledgerBusinessStart,
  ledgerBusinessYears,
  ledgerEntryStatus,
  ledgerLastDay,
  type LedgerBusinessYear,
  type LedgerEntry,
  type LedgerLineInput,
  type LedgerStatementLine,
} from "@kiji-kinetics/ledger-contracts";
import {
  COMPANY_CARRY_NONE,
  companyReturn,
  type CompanyCarry,
  type CompanyTaxes,
  type CompanyYearInputs,
} from "@kiji-kinetics/area-books-contract/ui/company-return";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { readYearFacts } from "./data/year-facts";
import {
  ensureAccounts,
  failure,
  personActor,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { readConsumptionReturn } from "./returns";
import { readYearAssets } from "./year-assets";
import {
  bindBooks,
  bindBooksYear,
  readYearEntries,
  type BoundBooks,
} from "./year-books";
import { directorPayItems } from "./year-checks";

/** The source kind of the tax entries that Books posts at a year end. */
export const YEAR_END_SOURCE = "books.year_end";

const INCOME_TAXES = "income_taxes";
const INCOME_TAXES_PAYABLE = "income_taxes_payable";
const ENTERTAINMENT = "entertainment";
const TAXES_AND_DUES = "taxes_and_dues";
const CONSUMPTION_TAX_PAYABLE = "consumption_tax_payable";
const OTHER_RECEIVABLES = "other_receivables";
const MISCELLANEOUS_INCOME = "miscellaneous_income";

type Bound = BoundBooks & Readonly<{ scope: BooksScope }>;

function lineAmount(lines: readonly LedgerStatementLine[], code: string) {
  return lines.find((each) => each.code === code)?.amount ?? 0;
}

/** What the calculation of one year starts from, read from the books. */
async function companyYearInputs(
  bound: Bound,
  business: LedgerBusinessYear,
): Promise<BooksResult<CompanyYearInputs>> {
  const { scope, ledger, booksId, state } = bound;
  const [statements, assets, entries, stored] = await Promise.all([
    ledger.readStatements(booksId, business.year),
    readYearAssets(ledger, booksId, state.books, business),
    readYearEntries(ledger, booksId, business, "posted"),
    readYearFacts(scope.db, scope.organisationId, business.year),
  ]);
  if (!statements.ok) return { ok: false, error: failure(statements) };
  if (!assets.ok) return assets;
  if (!entries.ok) return entries;
  const { books } = state;
  const { balanceSheet, incomeStatement, equity } = statements.value;
  let provisionAdded = 0;
  let provisionPaid = 0;
  let entertainment = 0;
  for (const entry of entries.value)
    for (const line of entry.lines) {
      // A provision credits the account and a payment debits it. A reversal
      // takes back what its entry did, so it counts against the same sum:
      // the reversal of a provision of an earlier year is no payment.
      if (line.accountCode === INCOME_TAXES_PAYABLE) {
        const back = entry.reversesEntryId !== null;
        const added = line.side === (back ? "debit" : "credit");
        const amount = back ? -line.amount : line.amount;
        if (added) provisionAdded += amount;
        else provisionPaid += amount;
      }
      if (line.accountCode === ENTERTAINMENT)
        entertainment += line.side === "debit" ? line.amount : -line.amount;
    }
  const provisionClosing = lineAmount(balanceSheet, INCOME_TAXES_PAYABLE);
  const retained = equity.find(
    (each) => each.accountCode === books.retainedEarningsAccountCode,
  );
  const facts = stored.facts.corporate;
  return {
    ok: true,
    value: {
      year: business.year,
      firstMonth: ledgerBusinessStart(business),
      lastMonth: business.lastMonth,
      months: business.months,
      capital: lineAmount(balanceSheet, "capital_stock"),
      staff: facts.staffCount,
      netIncome: statements.value.netIncome,
      incomeTaxesExpense: lineAmount(incomeStatement, INCOME_TAXES),
      provisionAdded,
      provisionPaid,
      provisionOpening: provisionClosing - provisionAdded + provisionPaid,
      provisionClosing,
      retainedOpening: retained?.opening ?? 0,
      retainedClosing: retained?.closing ?? 0,
      interim: {
        corporate: facts.interimCorporate,
        localCorporate: facts.interimLocalCorporate,
        defence: facts.interimDefence,
        inhabitant: facts.interimInhabitant,
        perCapita: facts.interimPerCapita,
        enterprise: facts.interimEnterprise,
        specialBusiness: facts.interimSpecialBusiness,
      },
      withheldIncomeTax: facts.withheldIncomeTax,
      depreciationExcess: assets.value.overLimit,
      directorPayExcess: directorPayItems({
        state,
        year: business,
        entries: entries.value,
      }).reduce((sum, item) => sum + (item.incomeEffect ?? 0), 0),
      entertainment,
      entertainmentDining: facts.entertainmentDining,
      assets: assets.value.rows,
    },
  };
}

type CompanyReturns = Readonly<{
  corporate: BooksReturnView;
  local: BooksReturnView;
  taxes: CompanyTaxes | null;
}>;

function unsupported(
  year: string,
  kind: "corporate_tax" | "local_tax",
): BooksReturnView {
  return {
    year,
    kind,
    state: "out_of_scope",
    reason: "form_not_supported",
    forms: [],
    totals: [],
    dueDate: null,
  };
}

async function bind(scope: BooksScope): Promise<BooksResult<Bound>> {
  const bound = await bindBooks(scope);
  return bound.ok ? { ok: true, value: { ...bound.value, scope } } : bound;
}

async function companyReturns(
  bound: Bound,
  year: string,
): Promise<BooksResult<CompanyReturns>> {
  const { ledger, booksId, state } = bound;
  const target = await ledger.readYear(booksId, year);
  if (!target.ok) return { ok: false, error: failure(target) };
  // The return of a sole proprietor is phase 9.
  if (state.books.form !== "company")
    return {
      ok: true,
      value: {
        corporate: unsupported(year, "corporate_tax"),
        local: unsupported(year, "local_tax"),
        taxes: null,
      },
    };
  let carry: CompanyCarry = COMPANY_CARRY_NONE;
  let result: CompanyReturns | undefined;
  for (const business of ledgerBusinessYears(
    state.books,
    target.value.lastMonth,
  )) {
    const inputs = await companyYearInputs(bound, business);
    if (!inputs.ok) return inputs;
    const calculated = companyReturn(inputs.value, carry);
    carry = calculated.carry;
    result = calculated;
  }
  return result === undefined
    ? { ok: false, error: { code: "year_not_found", status: 404 } }
    : { ok: true, value: result };
}

/** The corporate tax return or the Tokyo return of a business year; it writes nothing. */
export async function readCompanyReturn(
  scope: BooksScope,
  year: string,
  kind: "corporate" | "local",
): Promise<BooksResult<BooksReturnView>> {
  const bound = await bind(scope);
  if (!bound.ok) return bound;
  const returns = await companyReturns(bound.value, year);
  return returns.ok ? { ok: true, value: returns.value[kind] } : returns;
}

type TaxEntry = Readonly<{
  id: string;
  memo: string;
  lines: LedgerLineInput[];
}>;

/** The memo of a tax entry that the year end took back: its tax is 0 now. */
const TAKEN_BACK = "決算整理の再計算（税額なし）";
/** Each source of one tax entry: the first, then `.2`, `.3` after a take-back. */
const SOURCE_TURNS = 20;

/**
 * Posts one tax entry of a year end on the last day of the year, or changes
 * the live entry of its source to the new amount. The same amount again
 * writes nothing. A tax of 0 takes the live entry back; a tax after that
 * posts under the next source of the entry (`<year>.<id>.2`), because a
 * source keeps one first entry. An entry that a person reversed stays
 * reversed: the person decided.
 */
async function putTaxEntry(
  bound: Bound,
  input: Readonly<{
    userId: string;
    year: LedgerBusinessYear;
    entry: TaxEntry;
  }>,
): Promise<BooksResult<boolean>> {
  const { ledger, booksId } = bound;
  const { entry, year } = input;
  const actor = personActor(input.userId);
  const bookDate = ledgerLastDay(year.lastMonth);
  const amount = entry.lines[0]?.amount ?? 0;
  // The newest source of the entry that has entries, and the next one.
  let turn = 1;
  let entries: readonly LedgerEntry[] = [];
  const sourceOf = (each: number) => ({
    kind: YEAR_END_SOURCE,
    id: `${year.year}.${entry.id}${each === 1 ? "" : `.${each}`}`,
  });
  for (let each = 1; each <= SOURCE_TURNS; each += 1) {
    const listed = await ledger.listEntries(booksId, {
      sourceKind: YEAR_END_SOURCE,
      sourceId: sourceOf(each).id,
    });
    if (!listed.ok) return { ok: false, error: failure(listed) };
    if (listed.value.entries.length === 0) break;
    turn = each;
    entries = listed.value.entries;
  }
  const live = entries.find((each) => ledgerEntryStatus(each) === "live");
  if (live === undefined) {
    if (amount === 0) return { ok: true, value: false };
    const takenBack = entries.some(
      (each) => each.reversesEntryId !== null && each.memo === TAKEN_BACK,
    );
    if (entries.length > 0 && !takenBack) return { ok: true, value: false };
    if (entries.length > 0 && turn === SOURCE_TURNS)
      return { ok: true, value: false };
    const added = await ledger.post(booksId, {
      bookDate,
      source: sourceOf(entries.length === 0 ? turn : turn + 1),
      memo: entry.memo,
      actor,
      lines: entry.lines,
    });
    return added.ok
      ? { ok: true, value: true }
      : { ok: false, error: failure(added) };
  }
  if (amount === 0) {
    const reversed = await ledger.reverse(booksId, live.entryId, {
      requestKey: `year-end:${live.entryId}:back`,
      memo: TAKEN_BACK,
      actor,
    });
    return reversed.ok
      ? { ok: true, value: true }
      : { ok: false, error: failure(reversed) };
  }
  const same =
    live.lines.length === entry.lines.length &&
    entry.lines.every((line, index) => {
      const before = live.lines[index];
      return (
        before?.accountCode === line.accountCode &&
        before.side === line.side &&
        before.amount === line.amount
      );
    });
  if (same) return { ok: true, value: false };
  // The live entry is the key: each correction replaces it, so the next
  // correction has a new key, also back to an earlier amount.
  const corrected = await ledger.correct(booksId, live.entryId, {
    requestKey: `year-end:${live.entryId}`,
    reason: "決算整理の再計算",
    bookDate,
    memo: entry.memo,
    lines: entry.lines,
    actor,
  });
  return corrected.ok
    ? { ok: true, value: true }
    : { ok: false, error: failure(corrected) };
}

function twoLines(
  debit: string,
  credit: string,
  amount: number,
): LedgerLineInput[] {
  const taxCategory = "outside_scope";
  return [
    { accountCode: debit, side: "debit", amount, taxCategory },
    { accountCode: credit, side: "credit", amount, taxCategory },
  ];
}

/**
 * The tax entries of a year end, in the order of the plan: the consumption
 * tax of the year first (租税公課 against 未払消費税等, or a refund as 未収入金
 * against 雑収入), because it changes the profit; then the corporate and
 * local taxes of the year (法人税、住民税及び事業税 against 未払法人税等).
 * A return that is outside the scope posts nothing. The answer is the count
 * of the entries that this call wrote.
 */
export async function postYearTaxEntries(
  scope: BooksScope,
  input: Readonly<{ userId: string; year: string }>,
): Promise<BooksResult<Readonly<{ year: string; posted: number }>>> {
  const read = await bindBooksYear(scope, input.year);
  if (!read.ok) return read;
  const { year, ...books } = read.value;
  const bound: Bound = { ...books, scope };
  const { ledger, booksId, state } = bound;
  const ensured = await ensureAccounts(
    ledger,
    booksId,
    { form: state.books.form, accounts: state.accounts },
    state.books.form === "company"
      ? [
          TAXES_AND_DUES,
          CONSUMPTION_TAX_PAYABLE,
          INCOME_TAXES,
          INCOME_TAXES_PAYABLE,
        ]
      : [TAXES_AND_DUES, CONSUMPTION_TAX_PAYABLE],
  );
  if (!ensured.ok) return ensured;
  let posted = 0;
  const consumption = await readConsumptionReturn(scope, input.year);
  if (!consumption.ok) return consumption;
  const due = consumption.value.totals.find(
    (each) => each.code === "consumption_total",
  )?.amount;
  // A due of 0 takes back an entry of an earlier calculation.
  if (consumption.value.state === "ready" && due !== undefined) {
    const put = await putTaxEntry(bound, {
      userId: input.userId,
      year,
      entry: {
        id: "consumption_tax",
        memo: `消費税及び地方消費税 ${year.year}`,
        lines:
          due > 0
            ? twoLines(TAXES_AND_DUES, CONSUMPTION_TAX_PAYABLE, due)
            : twoLines(OTHER_RECEIVABLES, MISCELLANEOUS_INCOME, -due),
      },
    });
    if (!put.ok) return put;
    if (put.value) posted += 1;
  }
  const returns = await companyReturns(bound, input.year);
  if (!returns.ok) return returns;
  const { taxes } = returns.value;
  if (taxes !== null && returns.value.local.state === "ready") {
    const total =
      taxes.corporate +
      taxes.localCorporate +
      taxes.defence +
      taxes.inhabitant +
      taxes.enterprise;
    const put = await putTaxEntry(bound, {
      userId: input.userId,
      year,
      entry: {
        id: "income_taxes",
        memo: `法人税、住民税及び事業税 ${year.year}`,
        lines:
          total > 0 ? twoLines(INCOME_TAXES, INCOME_TAXES_PAYABLE, total) : [],
      },
    });
    if (!put.ok) return put;
    if (put.value) posted += 1;
  }
  return { ok: true, value: { year: input.year, posted } };
}
