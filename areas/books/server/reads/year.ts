import type { BooksMonthCloseCheckCode } from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  BOOKS_PURCHASE_USES,
  type BooksYearFacts,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_DAY,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

import { readMonthClose } from "../month-close";
import { readBooksYearFacts } from "../returns";
import { bindBooksYear } from "../year-books";
import { readBooksYearFiles } from "../year-files";
import {
  BOOKS_CODE,
  BOOKS_MONTH,
  BOOKS_YEAR_INPUT,
  booksRefusal,
  booksScopeOf,
  YEN,
} from "./scope";

/** What each check of a month close asks, in the order of the Close sheet. */
const ASKS: Readonly<Record<BooksMonthCloseCheckCode, string>> = {
  earlier: "Each earlier month is closed.",
  opening: "The books have their opening entry.",
  days: "Each day with sales has a day close.",
  day_entries: "Each closed day has its entry. A missing one posts now.",
  nothing_waits: "No entry of the month waits for a person.",
  sub_accounts: "Each balance names its sub-account.",
  drawer: "The cash in the register equals the float of the last day close.",
  safe: "The cash in the safe equals the count of an administrator.",
  bank: "The bank account equals the closing balance of its statement.",
  cards: "The card equals its statement on its closing day.",
};
const CHECKS = 60;
const DAYS = 31;
const POSTS = 40;

/** The checks that a month passes before it closes. */
export const booksMonthChecksRead = defineRead({
  id: "books_month_checks.read",
  title: { en: "Checks of a month close", ja: "月次締めの確認" },
  description:
    "Read if one month of the books can close, and what is missing. Each check says what it asks and its state: ok, fail (it stops the close) or todo (nobody checked it yet, and it does not stop the close). dates and count name the days or entries that miss; books is the balance in the books and expected is the figure that it must equal, in yen. willPost is what the close would post. The read closes nothing and posts nothing: to close the month, use books_month_close.",
  words: {
    en: "can we close the month, what is missing for the month close, why does the month not close, days without a day close, checks before closing, bank does not match, safe count, month end checklist",
    ja: "月を締められますか、月次締めで足りないもの、なぜ締められませんか、締めていない日、締める前の確認、銀行残高が合わない、金庫の現金、月末のチェックリスト",
  },
  role: "admin",
  readers: "page_roles",
  input: Type.Object({ month: BOOKS_MONTH }, { additionalProperties: false }),
  subject: ({ month }) => ({ type: "books_month", id: month }),
  view: Type.Object({
    month: BOOKS_MONTH,
    state: oneOf(["not_ended", "open", "closing", "closed"]),
    /** The first day on which the month can close. */
    closesFrom: ISO_DAY,
    closedAt: orNull(ISO_TIME),
    checks: Type.Object(
      boundedList(
        "items",
        Type.Object({
          check: CODE_WORD,
          asks: writtenText("pantry", 120),
          state: oneOf(["ok", "fail", "todo"]),
          ...boundedList("dates", ISO_DAY, DAYS),
          month: orNull(BOOKS_MONTH),
          count: orNull(Type.Integer()),
          books: orNull(YEN),
          expected: orNull(YEN),
          /** The bank account or the card of the check. */
          account: orNull(writtenText("member", 80)),
          accountCode: orNull(BOOKS_CODE),
        }),
        CHECKS,
      ),
    ),
    willPost: Type.Object(
      boundedList(
        "items",
        Type.Object({
          kind: CODE_WORD,
          bookDate: ISO_DAY,
          memo: writtenText("member", 200),
          amount: orNull(YEN),
        }),
        POSTS,
      ),
    ),
  }),
  run: async (context: ReadContext<Env>, { month }) => {
    const close = await readMonthClose(booksScopeOf(context), {
      month,
      now: context.now,
    });
    if (!close.ok) return booksRefusal(close.error);
    const { state, closesFrom, closedAt, checks, posts } = close.value;
    return {
      kind: "found",
      view: {
        month,
        state,
        closesFrom,
        closedAt: closedAt === null ? null : isoTime(Date.parse(closedAt)),
        checks: {
          items: checks.map(({ code, account, ...check }) => ({
            ...check,
            check: code,
            asks: ASKS[code],
            dates: [...check.dates],
            more: check.dates.length > DAYS,
            account: account?.nameJa ?? null,
            accountCode: account?.subAccountCode ?? check.accountCode,
          })),
          more: checks.length > CHECKS,
        },
        willPost: {
          items: posts.map((post) => ({ ...post })),
          more: posts.length > POSTS,
        },
      },
    };
  },
});

