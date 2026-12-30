import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import {
  BOOKS_DEFERRED_CLASSES,
  type BooksAssetsView,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import { JP_ASSET_CLASSES } from "@kiji-kinetics/area-books-contract/ui/tax-depreciation-jp";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";
import { type BooksYearView } from "@kiji-kinetics/area-books-contract/ui/year-end";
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
  type BooksToolServices,
  type BooksReturnReadView,
  type BooksYearReadRequest,
} from "./services";
import { readBooksAsAdmin, valueOf } from "./turn-support";

/**
 * What a turn gets for the tools of the year end (Plan 113, design 6): the
 * read of the Year and the Assets sheets, and the two cards. The shop files
 * its own return: each answer gives the rule, its source and the numbers of
 * the books, and a person decides on a card.
 */
export function booksYearToolServices(
  turn: ToolTurnContext,
): Pick<BooksToolServices, "readYear"> {
  return { readYear: withToolContext(turn)(readYearForEmbeddedHarness) };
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
