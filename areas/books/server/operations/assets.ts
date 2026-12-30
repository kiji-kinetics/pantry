import {
  BOOKS_ASSET_RULES,
  BOOKS_DEFERRED_CLASSES,
  booksAssetOptions,
  booksAssetUseYear,
  parseBooksAssetRequest,
  type BooksAssetOption,
  type BooksAssetRequest,
  type BooksAssetRule,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import { JP_ASSET_CLASSES } from "@kiji-kinetics/area-books-contract/ui/tax-depreciation-jp";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  addBooksAsset,
  postYearWriteOff,
  readBooksAssets,
  retireBooksAsset,
} from "../assets";
import {
  AMOUNT,
  BOOKS_REFUSALS,
  BOOKS_ROLES,
  BOOK_CODE,
  BOOK_DATE,
  BOOK_MONTH,
  ENTRIES_POST_STEP,
  ENTRY_ID,
  JOURNAL_FACTS,
  JOURNAL_TEXT,
  afterChange,
  beforeChange,
  booksScope,
  cardBooks,
  fact,
  ledgerKey,
  setUpBooksOf,
  writtenFact,
  yen,
  type BooksRefused,
  type BooksStep,
  type SetUpBooks,
} from "./parts";

/**
 * The fixed assets of the books (Plan 113, BKS-01), as operations (FND-12):
 * a new asset with the write-off rule that the person chose, the end of the
 * use of an asset, and the write-off of a business year that has ended.
 */

type Step = OperationCardContext<Env>;

const ASSET_ID = Type.String({ pattern: "^ast_[0-9a-f]{32}$" });

/** The rules that add an asset; `expense` adds none. */
const ASSET_RULES = BOOKS_ASSET_RULES.filter(
  (rule): rule is Exclude<BooksAssetRule, "expense"> => rule !== "expense",
);

const RULE_WORDS: Readonly<Record<BooksAssetRule, Words>> = {
  expense: { en: "An expense of the year", ja: "その年の費用" },
  small_company: {
    en: "The whole cost in the year of first use (少額減価償却資産)",
    ja: "少額減価償却資産（使い始めた年に全額）",
  },
  three_year: {
    en: "Three equal years (一括償却資産)",
    ja: "一括償却資産（3年均等）",
  },
  declining_balance: { en: "Declining balance (定率法)", ja: "定率法" },
  straight_line: { en: "Straight line (定額法)", ja: "定額法" },
  deferred: { en: "A deferred asset (繰延資産)", ja: "繰延資産" },
};

const TEXT = {
  asset: { en: "Asset", ja: "資産" },
  class: { en: "Class", ja: "種類" },
  cost: { en: "Cost", ja: "取得価額" },
  inUse: { en: "In use from", ja: "事業供用日" },
  rule: { en: "Write-off rule", ja: "償却方法" },
  firstYear: { en: "Write-off of the first year", ja: "初年度の償却額" },
  from: { en: "Cost moves from", ja: "振替元の科目" },
  retired: { en: "Out of use on", ja: "除却日" },
  loss: {
    en: "The rest of its value",
    ja: "残りの帳簿価額",
  },
  lossGoes: {
    en: "A loss of the year (固定資産除却損)",
    ja: "固定資産除却損に記帳",
  },
  year: { en: "Business year", ja: "事業年度" },
  chosen: {
    en: "Assets with a chosen amount under the limit",
    ja: "限度額より少ない金額を選んだ資産",
  },
} as const satisfies Readonly<Record<string, Words>>;

const addInput = Type.Object(
  {
    name: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
    classCode: BOOK_CODE,
    rule: oneOf(ASSET_RULES),
    cost: AMOUNT,
    acquiredOn: BOOK_DATE,
    inUseOn: BOOK_DATE,
    sourceEntryId: orNull(ENTRY_ID),
    fromAccountCode: orNull(BOOK_CODE),
  },
  { additionalProperties: false },
);

type AddInput = Static<typeof addInput>;

/** The request of the Assets sheet from the input: a null field is absent there. */
function assetRequest(input: AddInput): BooksAssetRequest {
  return {
    name: input.name.trim(),
    classCode: input.classCode,
    rule: input.rule,
    cost: input.cost,
    acquiredOn: input.acquiredOn,
    inUseOn: input.inUseOn,
    ...(input.sourceEntryId === null
      ? {}
      : { sourceEntryId: input.sourceEntryId }),
    ...(input.fromAccountCode === null
      ? {}
      : { fromAccountCode: input.fromAccountCode }),
  };
}