/** The most entries that the sums of one read add up, for each of its parts. */
const YEAR_ENTRIES = 20_000;
const FILES = 12;
const COLUMNS = 40;

/** The files of a business year for the tax office, without their content. */
export const booksYearFilesRead = defineRead({
  id: "books_year_files.read",
  title: { en: "Tax files of a year", ja: "e-Taxの提出ファイル" },
  description:
    "Read which e-Tax files one business year of the books gives: the form, the version, the file name and the number of records of each one. complete names the columns that a person types in the e-Tax software, because the books do not hold them; replaced names the characters that the file cannot hold. typed are the forms that a person types in full. A year that is still open can change its files. A sole proprietor has no such file. The read does not give the files: a person downloads them on the Books page.",
  words: {
    en: "files for the tax office, e-Tax files, CSV for the tax return, which forms must we type, financial statement file, account details file, download the year files, are the tax files ready",
    ja: "税務署に出すファイル、e-Taxのファイル、申告用のCSV、財務諸表のファイル、勘定科目内訳書、手で入力する様式、年度のファイル、提出データは準備できていますか",
  },
  role: "admin",
  readers: "page_roles",
  input: BOOKS_YEAR_INPUT,
  subject: ({ year }) => ({ type: "books_year", id: year }),
  view: Type.Object({
    year: BOOKS_MONTH,
    form: oneOf(["company", "sole_proprietor"]),
    state: oneOf(["open", "closed"]),
    files: Type.Object(
      boundedList(
        "items",
        Type.Object({
          key: CODE_WORD,
          form: CODE_WORD,
          version: CODE_WORD,
          title: writtenText("pantry", 120),
          fileName: CODE_WORD,
          records: Type.Integer(),
          complete: Type.Array(writtenText("pantry", 120), {
            maxItems: COLUMNS,
          }),
          replaced: Type.Array(writtenText("member", 8), {
            maxItems: COLUMNS,
          }),
          more: Type.Boolean(),
        }),
        FILES,
      ),
    ),
    typed: Type.Object(
      boundedList(
        "items",
        Type.Object({ form: CODE_WORD, title: writtenText("pantry", 120) }),
        FILES,
      ),
    ),
  }),
  run: async (context: ReadContext<Env>, { year }) => {
    const read = await readBooksYearFiles(
      booksScopeOf(context),
      year,
      YEAR_ENTRIES,
    );
    if (!read.ok) return booksRefusal(read.error);
    const { form, state, files, typed } = read.value;
    return {
      kind: "found",
      view: {
        year,
        form,
        state,
        files: {
          items: files.map((file) => ({
            key: file.key,
            form: file.formId,
            version: file.version,
            title: file.title,
            fileName: file.fileName,
            records: file.records,
            complete: [...file.complete],
            replaced: [...file.replaced],
            more: false,
          })),
          more: files.length > FILES,
        },
        typed: {
          items: typed.map(({ formId, title }) => ({ form: formId, title })),
          more: typed.length > FILES,
        },
      },
    };
  },
});

const CLASS = Type.Integer({ minimum: 1, maximum: 6 });
const CLASSES = 20;
const USES = 60;

