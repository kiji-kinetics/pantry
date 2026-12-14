// A tax return of the Books page (Plan 113, design 4). A return is a set of
// forms of the tax office; a form is a list of boxes. A box has its number
// as the form prints it, its amount, its formula in the words of the form,
// and the amounts that it comes from, so a person sees how the books give
// each number. A calculation reads the books and writes nothing. The facts
// of a year are what the books do not hold: a person types them.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerLastDay,
  ledgerMonthSchema,
} from "@kiji-kinetics/ledger-contracts";

/** One amount that a box comes from: a sum of the books or another box. */
const booksReturnInputSchema = StrictObject({
  label: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  amount: Type.Integer(),
});

/**
 * One box of a form. `box` is its number on the form, with the column of a
 * sheet that has columns (`①A`). `text` is a value that is not yen, such as
 * a ratio. `ruleKey` is the row of the rule table behind the formula.
 */
const booksReturnBoxSchema = StrictObject({
  box: textLimit(Type.String({ minLength: 1, maxLength: 16 })),
  nameJa: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  amount: Type.Union([Type.Integer(), Type.Null()]),
  text: Type.Union([textLimit(Type.String({ maxLength: 80 })), Type.Null()]),
  formula: textLimit(Type.String({ maxLength: 200 })),
  inputs: Type.Array(booksReturnInputSchema, { maxItems: 12 }),
  ruleKey: Type.Union([Type.String(), Type.Null()]),
});
export type BooksReturnBox = Static<typeof booksReturnBoxSchema>;

/** One form with its boxes; `code` is the code of the form list (`tax-forms-jp.ts`). */
const booksReturnFormSchema = StrictObject({
  code: ledgerCodeSchema,
  numberJa: textLimit(Type.String({ minLength: 1, maxLength: 40 })),
  nameJa: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  boxes: Type.Array(booksReturnBoxSchema, { maxItems: 400 }),
});
export type BooksReturnForm = Static<typeof booksReturnFormSchema>;

const BOOKS_RETURN_KINDS = [
  "consumption_tax",
  "corporate_tax",
  "local_tax",
  "income_tax",
] as const;

/**
 * Why a return has no forms: the shop needs none (`not_needed`), or its
 * case is outside what Pantry calculates yet (`out_of_scope`).
 */
const BOOKS_RETURN_REASONS = [
  "exempt",
  "rules_missing",
  "form_not_supported",
] as const;

/**
 * The use of a purchase in a period whose input tax counts only in part
 * (消費税法 第30条第2項, 消費税法基本通達 11-2-10 to 11-2-18): for the
 * taxable sales only, for both kinds of sales, or for the non-taxable sales
 * only.
 */
export const BOOKS_PURCHASE_USES = [
  "taxable",
  "common",
  "non_taxable",
] as const;
export type BooksPurchaseUse = (typeof BOOKS_PURCHASE_USES)[number];

/**
 * The purchases of one account in a period whose input tax counts only in
 * part, with the use that the return gives them: `paid` is the purchases
 * with tax less their returns, at both rates.
 */
const booksPurchaseUseRowSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  use: literalUnion(BOOKS_PURCHASE_USES),
  paid: Type.Integer(),
});
export type BooksPurchaseUseRow = Static<typeof booksPurchaseUseRowSchema>;

/**
 * One way of calculation that the law opens to the shop for a return, with
 * its total (`consumption_total`): the method of the books (`standard`,
 * `simplified`), or the special rule of a small invoice issuer
 * (`small_issuer`, 2割特例 or 3割特例), whose tax is `percent` of the output
 * tax. The total is null when Pantry does not calculate that way. The return
 * takes the way with the lowest tax (`chosen`); `open` is a lawful way with
 * more tax; `unconfirmed` is a way that is lawful only if the person answers
 * the question of the facts of the year with yes.
 */
const booksReturnWaySchema = StrictObject({
  code: literalUnion(["standard", "simplified", "small_issuer"] as const),
  percent: Type.Union([Type.Integer(), Type.Null()]),
  total: Type.Union([Type.Integer(), Type.Null()]),
  state: literalUnion(["chosen", "open", "unconfirmed"] as const),
});
export type BooksReturnWay = Static<typeof booksReturnWaySchema>;

/**
 * One return of a business year. `totals` are the taxes of the return:
 * positive to pay, negative to get back. `entry` is the year-end entry that
 * the return gives, as a debit amount on the tax expense account; null when
 * the return moves no books. `ways` is there when the law opens more than
 * one way of calculation to the shop.
 */