/** The classes that an asset of a shop of this form can take. */
function classWords(books: SetUpBooks, classCode: string): Words | null {
  const listed = JP_ASSET_CLASSES.find((each) => each.code === classCode);
  if (listed !== undefined) return { en: listed.nameEn, ja: listed.nameJa };
  const deferred = BOOKS_DEFERRED_CLASSES.find(
    (each) =>
      each.code === classCode &&
      each.forms.some((form) => form === books.books.form),
  );
  return deferred === undefined
    ? null
    : { en: deferred.nameEn, ja: deferred.nameJa };
}

/** The rules that the law allows for an asset, each with its first year. */
function allowedRules(
  books: SetUpBooks,
  options: readonly BooksAssetOption[],
): string[] {
  return options
    .slice(0, 6)
    .map((each) =>
      each.terms === null
        ? `${each.rule}: the cost of ${yen(books, each.firstYear)} stays an expense of the year; it needs no asset`
        : `${each.rule}: ${yen(books, each.firstYear)} in the first year`,
    );
}

/**
 * The rule of a new asset as the books choose it today: the class, the
 * business year of first use and the write-off of the first year, or the
 * refusal of today. Null: the books gave no answer.
 */
async function chosenRule(
  step: BooksStep,
  books: SetUpBooks,
  input: AddInput,
): Promise<
  | Readonly<{
      className: Words;
      year: string;
      firstYear: number;
      /** Each other rule that the law allows, with its first year. */
      others: readonly Readonly<{ rule: BooksAssetRule; firstYear: number }>[];
    }>
  | BooksRefused
  | null
> {
  if (
    input.fromAccountCode !== null &&
    !books.accounts.some((each) => each.code === input.fromAccountCode)
  )
    return refused("account_unknown");
  const className = classWords(books, input.classCode);
  const year = booksAssetUseYear(books.books, input.inUseOn);
  const sheet = await readBooksAssets(booksScope(step), year.year);
  if (!sheet.ok) {
    const failed = beforeChange(sheet.error);
    return failed.kind === "unavailable" ? null : failed;
  }
  const options = booksAssetOptions({
    form: books.books.form,
    classCode: input.classCode,
    cost: input.cost,
    acquiredOn: input.acquiredOn,
    inUseOn: input.inUseOn,
    year,
    smallAssetTotal: sheet.value.smallAssetTotal,
  });
  if (className === null || options.length === 0)
    return refused("books_asset_class_unknown", {
      classes: [
        ...JP_ASSET_CLASSES.map((each) => each.code),
        ...BOOKS_DEFERRED_CLASSES.filter((each) =>
          each.forms.some((form) => form === books.books.form),
        ).map((each) => each.code),
      ].slice(0, 80),
    });
  const chosen = options.find((each) => each.rule === input.rule);
  if (chosen === undefined || chosen.terms === null)
    return refused("books_asset_rule_invalid", {
      allowed: allowedRules(books, options),
    });
  return {
    className,
    year: year.year,
    firstYear: chosen.firstYear,
    others: options
      .filter((each) => each.rule !== input.rule)
      .slice(0, 5)
      .map((each) => ({ rule: each.rule, firstYear: each.firstYear })),
  };
}

const assetOutcome = Type.Object(
  { assetId: ASSET_ID, acquiredOn: BOOK_DATE },
  { additionalProperties: false },
);

