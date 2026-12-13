// The headers and names in the CSV files of a month pack, in the language of
// a pack. The core names no language; a pack gives one (`language`).
import type {
  LedgerAccount,
  LedgerDocumentKind,
  LedgerPackLanguage,
  ledgerEntryStatus,
} from "@kiji-kinetics/ledger-contracts";

type PackCsvLabels = Readonly<{
  journal: readonly string[];
  trialBalance: readonly string[];
  documents: readonly string[];
  total: string;
  status: Readonly<Record<ReturnType<typeof ledgerEntryStatus>, string>>;
  accountKind: Readonly<Record<LedgerAccount["kind"], string>>;
  documentKind: Readonly<Record<LedgerDocumentKind, string>>;
  mark: Readonly<Record<"original" | "copy", string>>;
}>;

export const PACK_CSV_LABELS: Readonly<
  Record<LedgerPackLanguage, PackCsvLabels>
> = {
  ja: {
    journal: [
      "伝票番号",
      "日付",
      "行",
      "勘定科目コード",
      "勘定科目",
      "補助科目",
      "借方金額",
      "貸方金額",
      "税区分",
      "税額",
      "インボイス",
      "取引先",
      "登録番号",
      "摘要",
      "状態",
      "取消対象",
      "訂正対象",
      "発生元",
      "仕訳ID",
    ],
    trialBalance: [
      "勘定科目コード",
      "勘定科目",
      "区分",
      "前月繰越",
      "借方",
      "貸方",
      "残高",
    ],
    documents: [
      "日付",
      "取引先",
      "登録番号",
      "金額",
      "伝票番号",
      "種類",
      "ファイル",
      "元のファイル名",
      "SHA-256",
      "バイト数",
      "受領日時",
      "区分",
    ],
    total: "合計",
    status: {
      live: "有効",
      reversal: "取消仕訳",
      reversed: "取消済み",
      replaced: "訂正済み",
    },
    accountKind: {
      asset: "資産",
      liability: "負債",
      equity: "純資産",
      revenue: "収益",
      expense: "費用",
    },
    documentKind: {
      bill: "請求書",
      receipt_photo: "領収書の写真",
      bank_file: "銀行明細",
      payroll_file: "給与データ",
      office_rule: "事務処理規程",
      stock_list: "棚卸表",
      contract: "契約書",
      other: "その他",
    },
    mark: { original: "原本", copy: "写し" },
  },
  en: {
    journal: [
      "Entry no.",
      "Date",
      "Line",
      "Account code",
      "Account",
      "Sub-account",
      "Debit",
      "Credit",
      "Tax category",
      "Tax",
      "Invoice",
      "Counterparty",
      "Registration no.",
      "Memo",
      "Status",
      "Reverses entry",
      "Replaces entry",
      "Source",
      "Entry ID",
    ],
    trialBalance: [
      "Account code",
      "Account",
      "Kind",
      "Opening",
      "Debit",
      "Credit",
      "Closing",
    ],
    documents: [
      "Date",
      "Counterparty",
      "Registration no.",
      "Amount",
      "Entry no.",
      "Kind",
      "File",
      "Original file name",
      "SHA-256",
      "Bytes",
      "Received",
      "Mark",
    ],
    total: "Total",
    status: {
      live: "Live",
      reversal: "Reversal",
      reversed: "Reversed",
      replaced: "Replaced",
    },
    accountKind: {
      asset: "Asset",
      liability: "Liability",
      equity: "Equity",
      revenue: "Revenue",
      expense: "Expense",
    },
    documentKind: {
      bill: "Bill",
      receipt_photo: "Receipt photo",
      bank_file: "Bank file",
      payroll_file: "Payroll file",
      office_rule: "Office rule",
      stock_list: "Stock list",
      contract: "Contract",
      other: "Other",
    },
    mark: { original: "Original", copy: "Copy" },
  },
};
