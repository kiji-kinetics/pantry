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
 * case is outside what Pantry calculates (`out_of_scope`) and the shop uses
 * the pack for an accountant.
 */
const BOOKS_RETURN_REASONS = [
  "exempt",
  "rules_missing",
  "taxable_sales_ratio_under_limit",
  "taxable_sales_over_limit",
  "form_not_supported",
] as const;

/**
 * One return of a business year. `totals` are the taxes of the return:
 * positive to pay, negative to get back. `entry` is the year-end entry that
 * the return gives, as a debit amount on the tax expense account; null when
 * the return moves no books.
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
 * default: a year with no stored facts has no interim tax, no bad debt and
 * the classes of a bakery with a café.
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
  }),
  corporate: StrictObject({
    /** The interim taxes that the company declared for the year and booked on 法人税等. */
    interimCorporate: yen,
    interimLocalCorporate: yen,
    interimDefence: yen,
    interimInhabitant: yen,
    interimEnterprise: yen,
    /** Income tax that a bank withheld from interest in the year, booked on 法人税等. */
    withheldIncomeTax: yen,
    /** The part of the entertainment costs of the year that is dining with guests. */
    entertainmentDining: yen,
  }),
});
export type BooksYearFacts = Static<typeof booksYearFactsSchema>;
export const parseBooksYearFacts = recordParser(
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
    simplifiedClassReduced: 3,
    simplifiedClassStandard: 4,
    simplifiedClassBySubAccount: [],
  },
  corporate: {
    interimCorporate: 0,
    interimLocalCorporate: 0,
    interimDefence: 0,
    interimInhabitant: 0,
    interimEnterprise: 0,
    withheldIncomeTax: 0,
    entertainmentDining: 0,
  },
};

/**
 * Stored facts with the default of each fact that they lack: facts that
 * were stored before a fact came into the schema still read.
 */
export function booksYearFactsOf(stored: unknown): BooksYearFacts {
  const record =
    typeof stored === "object" && stored !== null
      ? (stored as Record<string, unknown>)
      : {};
  const section = (name: keyof BooksYearFacts) => ({
    ...BOOKS_YEAR_FACTS_DEFAULT[name],
    ...(typeof record[name] === "object" && record[name] !== null
      ? record[name]
      : {}),
  });
  const parsed = parseBooksYearFacts({
    consumption: section("consumption"),
    corporate: section("corporate"),
  });
  return parsed.ok ? parsed.value : BOOKS_YEAR_FACTS_DEFAULT;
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