export const booksAssetAdd = defineOperation({
  id: "books_asset.add",
  title: { en: "Add a fixed asset", ja: "固定資産を追加" },
  description:
    "Add a fixed asset of the books from a purchase, such as an oven, the shop fit-out or a founding cost, as Add an asset on the Assets sheet of the Books page. " +
    "Give name, classCode (a class of books_year_read view assets, such as tool_computer; deferred_founding or deferred_opening for founding and opening costs), cost (yen, as the books hold the purchase), acquiredOn and inUseOn (YYYY-MM-DD: the day that the shop got the asset, and the first day of its use), sourceEntryId (the entry that bought it: from the purchases of view assets, or from an asset_limits item of view year; else null) and fromAccountCode (the account that the entry debited when it is not an asset account, such as supplies; the step then moves the cost with one entry; else null). " +
    "Give rule: small_company (the whole cost in the year of first use), three_year (three equal years), declining_balance, straight_line, or deferred for a founding or an opening cost. The law allows only some rules for one asset: a rule outside them is refused with the allowed rules and the write-off of the first year of each. Show the person each allowed rule with its yen effect, the largest write-off first; the person chooses, and a slower rule that the person chose stays. A cost under the expense limit needs no asset: it stays an expense of the year.",
  input: addInput,
  outcome: assetOutcome,
  check: (input) =>
    parseBooksAssetRequest(assetRequest(input)).ok
      ? null
      : "books_request_invalid",
  refusals: BOOKS_REFUSALS,
  subject: (_input, outcome) => ({
    type: "books_asset",
    id: outcome?.assetId ?? null,
  }),
  authority: {
    capability: CAPABILITY_KEYS.booksSettingsChange,
    ...BOOKS_ROLES,
  },
  // The name of the asset is text of a person.
  content: { ...JOURNAL_TEXT, scope: "books:settings" },
  // The asset and its rule stay: the write-off of each year follows from them.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "books_year_read",
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const chosen = await chosenRule(context, books, input);
    if (chosen === null) throw new Error("The books gave no assets");
    if ("kind" in chosen) return chosen;
    const from =
      input.fromAccountCode === null
        ? undefined
        : books.accounts.find((each) => each.code === input.fromAccountCode);
    return {
      kind: "card",
      facts: [
        writtenFact(TEXT.asset, input.name),
        fact(TEXT.class, chosen.className),
        fact(TEXT.cost, yen(books, input.cost)),
        fact(TEXT.inUse, input.inUseOn),
        fact(TEXT.rule, RULE_WORDS[input.rule]),
        fact(TEXT.firstYear, {
          en: `${yen(books, chosen.firstYear)} in the business year ${chosen.year}`,
          ja: `${chosen.year}からの事業年度に${yen(books, chosen.firstYear)}`,
        }),
        ...(from === undefined
          ? []
          : [fact(TEXT.from, { en: from.nameEn, ja: from.nameJa })]),
        // The other ways of the law, so that the person sees the choice.
        ...chosen.others.map((each) =>
          fact(
            {
              en: `Other rule: ${RULE_WORDS[each.rule].en}`,
              ja: `ほかの方法: ${RULE_WORDS[each.rule].ja}`,
            },
            {
              en: `${yen(books, each.firstYear)} in the first year`,
              ja: `初年度に${yen(books, each.firstYear)}`,
            },
          ),
        ),
      ],
    };
  },
  say: {
    en: () =>
      "The asset is in the books. The close of the last month of each year posts its write-off.",
    ja: () =>
      "固定資産を登録しました。各年度の最後の月の締めで、償却費を記帳します。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof assetOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    // The refusal of a rule names the rules that the law allows.
    const chosen = await chosenRule(context, books, input);
    if (chosen === null) return { kind: "unavailable" };
    if ("kind" in chosen) return chosen;
    const added = await addBooksAsset(booksScope(context), {
      userId: context.actor.member.userId,
      requestKey: await ledgerKey(context.key),
      request: assetRequest(input),
    });
    if (!added.ok) return afterChange(added.error);
    return {
      kind: "done",
      outcome: {
        assetId: added.value.assetId,
        acquiredOn: added.value.acquiredOn,
      },
    };
  },
});

const retireInput = Type.Object(
  { assetId: ASSET_ID, date: BOOK_DATE },
  { additionalProperties: false },
);

const retireOutcome = Type.Object(
  {
    assetId: ASSET_ID,
    retiredOn: BOOK_DATE,
    /** The entry of the loss; null when the asset had no value left. */
    entryId: orNull(ENTRY_ID),
  },
  { additionalProperties: false },
);

