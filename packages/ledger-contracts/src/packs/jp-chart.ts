import type {
  LedgerAccountKind,
  LedgerBooksForm,
  LedgerSide,
} from "../records.ts";
import type { AddLedgerAccount, AddLedgerSubAccount } from "../requests.ts";

function account(
  code: string,
  nameJa: string,
  nameEn: string,
  kind: LedgerAccountKind,
  defaultTaxCategory: string,
  normalSide?: LedgerSide,
): AddLedgerAccount {
  return normalSide === undefined
    ? { code, nameJa, nameEn, kind, defaultTaxCategory }
    : { code, nameJa, nameEn, kind, defaultTaxCategory, normalSide };
}

const ASSETS: readonly AddLedgerAccount[] = [
  account("cash", "現金", "Cash", "asset", "outside_scope"),
  account(
    "ordinary_deposits",
    "普通預金",
    "Ordinary deposits",
    "asset",
    "outside_scope",
  ),
  account(
    "accounts_receivable",
    "売掛金",
    "Accounts receivable",
    "asset",
    "outside_scope",
  ),
  account(
    "other_receivables",
    "未収入金",
    "Other receivables",
    "asset",
    "outside_scope",
  ),
  account(
    "suspense_payments",
    "仮払金",
    "Suspense payments",
    "asset",
    "outside_scope",
  ),
  account("raw_materials", "原材料", "Raw materials", "asset", "outside_scope"),
  account("finished_goods", "製品", "Finished goods", "asset", "outside_scope"),
  account(
    "stored_supplies",
    "貯蔵品",
    "Stored supplies",
    "asset",
    "outside_scope",
  ),
  account(
    "prepaid_expenses",
    "前払費用",
    "Prepaid expenses",
    "asset",
    "outside_scope",
  ),
  account(
    "security_deposits",
    "敷金",
    "Security deposits",
    "asset",
    "outside_scope",
  ),
  account(
    "facilities",
    "建物附属設備",
    "Building improvements",
    "asset",
    "outside_scope",
  ),
  account("machinery", "機械装置", "Machinery", "asset", "outside_scope"),
  account("vehicles", "車両運搬具", "Vehicles", "asset", "outside_scope"),
  account(
    "tools_and_fixtures",
    "工具器具備品",
    "Tools, furniture and fixtures",
    "asset",
    "outside_scope",
  ),
  account(
    "lump_sum_assets",
    "一括償却資産",
    "Assets written off in three years",
    "asset",
    "outside_scope",
  ),
  account(
    "accumulated_depreciation",
    "減価償却累計額",
    "Accumulated depreciation",
    "asset",
    "outside_scope",
    "credit",
  ),
  account("software", "ソフトウェア", "Software", "asset", "outside_scope"),
  account("opening_costs", "開業費", "Opening costs", "asset", "outside_scope"),
  account(
    "cash_over_short",
    "現金過不足",
    "Cash over and short",
    "asset",
    "outside_scope",
  ),
];

const LIABILITIES: readonly AddLedgerAccount[] = [
  account(
    "accounts_payable",
    "買掛金",
    "Accounts payable",
    "liability",
    "outside_scope",
  ),
  account(
    "other_payables",
    "未払金",
    "Other payables",
    "liability",
    "outside_scope",
  ),
  account(
    "accrued_expenses",
    "未払費用",
    "Accrued expenses",
    "liability",
    "outside_scope",
  ),
  account(
    "deposits_received",
    "預り金",
    "Deposits received",
    "liability",
    "outside_scope",
  ),
  account(
    "advances_received",
    "前受金",
    "Advances received",
    "liability",
    "outside_scope",
  ),
  account(
    "loans_payable",
    "借入金",
    "Loans payable",
    "liability",
    "outside_scope",
  ),
  account(
    "consumption_tax_payable",
    "未払消費税等",
    "Consumption tax payable",
    "liability",
    "outside_scope",
  ),
];

const COMPANY_ONLY: readonly AddLedgerAccount[] = [
  account(
    "founding_costs",
    "創立費",
    "Founding costs",
    "asset",
    "outside_scope",
  ),
  account(
    "income_taxes_payable",
    "未払法人税等",
    "Income taxes payable",
    "liability",
    "outside_scope",
  ),
  account(
    "officer_loans",
    "役員借入金",
    "Loans from officers",
    "liability",
    "outside_scope",
  ),
  account(
    "capital_stock",
    "資本金",
    "Capital stock",
    "equity",
    "outside_scope",
  ),
  account(
    "retained_earnings",
    "繰越利益剰余金",
    "Retained earnings",
    "equity",
    "outside_scope",
  ),
];

const SOLE_PROPRIETOR_ONLY: readonly AddLedgerAccount[] = [
  account(
    "owner_capital",
    "元入金",
    "Owner's capital",
    "equity",
    "outside_scope",
  ),
  account(
    "owner_contributions",
    "事業主借",
    "Owner's contributions",
    "equity",
    "outside_scope",
  ),
  account(
    "owner_drawings",
    "事業主貸",
    "Owner's drawings",
    "equity",
    "outside_scope",
    "debit",
  ),
];