const booksReturnViewSchema = StrictObject({
  year: ledgerMonthSchema,
  kind: literalUnion(BOOKS_RETURN_KINDS),
  state: literalUnion(["ready", "not_needed", "out_of_scope"] as const),
  reason: Type.Union([literalUnion(BOOKS_RETURN_REASONS), Type.Null()]),
  forms: Type.Array(booksReturnFormSchema, { maxItems: 40 }),
  totals: Type.Array(
    StrictObject({
      code: ledgerCodeSchema,
      nameJa: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
      nameEn: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
      amount: Type.Integer(),
    }),
    { maxItems: 12 },
  ),
  dueDate: Type.Union([ledgerDateSchema, Type.Null()]),
  ways: Type.Optional(Type.Array(booksReturnWaySchema, { maxItems: 4 })),
  /**
   * How the input tax counts when only a part of it counts: 個別対応方式
   * (`individual`) or 一括比例配分方式 (`lump_sum`). Absent when the whole
   * input tax counts, or when the return is of another method.
   */
  creditMethod: Type.Optional(
    literalUnion(["individual", "lump_sum"] as const),
  ),
  /** The use of the purchases of each account, when the return splits the input tax. */
  purchaseUses: Type.Optional(
    Type.Array(booksPurchaseUseRowSchema, { maxItems: 200 }),
  ),
});
export type BooksReturnView = Static<typeof booksReturnViewSchema>;
export const parseBooksReturnView = recordParser(
  booksReturnViewSchema,
  "books.return_view",
);

const yen = Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 });
const simplifiedClass = Type.Integer({ minimum: 1, maximum: 6 });

/**
 * The facts of a business year that the books do not hold. Each one has a
 * default: a year with no stored facts has no interim tax, no bad debt, the
 * classes of a bakery with a café and no answer about the base period and
 * the special rule.
 */
const booksYearFactsSchema = StrictObject({
  consumption: StrictObject({
    /** The interim tax that the shop declared for the period: national, local. */
    interimNational: yen,
    interimLocal: yen,
    /** Taxable sales that became bad debts in the period, with tax, by rate. */
    badDebtsReduced: yen,
    badDebtsStandard: yen,
    /**
     * Bad debts of an earlier period that the shop got back in this period,
     * with tax, by rate: their tax is added (消費税法 第39条第3項).
     */
    badDebtRecoveriesReduced: yen,
    badDebtRecoveriesStandard: yen,
    /**
     * The taxable sales of the base period with no tax (基準期間の課税売上高:
     * the business year two years before, or the calendar year two years
     * before for a sole proprietor), which 第一表 prints. Null when nobody
     * typed it.
     */
    baseSales: Type.Union([yen, Type.Null()]),
    /**
     * The answer to the question of the special rule of a small invoice
     * issuer (2割特例, 3割特例): is the shop taxable in this period only
     * because it registered as an invoice issuer?
     */
    smallIssuer: literalUnion(["unknown", "yes", "no"] as const),
    /**
     * The business class of the simplified method for the sales at each
     * rate: 3 is a maker that sells its own goods, 4 is a café.
     */
    simplifiedClassReduced: simplifiedClass,
    simplifiedClassStandard: simplifiedClass,
    /**
     * The class of the sales of one sub-account of 売上高, at each rate, in
     * place of the two classes above: goods that the shop buys and sells
     * again are class 2.
     */
    simplifiedClassBySubAccount: Type.Array(
      StrictObject({
        subAccountCode: ledgerCodeSchema,
        businessClass: simplifiedClass,
      }),
      { maxItems: 20 },
    ),
    /**
     * The use of the purchases of one account, in place of the use that
     * Pantry gives that account: it counts only when the input tax of the
     * period counts in part (the taxable sales are under 95% of all sales,
     * or over ¥500,000,000 a year).
     */
    purchaseUseByAccount: Type.Array(
      StrictObject({
        accountCode: ledgerCodeSchema,
        use: literalUnion(BOOKS_PURCHASE_USES),
      }),
      { maxItems: 200 },
    ),
  }),
  corporate: StrictObject({
    /**
     * The interim taxes that the company declared for the year and booked on
     * 法人税等, each as the interim return names it: the inhabitant tax on
     * the corporate tax (法人税割) apart from the per-capita tax (均等割), and
     * the business tax apart from the special business tax.
     */
    interimCorporate: yen,
    interimLocalCorporate: yen,
    interimDefence: yen,
    interimInhabitant: yen,
    interimPerCapita: yen,
    interimEnterprise: yen,
    interimSpecialBusiness: yen,
    /**
     * The staff of the company in the 23 wards on the last day of the year,
     * with the directors and the part-time staff: the per-capita tax is
     * higher above 50. Each count up to 50 gives the same tax.
     */
    staffCount: Type.Integer({ minimum: 0, maximum: 1_000_000 }),
    /** Income tax that a bank withheld from interest in the year, booked on 法人税等. */
    withheldIncomeTax: yen,
    /** The part of the entertainment costs of the year that is dining with guests. */
    entertainmentDining: yen,
  }),
  sole: StrictObject({
    /**
     * How the income return of a sole proprietor goes in. e-Tax through
     * the free page of the tax office gives the larger blue deduction; the
     * approved digital books give more from 2027, after their notice.
     */
    route: literalUnion([
      "e_filing",
      "e_filing_digital_books",
      "paper",
    ] as const),
  }),
});
export type BooksYearFacts = Static<typeof booksYearFactsSchema>;
const parseBooksYearFacts = recordParser(
  booksYearFactsSchema,
  "books.year_facts",
);