export const booksAssetRetire = defineOperation({
  id: "books_asset.retire",
  title: { en: "Take an asset out of use", ja: "固定資産を除却" },
  description:
    "Take a fixed asset of the books out of use on a date, as Retire on the Assets sheet of the Books page: the rest of its value goes to 固定資産除却損, a loss of the year, and the asset gets no later write-off. Give assetId from books_year_read view assets and date as YYYY-MM-DD, the day that the asset left the shop. An asset that is retired stays retired.",
  input: retireInput,
  outcome: retireOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ assetId }) => ({ type: "books_asset", id: assetId }),
  authority: {
    capability: CAPABILITY_KEYS.booksSettingsChange,
    ...BOOKS_ROLES,
  },
  // An id and a date: the input holds no text.
  content: { ...JOURNAL_FACTS, scope: "books:settings" },
  // The entry of the loss stays in the journal, and no step puts the asset
  // back in use.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "books_year_read",
  card: async (
    context: Step,
    { assetId, date },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const year = booksAssetUseYear(books.books, date);
    const sheet = await readBooksAssets(booksScope(context), year.year);
    if (!sheet.ok) {
      const failed = beforeChange(sheet.error);
      if (failed.kind === "unavailable")
        throw new Error("The books gave no assets");
      return failed;
    }
    const asset = sheet.value.assets.find((each) => each.assetId === assetId);
    if (asset === undefined) return refused("books_request_invalid");
    if (asset.state === "retired") return refused("fixed_asset_retired");
    return {
      kind: "card",
      facts: [
        writtenFact(TEXT.asset, asset.name),
        fact(TEXT.cost, yen(books, asset.cost)),
        fact(TEXT.retired, date),
        fact(TEXT.loss, TEXT.lossGoes),
      ],
    };
  },
  say: {
    en: ({ retiredOn }) =>
      `The asset is out of use from ${retiredOn}. The rest of its value is a loss of the year.`,
    ja: ({ retiredOn }) =>
      `${retiredOn}に固定資産を除却しました。残りの帳簿価額は除却損として記帳しました。`,
  },
  run: async (
    context: OperationContext<Env>,
    { assetId, date },
  ): Promise<OperationRun<Static<typeof retireOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const retired = await retireBooksAsset(booksScope(context), {
      userId: context.actor.member.userId,
      assetId,
      date,
    });
    if (!retired.ok) return afterChange(retired.error);
    return {
      kind: "done",
      outcome: {
        assetId: retired.value.assetId,
        retiredOn: retired.value.retiredOn ?? date,
        entryId: retired.value.retireEntryId,
      },
    };
  },
});

const COUNT = Type.Integer({ minimum: 0 });

const writeOffOutcome = Type.Object(
  { year: BOOK_MONTH, posted: COUNT, inBooks: COUNT },
  { additionalProperties: false },
);

const writeOffInput = Type.Object(
  {
    year: BOOK_MONTH,
    // An amount under the limit of an asset, for a rule that lets the shop
    // choose. Null: each asset takes its limit.
    amounts: orNull(
      Type.Array(
        Type.Object(
          { assetId: ASSET_ID, amount: Type.Integer({ minimum: 0 }) },
          { additionalProperties: false },
        ),
        { maxItems: 500 },
      ),
    ),
  },
  { additionalProperties: false },
);

export const yearWriteOffPost = defineOperation({
  id: "year_write_off.post",
  title: {
    en: "Post the write-off of a business year",
    ja: "事業年度の減価償却費を記帳",
  },
  description:
    "Post the write-off (減価償却費) of a business year that has ended to the books, as Post the write-off on the Assets sheet of the Books page: one entry for each asset in use, at the limit of its rule. Give year as its first month, YYYY-MM, such as 2026-04. Give amounts null: each asset then takes its limit. Only when the person chose less for an asset whose rule lets the shop choose (a founding or an opening cost), give amounts with the assetId and the amount in yen of each such asset. An asset in the books already does not post again. The close of the last month of the year posts the write-off too. books_year_read view assets shows the limit and the posted write-off of each asset.",
  input: writeOffInput,
  outcome: writeOffOutcome,
  ...ENTRIES_POST_STEP,
  subject: ({ year }) => ({ type: "books_year", id: year }),
  authority: {
    capability: CAPABILITY_KEYS.booksEntryPost,
    ...BOOKS_ROLES,
  },
  readBack: "books_year_read",
  card: async (
    context: Step,
    { year, amounts },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    return {
      kind: "card",
      facts: [
        fact(TEXT.year, year),
        ...(amounts === null
          ? []
          : [fact(TEXT.chosen, String(amounts.length))]),
      ],
    };
  },
  say: {
    en: ({ year, posted, inBooks }) =>
      `${String(posted)} write-off entries of the business year ${year} posted, and ${String(inBooks)} were in the books already.`,
    ja: ({ year, posted, inBooks }) =>
      `${year}からの事業年度の減価償却費を${String(posted)}件記帳しました。${String(inBooks)}件はすでに帳簿にあります。`,
  },
  run: async (
    context: OperationContext<Env>,
    { year, amounts },
  ): Promise<
    OperationRun<Static<typeof writeOffOutcome>, BooksRefusalCode>
  > => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postYearWriteOff(booksScope(context), {
      userId: context.actor.member.userId,
      year,
      ...(amounts === null ? {} : { amounts }),
    });
    return posted.ok
      ? { kind: "done", outcome: posted.value }
      : afterChange(posted.error);
  },
});
