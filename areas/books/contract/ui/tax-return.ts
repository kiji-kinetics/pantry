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

const booksReturnInputSchema = StrictObject({
  label: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  amount: Type.Integer(),
});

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

const BOOKS_RETURN_REASONS = [
  "exempt",
  "rules_missing",
  "form_not_supported",
] as const;

export const BOOKS_PURCHASE_USES = [
  "taxable",
  "common",
  "non_taxable",
] as const;
export type BooksPurchaseUse = (typeof BOOKS_PURCHASE_USES)[number];

const booksPurchaseUseRowSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  use: literalUnion(BOOKS_PURCHASE_USES),
  paid: Type.Integer(),
});
export type BooksPurchaseUseRow = Static<typeof booksPurchaseUseRowSchema>;

const booksReturnWaySchema = StrictObject({
  code: literalUnion(["standard", "simplified", "small_issuer"] as const),
  percent: Type.Union([Type.Integer(), Type.Null()]),
  total: Type.Union([Type.Integer(), Type.Null()]),
  state: literalUnion(["chosen", "open", "unconfirmed"] as const),
});
export type BooksReturnWay = Static<typeof booksReturnWaySchema>;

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
  creditMethod: Type.Optional(
    literalUnion(["individual", "lump_sum"] as const),
  ),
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

const booksYearFactsSchema = StrictObject({
  consumption: StrictObject({
    interimNational: yen,
    interimLocal: yen,
    badDebtsReduced: yen,
    badDebtsStandard: yen,
    badDebtRecoveriesReduced: yen,
    badDebtRecoveriesStandard: yen,
    baseSales: Type.Union([yen, Type.Null()]),
    smallIssuer: literalUnion(["unknown", "yes", "no"] as const),
    simplifiedClassReduced: simplifiedClass,
    simplifiedClassStandard: simplifiedClass,
    simplifiedClassBySubAccount: Type.Array(
      StrictObject({
        subAccountCode: ledgerCodeSchema,
        businessClass: simplifiedClass,
      }),
      { maxItems: 20 },
    ),
    purchaseUseByAccount: Type.Array(
      StrictObject({
        accountCode: ledgerCodeSchema,
        use: literalUnion(BOOKS_PURCHASE_USES),
      }),
      { maxItems: 200 },
    ),
  }),
  corporate: StrictObject({
    interimCorporate: yen,
    interimLocalCorporate: yen,
    interimDefence: yen,
    interimInhabitant: yen,
    interimPerCapita: yen,
    interimEnterprise: yen,
    interimSpecialBusiness: yen,
    staffCount: Type.Integer({ minimum: 0, maximum: 1_000_000 }),
    withheldIncomeTax: yen,
    entertainmentDining: yen,
  }),
  sole: StrictObject({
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

export function booksYearFactsOf(stored: unknown): BooksYearFacts {
  return (
    mergeBooksYearFacts(BOOKS_YEAR_FACTS_DEFAULT, stored) ??
    BOOKS_YEAR_FACTS_DEFAULT
  );
}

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

export function circled(number: number): string {
  if (number >= 1 && number <= 20)
    return String.fromCodePoint(0x2460 + number - 1);
  if (number >= 21 && number <= 35)
    return String.fromCodePoint(0x3251 + number - 21);
  if (number >= 36 && number <= 50)
    return String.fromCodePoint(0x32b1 + number - 36);
  return `(${number})`;
}

export function percentOf(amount: number, percent: number): number {
  return Math.floor((amount * Math.round(percent * 10)) / 1000);
}

export function sumOf<T>(
  items: readonly T[],
  amount: (item: T) => number,
): number {
  return items.reduce((total, item) => total + amount(item), 0);
}

export function roundDown(amount: number, unit: number): number {
  return Math.floor(amount / unit) * unit;
}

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

export function returnTextBox(
  id: string,
  nameJa: string,
  text: string,
): BooksReturnBox {
  return returnBox(id, nameJa, null, "", { text: text.slice(0, 80) });
}

const ERAS = [
  { nameJa: "令和", first: "2019-05-01", code: "5" },
  { nameJa: "平成", first: "1989-01-08", code: "4" },
  { nameJa: "昭和", first: "1926-12-25", code: "3" },
] as const;

type BooksEraDate = Readonly<{
  nameJa: (typeof ERAS)[number]["nameJa"];
  code: (typeof ERAS)[number]["code"];
  year: number;
  month: number;
  day: number;
}>;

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

export function eraYear(date: string): string {
  const era = booksEraOf(date);
  if (era === undefined)
    throw new RangeError(
      `${date} is before 昭和 (1926-12-25): the forms of the tax office print no era for it`,
    );
  return `${era.nameJa}${era.year}年`;
}

export function eraMonth(date: string): string {
  return `${eraYear(date)}${Number(date.slice(5, 7))}月`;
}

export function eraDate(date: string): string {
  return `${eraMonth(date)}${Number(date.slice(8, 10))}日`;
}

export function eraPeriod(
  year: Readonly<{ firstMonth: string; lastMonth: string }>,
): string {
  return `${eraDate(`${year.firstMonth}-01`)}～${eraDate(ledgerLastDay(year.lastMonth))}`;
}

export function dayOfNextYear(lastMonth: string, monthDay: number): string {
  const year = Number(lastMonth.slice(0, 4)) + 1;
  const month = String(Math.floor(monthDay / 100)).padStart(2, "0");
  const day = String(monthDay % 100).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