/** The facts of a year that has none stored. */
export const BOOKS_YEAR_FACTS_DEFAULT: BooksYearFacts = {
  consumption: {
    interimNational: 0,
    interimLocal: 0,
    badDebtsReduced: 0,
    badDebtsStandard: 0,
    badDebtRecoveriesReduced: 0,
    badDebtRecoveriesStandard: 0,
    baseSales: null,
    smallIssuer: "unknown",
    simplifiedClassReduced: 3,
    simplifiedClassStandard: 4,
    simplifiedClassBySubAccount: [],
    purchaseUseByAccount: [],
  },
  corporate: {
    interimCorporate: 0,
    interimLocalCorporate: 0,
    interimDefence: 0,
    interimInhabitant: 0,
    interimPerCapita: 0,
    interimEnterprise: 0,
    interimSpecialBusiness: 0,
    staffCount: 0,
    withheldIncomeTax: 0,
    entertainmentDining: 0,
  },
  sole: { route: "e_filing" },
};

const FACT_SECTIONS = Object.keys(
  BOOKS_YEAR_FACTS_DEFAULT,
) as readonly (keyof BooksYearFacts)[];

/**
 * The facts of a year: each section of `base`, with each fact of the same
 * section of `sent` in its place. Null when a sent value does not fit.
 */
export function mergeBooksYearFacts(
  base: BooksYearFacts,
  sent: unknown,
): BooksYearFacts | null {
  const record =
    typeof sent === "object" && sent !== null
      ? (sent as Record<string, unknown>)
      : {};
  const parsed = parseBooksYearFacts(
    Object.fromEntries(
      FACT_SECTIONS.map((name) => [
        name,
        {
          ...base[name],
          ...(typeof record[name] === "object" && record[name] !== null
            ? record[name]
            : {}),
        },
      ]),
    ),
  );
  return parsed.ok ? parsed.value : null;
}

/**
 * Whether a request of new facts names only sections of the facts, each an
 * object: a section with another shape, or a name that is no section, is
 * refused, not read as nothing.
 */
export function isBooksYearFactsRequest(sent: unknown): boolean {
  if (typeof sent !== "object" || sent === null || Array.isArray(sent))
    return false;
  const sections: readonly string[] = FACT_SECTIONS;
  return Object.entries(sent).every(
    ([name, section]) =>
      sections.includes(name) &&
      typeof section === "object" &&
      section !== null &&
      !Array.isArray(section),
  );
}

/**
 * Stored facts with the default of each fact that they lack: facts that
 * were stored before a fact came into the schema still read.
 */
export function booksYearFactsOf(stored: unknown): BooksYearFacts {
  return (
    mergeBooksYearFacts(BOOKS_YEAR_FACTS_DEFAULT, stored) ??
    BOOKS_YEAR_FACTS_DEFAULT
  );
}

/** The facts of a year as the page reads them, with who typed them last. */
const booksYearFactsViewSchema = StrictObject({
  year: ledgerMonthSchema,
  facts: booksYearFactsSchema,
  updatedAt: Type.Union([NonNegativeInteger, Type.Null()]),
});
export type BooksYearFactsView = Static<typeof booksYearFactsViewSchema>;
export const parseBooksYearFactsView = recordParser(
  booksYearFactsViewSchema,
  "books.year_facts_view",
);

/** The circled number of a box, as the forms print it: 1 is ①, 37 is ㊲. */
export function circled(number: number): string {
  if (number >= 1 && number <= 20)
    return String.fromCodePoint(0x2460 + number - 1);
  if (number >= 21 && number <= 35)
    return String.fromCodePoint(0x3251 + number - 21);
  if (number >= 36 && number <= 50)
    return String.fromCodePoint(0x32b1 + number - 36);
  return `(${number})`;
}