const REVENUE: readonly AddLedgerAccount[] = [
  account("sales", "売上高", "Sales", "revenue", "sales_8_reduced"),
  account(
    "interest_income",
    "受取利息",
    "Interest income",
    "revenue",
    "sales_non_taxable",
  ),
  account(
    "miscellaneous_income",
    "雑収入",
    "Miscellaneous income",
    "revenue",
    "not_taxable",
  ),
];

const EXPENSES: readonly AddLedgerAccount[] = [
  account("purchases", "仕入高", "Purchases", "expense", "purchase_8_reduced"),
  account(
    "opening_inventory",
    "期首棚卸高",
    "Opening inventory",
    "expense",
    "outside_scope",
  ),
  account(
    "closing_inventory",
    "期末棚卸高",
    "Closing inventory",
    "expense",
    "outside_scope",
    "credit",
  ),
  account(
    "transfers_to_other_accounts",
    "他勘定振替高",
    "Transfers to other accounts",
    "expense",
    "outside_scope",
    "credit",
  ),
  account("waste_loss", "廃棄損", "Waste loss", "expense", "outside_scope"),
  account("salaries", "給料手当", "Salaries", "expense", "not_taxable"),
  account(
    "statutory_welfare",
    "法定福利費",
    "Statutory welfare",
    "expense",
    "not_taxable",
  ),
  account("rent", "地代家賃", "Rent", "expense", "purchase_10"),
  account("utilities", "水道光熱費", "Utilities", "expense", "purchase_10"),
  account("fees", "支払手数料", "Fees", "expense", "purchase_10"),
  account("communication", "通信費", "Communication", "expense", "purchase_10"),
  account("supplies", "消耗品費", "Supplies", "expense", "purchase_10"),
  account("packing", "荷造包装費", "Packing", "expense", "purchase_10"),
  account(
    "insurance",
    "保険料",
    "Insurance",
    "expense",
    "purchase_non_taxable",
  ),
  account(
    "interest_expense",
    "支払利息",
    "Interest expense",
    "expense",
    "purchase_non_taxable",
  ),
  account("welfare", "福利厚生費", "Welfare", "expense", "purchase_10"),
  account("travel", "旅費交通費", "Travel", "expense", "purchase_10"),
  account("advertising", "広告宣伝費", "Advertising", "expense", "purchase_10"),
  account("entertainment", "交際費", "Entertainment", "expense", "purchase_10"),
  account("meetings", "会議費", "Meetings", "expense", "purchase_10"),
  account("repairs", "修繕費", "Repairs", "expense", "purchase_10"),
  account(
    "depreciation",
    "減価償却費",
    "Depreciation",
    "expense",
    "outside_scope",
  ),
  account(
    "taxes_and_dues",
    "租税公課",
    "Taxes and dues",
    "expense",
    "outside_scope",
  ),
  account("miscellaneous", "雑費", "Miscellaneous", "expense", "purchase_10"),
  account(
    "asset_retirement_loss",
    "固定資産除却損",
    "Loss on retired assets",
    "expense",
    "outside_scope",
  ),
  account(
    "miscellaneous_loss",
    "雑損失",
    "Miscellaneous loss",
    "expense",
    "not_taxable",
  ),
];

const COMPANY_EXPENSES: readonly AddLedgerAccount[] = [
  account("officer_pay", "役員報酬", "Director pay", "expense", "not_taxable"),
  account(
    "income_taxes",
    "法人税、住民税及び事業税",
    "Income taxes",
    "expense",
    "outside_scope",
  ),
];

const SUB_ACCOUNTS: readonly AddLedgerSubAccount[] = [
  {
    accountCode: "cash",
    code: "drawer",
    nameJa: "レジ",
    nameEn: "Drawer",
    role: "cash_place",
  },
  {
    accountCode: "cash",
    code: "safe",
    nameJa: "金庫",
    nameEn: "Safe",
    role: "cash_place",
  },
  {
    accountCode: "sales",
    code: "counter",
    nameJa: "店頭",
    nameEn: "Counter",
    role: "channel",
  },
  {
    accountCode: "sales",
    code: "online",
    nameJa: "通販",
    nameEn: "Online",
    role: "channel",
  },
  {
    accountCode: "sales",
    code: "shipping",
    nameJa: "送料",
    nameEn: "Shipping",
    role: "channel",
    defaultTaxCategory: "sales_10",
  },
];

export function jpChartTemplate(form: LedgerBooksForm) {
  return {
    accounts: [
      ...ASSETS,
      ...LIABILITIES,
      ...(form === "company" ? COMPANY_ONLY : SOLE_PROPRIETOR_ONLY),
      ...REVENUE,
      ...EXPENSES,
      ...(form === "company" ? COMPANY_EXPENSES : []),
    ],
    subAccounts: SUB_ACCOUNTS,
    retainedEarningsAccountCode:
      form === "company" ? "retained_earnings" : "owner_capital",
  };
}
