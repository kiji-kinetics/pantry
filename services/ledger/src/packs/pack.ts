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
  minPixels: number;
  inputMonths: number;
  inputBusinessDays: number;
}>;

export type LocalScannerRule = LedgerScannerRule &
  Readonly<{ timeZone: string; cycleFrom: string | null }>;

type LedgerTemporaryAccount = Readonly<{
  code: string;
  gainCode: string;
  lossCode: string;
  memo: string;
  taxCategory: string;
}>;

export type LedgerPackData = Readonly<{
  version: number;
  taxCategories: readonly LedgerTaxCategory[];
  invoiceStates: readonly LedgerInvoiceState[];
  scannerRule: LedgerScannerRule | null;
  timeZone: string;
  language: LedgerPackLanguage;
  yearEndAccounts(form: LedgerBooksForm): readonly string[];
  temporaryAccounts: readonly LedgerTemporaryAccount[];
  chart(form: LedgerBooksForm):
    | Readonly<{
        accounts: readonly AddLedgerAccount[];
        subAccounts: readonly AddLedgerSubAccount[];
        retainedEarningsAccountCode: string;
      }>
    | undefined;
  statements(form: LedgerBooksForm): LedgerStatementLayout | undefined;
}>;
