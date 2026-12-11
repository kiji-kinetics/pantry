// A country pack: the data of one country that the core does not know. The
// core reads a pack only through this shape.
import type {
  AddLedgerAccount,
  AddLedgerSubAccount,
  LedgerBooksForm,
  LedgerInvoiceState,
  LedgerTaxCategory,
} from "@kiji-kinetics/ledger-contracts";

export type LedgerScannerRule = Readonly<{
  /** The fewest pixels of a photo that keeps the original. */
  minPixels: number;
  /** The input period after the date of the entry: months, then business days. */
  inputMonths: number;
  inputBusinessDays: number;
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
  /** The chart of a form, or undefined when the app gives its own chart. */
  chart(form: LedgerBooksForm):
    | Readonly<{
        accounts: readonly AddLedgerAccount[];
        subAccounts: readonly AddLedgerSubAccount[];
        /** The equity account that takes the profit of earlier years. */
        retainedEarningsAccountCode: string;
      }>
    | undefined;
}>;
