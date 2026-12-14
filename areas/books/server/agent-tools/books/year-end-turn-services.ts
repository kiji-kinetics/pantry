import {
  beginProposalStaging,
  type StageConfigurationDraft,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import {
  BOOKS_DEFERRED_CLASSES,
  booksAssetOptions,
  booksAssetUseYear,
  type BooksAssetOption,
  type BooksAssetsView,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import { JP_ASSET_CLASSES } from "@kiji-kinetics/area-books-contract/ui/tax-depreciation-jp";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";
import {
  booksYearCheckKey,
  type BooksYearCheckItem,
  type BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";
import type { BooksAssetDraft } from "@kiji-kinetics/area-books-contract/server/books-entries";
import {
  ledgerLastDay,
  type LedgerBooksForm,
  type LedgerStatementLine,
  type LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";

import { readAssetReturn } from "../../asset-returns";
import { readBooksAssets } from "../../assets";
import { readCompanyReturn } from "../../company-returns";
import type { BooksResult, BooksScope } from "../../ledger-scope";
import { readConsumptionReturn } from "../../returns";
import { readSoleReturn } from "../../sole-returns";
import { readBooksDates, readBooksYear, readBooksYears } from "../../year-end";
import {
  BooksRequestError,
  type BooksAssetProposeRequest,
  type BooksToolServices,
  type BooksReturnReadView,
  type BooksYearCloseProposeRequest,
  type BooksYearReadRequest,
} from "./services";
import { readBooksAsAdmin, settingsView, valueOf, yen } from "./turn-support";

/**
 * What a turn gets for the tools of the year end (Plan 113, design 6): the
 * read of the Year and the Assets sheets, and the two cards. The shop files
 * its own return: each answer gives the rule, its source and the numbers of
 * the books, and a person decides on a card.
 */
export function booksYearToolServices(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
): Pick<BooksToolServices, "readYear" | "proposeAsset" | "proposeYearClose"> {
  return {
    readYear: withToolContext(turn)(readYearForEmbeddedHarness),
    proposeAsset: withToolContext(turn)(
      (context: SessionToolContext, request: BooksAssetProposeRequest) =>
        proposeAssetForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
    proposeYearClose: withToolContext(turn)(
      (context: SessionToolContext, request: BooksYearCloseProposeRequest) =>
        proposeYearCloseForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
  };
}

/** The value of a read of one business year, or its refusal in words. */
function yearValueOf<T>(result: BooksResult<T>, year: string): T {
  if (!result.ok && result.error.code === "year_not_found")
    throw new BooksRequestError(
      `${year} is not a business year of the books. books_year_read view years lists the years. Nothing changed.`,
    );
  return valueOf(result);
}

/** The year end for the agent, under the admin-only label of the books. */
function readYearForEmbeddedHarness(
  context: SessionToolContext,
  request: BooksYearReadRequest,
): Promise<unknown> {
  return readBooksAsAdmin(
    context,
    "read the year end of the books",
    async (scope) => {
      switch (request.view) {
        case "years":
          return {
            years: valueOf(await readBooksYears(scope)).years.map(yearFacts),
          };
        case "year":
          return yearText(
            yearValueOf(await readBooksYear(scope, request.year), request.year),
          );
        case "assets":
          return assetsText(
            yearValueOf(
              await readBooksAssets(scope, request.year),
              request.year,
            ),
          );
        case "return_consumption":
        case "return_corporate":
        case "return_local":
        case "return_income":
        case "return_assets":
          return returnText(
            yearValueOf(
              await readReturnOf(scope, request.view, request.year),
              request.year,
            ),
          );
        case "dates": {
          const view = valueOf(await readBooksDates(scope, Date.now()));
          return {
            today: view.today,
            dates: view.dates.map((each) => ({
              code: each.code,
              date: each.date,
              ruleKey: each.ruleKey,
            })),
            rules: rulesOf(
              view.dates.map((each) => each.ruleKey),
              view.today,
            ),
          };
        }
      }
    },
    "Nothing was read",
  );
}

/** One return by the view of the tool. */
function readReturnOf(
  scope: BooksScope,
  view: BooksReturnReadView,
  year: string,
): Promise<BooksResult<BooksReturnView>> {
  switch (view) {
    case "return_consumption":
      return readConsumptionReturn(scope, year);
    case "return_corporate":
      return readCompanyReturn(scope, year, "corporate");
    case "return_local":
      return readCompanyReturn(scope, year, "local");
    case "return_income":
      return readSoleReturn(scope, year);
    case "return_assets":
      return readAssetReturn(scope, year);
  }
}

/** A return for the agent: each box that is not 0, with no inputs. */
function returnText(view: BooksReturnView) {
  return {
    year: view.year,
    kind: view.kind,
    state: view.state,
    reason: view.reason,
    totals: view.totals,
    dueDate: view.dueDate,
    forms: view.forms.map((form) => ({
      code: form.code,
      form: `${form.numberJa} ${form.nameJa}`,
      boxes: form.boxes
        .filter(
          (box) =>
            (box.amount !== null && box.amount !== 0) ||
            (box.text ?? "") !== "",
        )
        .map((box) => ({
          box: box.box,
          nameJa: box.nameJa,
          ...(box.amount === null
            ? { text: box.text }
            : { amount: box.amount }),
          ...(box.formula === "" ? {} : { formula: box.formula }),
          ...(box.ruleKey === null ? {} : { ruleKey: box.ruleKey }),
        })),
    })),
  };
}

/** A business year with what keeps it open. */
function yearFacts(year: LedgerYearRead) {
  return {
    year: year.year,
    firstMonth: year.firstMonth,
    lastMonth: year.lastMonth,
    state: year.state,
    ended: year.ended,
    openMonths: year.openMonths,
    waitingDrafts: year.waitingDrafts,
  };
}

/** The lines of a statement that are not zero, each with its two names. */
function statementLines(lines: readonly LedgerStatementLine[]) {
  return lines.flatMap((line) =>
    line.amount === null || line.amount === 0
      ? []
      : [{ name: `${line.nameJa} (${line.nameEn})`, amount: line.amount }],
  );
}

/** The Year sheet with the fields that the agent needs. */
function yearText(view: BooksYearView) {
  return {
    ...yearFacts(view.year),
    netIncome: view.statements.netIncome,
    totalAssets: view.statements.totalAssets,
    balanceSheet: statementLines(view.statements.balanceSheet),
    incomeStatement: statementLines(view.statements.incomeStatement),
    checks: view.checks.map((item) => ({
      check: item.check,
      key: item.key,
      blocking: item.blocking,
      account: item.accountCode,
      amount: item.amount,
      limit: item.limit,
      incomeEffect: item.incomeEffect,
      ruleKey: item.ruleKey,
      ...(item.entryIds.length === 0 ? {} : { entryIds: item.entryIds }),
    })),
    rules: rulesOf(
      view.checks.map((item) => item.ruleKey),
      ledgerLastDay(view.year.lastMonth),
    ),
    files:
      "For a company, the e-Tax CSV files of this year (the statements, HOT010, and the account details) download on the Books page, and the person loads them into e-Taxソフト; you send no file.",
  };
}

/**
 * The rows of the rule table that the keys name, each with its value and
 * its source: the row that holds on `date`, else the last row of the key.
 */
function rulesOf(keys: readonly (string | null)[], date: string) {
  return [...new Set(keys)].flatMap((key) => {
    if (key === null) return [];
    const row =
      taxRuleOn(JP_TAX_RULES_2026, key, date) ??
      JP_TAX_RULES_2026.findLast((each) => each.key === key);
    return row === undefined
      ? []
      : [
          {
            key,
            name: `${row.nameJa} (${row.nameEn})`,
            value: row.value,
            unit: row.unit,
            validFrom: row.validFrom,
            validUntil: row.validUntil,
            status: row.status,
            sources: row.sources.map((each) => `${each.cite} ${each.url}`),
          },
        ];
  });
}

/** The classes that an asset of a shop of this form can take, in words. */
function assetClasses(form: LedgerBooksForm) {
  return [
    ...JP_ASSET_CLASSES.map((each) => ({
      code: each.code,
      name: each.nameEn,
      lifeYears: each.years,
    })),
    ...BOOKS_DEFERRED_CLASSES.filter((each) =>
      each.forms.some((allowed) => allowed === form),
    ).map((each) => ({
      code: each.code,
      name: `${each.nameEn} (${each.nameJa})`,
      lifeYears: null,
    })),
  ];
}

/** The Assets sheet with the fields that the agent needs. */
function assetsText(view: BooksAssetsView) {
  return {
    year: view.year,
    assets: view.assets.map((asset) => ({
      name: asset.name,
      classCode: asset.classCode,
      rule: asset.rule,
      cost: asset.cost,
      inUseOn: asset.inUseOn,
      state: asset.state,
      limit: asset.writeOff?.limit ?? null,
      posted: asset.writeOff?.posted ?? null,
      closingBookValue: asset.writeOff?.closingBookValue ?? null,
    })),
    purchases: view.purchases.map((purchase) => ({
      entryId: purchase.entryId,
      bookDate: purchase.bookDate,
      memo: purchase.memo,
      account: purchase.accountCode,
      amount: purchase.amount,
    })),
    smallAssets:
      view.smallAssetLimit === null
        ? null
        : {
            used: view.smallAssetTotal,
            limit: view.smallAssetLimit,
            room: Math.max(0, view.smallAssetLimit - view.smallAssetTotal),
          },
    classes: assetClasses(view.form),
  };
}

/** The rules that the law allows for an asset, each with its first year. */
function choicesInWords(options: readonly BooksAssetOption[]): string {
  return options
    .map((each) =>
      each.terms === null
        ? `${each.rule} (the cost of ${yen(each.firstYear)} stays an expense of the year; it needs no asset)`
        : `${each.rule} (${yen(each.firstYear)} in the first year)`,
    )
    .join("; ");
}

/**
 * A new fixed asset on a card, for an admin or the owner who asked. The
 * rule is checked first as the confirmation checks it: against the ways
 * that the law allows for this asset in the business year of its first use,
 * with the room of the small-company rule that the books have now.
 */
async function proposeAssetForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: BooksAssetProposeRequest,
): Promise<unknown> {
  const act = "add a fixed asset to the books";
  const { books, accounts } = await settingsView(context, act);
  const from = request.fromAccountCode;
  if (from !== undefined && !accounts.some((each) => each.code === from))
    throw new BooksRequestError(
      `The chart of the books has no account ${from}. Give fromAccountCode as ledger_read view overview gives it, or null. Nothing changed.`,
    );
  const year = booksAssetUseYear(books, request.inUseOn);
  const sheet = await readBooksAsAdmin(context, act, async (scope) =>
    yearValueOf(await readBooksAssets(scope, year.year), year.year),
  );
  const classes = assetClasses(books.form);
  const className = classes.find(
    (each) => each.code === request.classCode,
  )?.name;
  const options = booksAssetOptions({
    form: books.form,
    classCode: request.classCode,
    cost: request.cost,
    acquiredOn: request.acquiredOn,
    inUseOn: request.inUseOn,
    year,
    smallAssetTotal: sheet.smallAssetTotal,
  });
  if (className === undefined || options.length === 0)
    throw new BooksRequestError(
      `The books have no asset class ${request.classCode} for this shop. classCode is one of: ${classes.map((each) => each.code).join(", ")}. books_year_read view assets gives the name and the useful life of each class. Nothing changed.`,
    );
  const chosen = options.find((each) => each.rule === request.rule);
  if (chosen === undefined || chosen.terms === null)
    throw new BooksRequestError(
      `The law does not allow the rule ${request.rule} for this asset: ${className}, cost ${yen(request.cost)}, in use from ${request.inUseOn} in the business year ${year.year}. ` +
        `The allowed rules, with the write-off of the first year, the largest first: ${choicesInWords(options)}. ` +
        "Show the person these rules with their amounts; the person chooses. Nothing changed.",
    );
  const asset: BooksAssetDraft = {
    request,
    className,
    year: year.year,
    firstYear: chosen.firstYear,
    choices: options
      .slice(0, 6)
      .map((each) => ({ rule: each.rule, firstYear: each.firstYear })),
  };
  const staging = await beginProposalStaging(context, "Books fixed asset", {
    portalChat: true,
  });
  return stageConfigurationDraft(staging, { family: "books_asset", asset }, {});
}

/** What a person does about a blocking item of a step of the close. */
const STEP_WORDS: Readonly<
  Partial<Record<BooksYearCheckItem["check"], string>>
> = {
  months_open:
    "close each open month on the Close sheet, or with books_month_close",
  drafts_waiting:
    "a person confirms each row that waits on the Books page, or sets it aside",
  write_off_unposted:
    "the close of the last month of the year posts the write-off",
};

function itemKeys(items: readonly BooksYearCheckItem[]): string {
  return items.map(booksYearCheckKey).join(", ");
}

/**
 * The close of a business year on a card, for an admin or the owner who
 * asked. The checks run first: a blocking item, or an item that the person
 * did not accept, stages no card. The card carries the two figures that
 * this read gave; the confirmation sends them as the proof, so books that
 * changed since close nothing.
 */
async function proposeYearCloseForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: BooksYearCloseProposeRequest,
): Promise<unknown> {
  const view = await readBooksAsAdmin(
    context,
    "close a business year of the books",
    async (scope) =>
      yearValueOf(await readBooksYear(scope, request.year), request.year),
  );
  const { year, statements, checks } = view;
  if (year.state === "closed")
    throw new BooksRequestError(
      `The business year ${year.year} is closed already. Nothing changed. Tell the person.`,
    );
  if (!year.ended)
    throw new BooksRequestError(
      `The business year ${year.year} has not ended: its last month is ${year.lastMonth}. Nothing changed. Tell the person.`,
    );
  const blocking = checks.filter((item) => item.blocking);
  if (blocking.length > 0) {
    const steps = [
      ...new Set(blocking.flatMap((item) => STEP_WORDS[item.check] ?? [])),
    ];
    throw new BooksRequestError(
      `The business year ${year.year} cannot close yet: ${blocking.length} item(s) block the close: ${itemKeys(blocking)}. ` +
        (steps.length === 0 ? "" : `First: ${steps.join("; ")}. `) +
        "books_year_read view year gives each item. Nothing changed. Tell the person what to do first.",
    );
  }
  const accepted = new Set(request.accepted);
  const open = checks.filter((item) => !accepted.has(booksYearCheckKey(item)));
  if (open.length > 0)
    throw new BooksRequestError(
      `The business year ${year.year} has ${open.length} item(s) that the person did not accept: ${itemKeys(open)}. ` +
        "Show the person each item with its rule, its source and its amounts (books_year_read view year); the person decides. When the person accepts them, call again with each of them in accepted. Nothing changed.",
    );
  const staging = await beginProposalStaging(context, "Books year close", {
    portalChat: true,
  });
  return stageConfigurationDraft(
    staging,
    {
      family: "books_year_close",
      close: {
        year: year.year,
        lastMonth: year.lastMonth,
        netIncome: statements.netIncome,
        totalAssets: statements.totalAssets,
        // Only the items of the checks: a key of no item is not on the card.
        accepted: checks.map(booksYearCheckKey),
      },
    },
    {},
  );
}