/** The facts of a year that a person typed for the returns. */
export const booksYearFactsRead = defineRead({
  id: "books_year_facts.read",
  title: { en: "Facts for the tax returns", ja: "申告に使う入力内容" },
  description:
    "Read the facts of one business year that the tax returns use and that the books do not hold: interim taxes, bad debts, the sales of the base period, the business classes of the simplified method, the number of staff, and how the return goes in. savedAt null means that nobody saved facts, so each value is a default and not an answer of the shop. Amounts are in yen. company is there only for a company, and soleProprietor only for a sole proprietor. For the returns themselves, call books_year_read with a return view.",
  words: {
    en: "facts for the tax return, what did we enter for the tax return, interim tax paid, bad debts of the year, base period sales, staff count for the tax, simplified tax class, dining with guests, small invoice issuer, question about the invoice registration, number of employees",
    ja: "申告に使う情報、申告のために入力した内容、中間納付額、貸倒れ、基準期間の課税売上高、従業員数、簡易課税の事業区分、接待飲食費、源泉所得税、2割特例の質問、入力した従業員数",
  },
  role: "admin",
  readers: "page_roles",
  input: BOOKS_YEAR_INPUT,
  subject: ({ year }) => ({ type: "books_year", id: year }),
  view: Type.Object({
    year: BOOKS_MONTH,
    form: oneOf(["company", "sole_proprietor"]),
    savedAt: orNull(ISO_TIME),
    consumptionTax: Type.Object({
      interimNational: YEN,
      interimLocal: YEN,
      badDebtsReduced: YEN,
      badDebtsStandard: YEN,
      badDebtRecoveriesReduced: YEN,
      badDebtRecoveriesStandard: YEN,
      baseSales: orNull(YEN),
      smallIssuer: oneOf(["unknown", "yes", "no"]),
      classReduced: CLASS,
      classStandard: CLASS,
      classes: Type.Object(
        boundedList(
          "items",
          Type.Object({ subAccountCode: BOOKS_CODE, businessClass: CLASS }),
          CLASSES,
        ),
      ),
      purchaseUses: Type.Object(
        boundedList(
          "items",
          Type.Object({
            accountCode: BOOKS_CODE,
            use: oneOf(BOOKS_PURCHASE_USES),
          }),
          USES,
        ),
      ),
    }),
    company: orNull(
      Type.Object({
        interimCorporate: YEN,
        interimLocalCorporate: YEN,
        interimDefence: YEN,
        interimInhabitant: YEN,
        interimPerCapita: YEN,
        interimEnterprise: YEN,
        interimSpecialBusiness: YEN,
        staffCount: Type.Integer(),
        withheldIncomeTax: YEN,
        entertainmentDining: YEN,
      }),
    ),
    soleProprietor: orNull(
      Type.Object({
        route: oneOf(["e_filing", "e_filing_digital_books", "paper"]),
      }),
    ),
  }),
  run: async (context: ReadContext<Env>, { year }) => {
    const scope = booksScopeOf(context);
    // The page asks only for a year of the books. The facts have defaults for
    // each year, so the read looks for the year first.
    const bound = await bindBooksYear(scope, year);
    if (!bound.ok) return booksRefusal(bound.error);
    const read = await readBooksYearFacts(scope, year);
    if (!read.ok) return booksRefusal(read.error);
    const { facts, updatedAt } = read.value;
    const { form } = bound.value.state.books;
    return {
      kind: "found",
      view: {
        year,
        form,
        savedAt: isoTimeOrNull(updatedAt),
        consumptionTax: consumptionOf(facts.consumption),
        company: form === "company" ? { ...facts.corporate } : null,
        soleProprietor: form === "company" ? null : { ...facts.sole },
      },
    };
  },
});

function consumptionOf({
  simplifiedClassReduced,
  simplifiedClassStandard,
  simplifiedClassBySubAccount,
  purchaseUseByAccount,
  ...facts
}: BooksYearFacts["consumption"]) {
  return {
    ...facts,
    classReduced: simplifiedClassReduced,
    classStandard: simplifiedClassStandard,
    classes: { items: [...simplifiedClassBySubAccount], more: false },
    purchaseUses: {
      items: [...purchaseUseByAccount],
      more: purchaseUseByAccount.length > USES,
    },
  };
}