/**
 * A percent of an amount, rounded down to the yen. The percent may have one
 * decimal, such as 23.2 or 1.4: in tenths of a percent, the product stays a
 * whole number.
 */
export function percentOf(amount: number, percent: number): number {
  return Math.floor((amount * Math.round(percent * 10)) / 1000);
}

/** The sum of an amount of each item. */
export function sumOf<T>(
  items: readonly T[],
  amount: (item: T) => number,
): number {
  return items.reduce((total, item) => total + amount(item), 0);
}

/** An amount rounded down to a unit of the tax law, such as 1,000 or 100 yen. */
export function roundDown(amount: number, unit: number): number {
  return Math.floor(amount / unit) * unit;
}

/** One box of a form with its amount, its formula and what it comes from. */
export function returnBox(
  id: string,
  nameJa: string,
  amount: number | null,
  formula = "",
  more: Partial<Pick<BooksReturnBox, "text" | "ruleKey" | "inputs">> = {},
): BooksReturnBox {
  return {
    box: id,
    nameJa,
    amount,
    text: null,
    formula,
    inputs: [],
    ruleKey: null,
    ...more,
  };
}

/** A box whose value is text, such as a date or a kind of asset. */
export function returnTextBox(
  id: string,
  nameJa: string,
  text: string,
): BooksReturnBox {
  return returnBox(id, nameJa, null, "", { text: text.slice(0, 80) });
}

/**
 * The eras (元号) that the forms print, the newest first: the first day of
 * each, and its number in the records of e-Tax (3 昭和, 4 平成, 5 令和). 令和
 * starts on 1 May 2019 (平成31年政令第143号) and 平成 on 8 January 1989
 * (昭和64年政令第1号), both under 元号法 (昭和54年法律第43号), which keeps
 * 昭和 from 25 December 1926. A date before 昭和 has no era of the forms.
 */
const ERAS = [
  { nameJa: "令和", first: "2019-05-01", code: "5" },
  { nameJa: "平成", first: "1989-01-08", code: "4" },
  { nameJa: "昭和", first: "1926-12-25", code: "3" },
] as const;

/** A date in its era: 令和 8, month 4, day 1, with the code of the era in e-Tax. */
type BooksEraDate = Readonly<{
  nameJa: (typeof ERAS)[number]["nameJa"];
  code: (typeof ERAS)[number]["code"];
  year: number;
  month: number;
  day: number;
}>;

/** The era of a date (`2018-03-31` is 平成30年3月31日), or undefined before 昭和. */
export function booksEraOf(date: string): BooksEraDate | undefined {
  const era = ERAS.find((each) => date >= each.first);
  if (era === undefined) return undefined;
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return {
    nameJa: era.nameJa,
    code: era.code,
    year: year - Number(era.first.slice(0, 4)) + 1,
    month,
    day,
  };
}

/**
 * The year of a date in the era of the forms: 令和8年. A date before 昭和 is
 * a fault of the caller: a date that a person typed goes through
 * `booksEraOf` first.
 */
export function eraYear(date: string): string {
  const era = booksEraOf(date);
  if (era === undefined)
    throw new RangeError(
      `${date} is before 昭和 (1926-12-25): the forms of the tax office print no era for it`,
    );
  return `${era.nameJa}${era.year}年`;
}

/** The month of a date in the era of the forms: 令和8年4月. */
export function eraMonth(date: string): string {
  return `${eraYear(date)}${Number(date.slice(5, 7))}月`;
}

/** A date in the era of the forms: 令和8年4月1日. */
export function eraDate(date: string): string {
  return `${eraMonth(date)}${Number(date.slice(8, 10))}日`;
}

/** The days of a business year in the era of the forms: 令和8年4月1日～令和9年3月31日. */
export function eraPeriod(
  year: Readonly<{ firstMonth: string; lastMonth: string }>,
): string {
  return `${eraDate(`${year.firstMonth}-01`)}～${eraDate(ledgerLastDay(year.lastMonth))}`;
}

/** A day of the year after the year of `lastMonth`, from a rule value such as 315 for 15 March. */
export function dayOfNextYear(lastMonth: string, monthDay: number): string {
  const year = Number(lastMonth.slice(0, 4)) + 1;
  const month = String(Math.floor(monthDay / 100)).padStart(2, "0");
  const day = String(monthDay % 100).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
