// A country pack: the data of one country that the core does not know. The
// core reads a pack only through this shape.
import type {
  AddLedgerAccount,
  AddLedgerSubAccount,
  LedgerBooksForm,
  LedgerInvoiceState,
  LedgerPackLanguage,
  LedgerStatementLayout,
  LedgerTaxCategory,
} from "@kiji-kinetics/ledger-contracts";

type LedgerScannerRule = Readonly<{
  /** The fewest pixels of a photo that keeps the original. */
  minPixels: number;
  /**
   * The input period after the date of the entry: the business days, and
   * before them the months of the business cycle when the books have an
   * office rule (a document of the kind `office_rule`).
   */
  inputMonths: number;
  inputBusinessDays: number;
}>;

/**
 * A scanner rule with the time zone of the dates that it compares, and the
 * first day of the books' office rule: the months of the business cycle
 * count only for an entry from that day. Null when the books have none.
 */
export type LocalScannerRule = LedgerScannerRule &
  Readonly<{ timeZone: string; cycleFrom: string | null }>;

/**
 * A temporary account that a month close empties: a debit balance goes to
 * the loss account, a credit balance to the gain account.
 */
type LedgerTemporaryAccount = Readonly<{
  code: string;
  gainCode: string;
  lossCode: string;
  /** The memo of the entry that empties it. */
  memo: string;
  /** The tax category of its lines: a cash difference is outside the tax. */
  taxCategory: string;
}>;

export type LedgerPackData = Readonly<{
  /**
   * The version of the pack. A new version only adds a tax category or an
   * invoice state; it never renames, removes or changes one, so each posted
   * line reads as it was posted. `pnpm lint:ledger-spec` compares the pack
   * with `published.json`.
   */
  version: number;
  taxCategories: readonly LedgerTaxCategory[];
  invoiceStates: readonly LedgerInvoiceState[];
  /**
   * The rules of a receipt photo kept in place of its paper, or null when
   * the country has none. A photo that misses one still proves its entry; its
   * document gets the mark `copy`.
   */
  scannerRule: LedgerScannerRule | null;
  /**
   * The time zone of the country's shops. Today, the end of a month and the
   * day a file arrived are dates on its clock.
   */
  timeZone: string;
  /** The language of the names and headers in the CSV files of a month pack. */
  language: LedgerPackLanguage;
  /**
   * The equity accounts of a form that open each business year at zero.
   * Their balance of the years before opens in the retained earnings
   * account, as the profit does: 事業主借 and 事業主貸 into 元入金.
   */
  yearEndAccounts(form: LedgerBooksForm): readonly string[];
  /** The accounts that each month close empties, such as 現金過不足. */
  temporaryAccounts: readonly LedgerTemporaryAccount[];
  /** The chart of a form, or undefined when the app gives its own chart. */
  chart(form: LedgerBooksForm):
    | Readonly<{
        accounts: readonly AddLedgerAccount[];
        subAccounts: readonly AddLedgerSubAccount[];
        /** The equity account that takes the profit of earlier years. */
        retainedEarningsAccountCode: string;
      }>
    | undefined;
  /**
   * The statements of a form: the lines of the balance sheet and of the
   * profit and loss statement, each a sum of accounts. Undefined when the
   * pack has none: the statements then have one line for each kind of
   * account.
   */
  statements(form: LedgerBooksForm): LedgerStatementLayout | undefined;
}>;
