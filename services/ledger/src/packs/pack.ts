// A country pack: the data of one country that the core does not know. The
// core reads a pack only through this shape.
import type {
  AddLedgerAccount,
  AddLedgerSubAccount,
  LedgerBooksForm,
  LedgerInvoiceState,
  LedgerTaxCategory,
} from "@kiji-kinetics/ledger-contracts";

export type LedgerPackData = Readonly<{
  taxCategories: readonly LedgerTaxCategory[];
  invoiceStates: readonly LedgerInvoiceState[];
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
