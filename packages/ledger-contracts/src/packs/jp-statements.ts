// The statements of Japan for a small shop (Plan 113 phase 2): the balance
// sheet (貸借対照表) and the profit and loss statement (損益計算書) of a
// company, in the order of 会社計算規則, and the same sums for a sole
// proprietor. A line is a sum of accounts of the chart template; an account
// that a person added counts in the `rest` line of its kind. The engine
// reads the layout through the `jp` pack.
import type { LedgerBooksForm, LedgerSide } from "../records.ts";
import type {
  LedgerStatementLayout,
  LedgerStatementLayoutLine,
} from "../years.ts";

function heading(
  code: string,
  nameJa: string,
  nameEn: string,
  depth: number,
): LedgerStatementLayoutLine {
  return { kind: "heading", code, nameJa, nameEn, depth };
}

function line(
  code: string,
  nameJa: string,
  nameEn: string,
  depth: number,
  side: LedgerSide,
  accounts: readonly string[],
  more: Readonly<{
    rest?: "asset" | "liability" | "equity" | "revenue" | "expense";
    netIncome?: true;
  }> = {},
): LedgerStatementLayoutLine {
  return {
    kind: "accounts",
    code,
    nameJa,
    nameEn,
    depth,
    side,
    accounts,
    ...more,
  };
}

function total(
  code: string,
  nameJa: string,
  nameEn: string,
  depth: number,
  plus: readonly string[],
  minus: readonly string[] = [],
): LedgerStatementLayoutLine {
  return { kind: "total", code, nameJa, nameEn, depth, plus, minus };
}

const CURRENT_ASSETS = [
  "cash_and_deposits",
  "accounts_receivable",
  "finished_goods",
  "materials_and_supplies",
  "prepaid_expenses",
  "other_receivables",
  "suspense_payments",
  "other_current_assets",
] as const;
const TANGIBLE_ASSETS = [
  "facilities",
  "machinery",
  "vehicles",
  "tools_and_fixtures",
  "lump_sum_assets",
  "accumulated_depreciation",
] as const;
const CURRENT_LIABILITIES = [
  "accounts_payable",
  "other_payables",
  "accrued_expenses",
  "income_taxes_payable",
  "consumption_tax_payable",
  "deposits_received",
  "advances_received",
  "other_liabilities",
] as const;

const ASSET_LINES: readonly LedgerStatementLayoutLine[] = [
  heading("assets", "資産の部", "Assets", 0),
  heading("current_assets_head", "流動資産", "Current assets", 1),
  line("cash_and_deposits", "現金及び預金", "Cash and deposits", 2, "debit", [
    "cash",
    "ordinary_deposits",
  ]),
  line("accounts_receivable", "売掛金", "Accounts receivable", 2, "debit", [
    "accounts_receivable",
  ]),
  line("finished_goods", "製品", "Finished goods", 2, "debit", [
    "finished_goods",
  ]),
  line(
    "materials_and_supplies",
    "原材料及び貯蔵品",
    "Raw materials and supplies",
    2,
    "debit",
    ["raw_materials", "stored_supplies"],
  ),
  line("prepaid_expenses", "前払費用", "Prepaid expenses", 2, "debit", [
    "prepaid_expenses",
  ]),
  line("other_receivables", "未収入金", "Other receivables", 2, "debit", [
    "other_receivables",
  ]),
  line("suspense_payments", "仮払金", "Suspense payments", 2, "debit", [
    "suspense_payments",
  ]),
  line(
    "other_current_assets",
    "その他",
    "Other current assets",
    2,
    "debit",
    ["cash_over_short"],
    { rest: "asset" },
  ),
  total("current_assets", "流動資産合計", "Total current assets", 1, [
    ...CURRENT_ASSETS,
  ]),
  heading("fixed_assets_head", "固定資産", "Fixed assets", 1),
  line("facilities", "建物附属設備", "Building improvements", 2, "debit", [
    "facilities",
  ]),
  line("machinery", "機械装置", "Machinery", 2, "debit", ["machinery"]),
  line("vehicles", "車両運搬具", "Vehicles", 2, "debit", ["vehicles"]),
  line(
    "tools_and_fixtures",
    "工具器具備品",
    "Tools, furniture and fixtures",
    2,
    "debit",
    ["tools_and_fixtures"],
  ),
  line(
    "lump_sum_assets",
    "一括償却資産",
    "Assets written off in three years",
    2,
    "debit",
    ["lump_sum_assets"],
  ),
  line(
    "accumulated_depreciation",
    "減価償却累計額",
    "Accumulated depreciation",
    2,
    "debit",
    ["accumulated_depreciation"],
  ),
  line("software", "ソフトウェア", "Software", 2, "debit", ["software"]),
  line("security_deposits", "敷金", "Security deposits", 2, "debit", [
    "security_deposits",
  ]),
  total("fixed_assets", "固定資産合計", "Total fixed assets", 1, [
    ...TANGIBLE_ASSETS,
    "software",
    "security_deposits",
  ]),
  heading("deferred_assets_head", "繰延資産", "Deferred assets", 1),
  line("founding_costs", "創立費", "Founding costs", 2, "debit", [
    "founding_costs",
  ]),
  line("opening_costs", "開業費", "Opening costs", 2, "debit", [
    "opening_costs",
  ]),
  total("deferred_assets", "繰延資産合計", "Total deferred assets", 1, [
    "founding_costs",
    "opening_costs",
  ]),
  total("total_assets", "資産合計", "Total assets", 0, [
    "current_assets",
    "fixed_assets",
    "deferred_assets",
  ]),
];

const LIABILITY_LINES: readonly LedgerStatementLayoutLine[] = [
  heading("liabilities", "負債の部", "Liabilities", 0),
  heading("current_liabilities_head", "流動負債", "Current liabilities", 1),
  line("accounts_payable", "買掛金", "Accounts payable", 2, "credit", [
    "accounts_payable",
  ]),
  line("other_payables", "未払金", "Other payables", 2, "credit", [
    "other_payables",
  ]),
  line("accrued_expenses", "未払費用", "Accrued expenses", 2, "credit", [
    "accrued_expenses",
  ]),
  line(
    "income_taxes_payable",
    "未払法人税等",
    "Income taxes payable",
    2,
    "credit",
    ["income_taxes_payable"],
  ),
  line(
    "consumption_tax_payable",
    "未払消費税等",
    "Consumption tax payable",
    2,
    "credit",
    ["consumption_tax_payable"],
  ),
  line("deposits_received", "預り金", "Deposits received", 2, "credit", [
    "deposits_received",
  ]),
  line("advances_received", "前受金", "Advances received", 2, "credit", [
    "advances_received",
  ]),
  line("other_liabilities", "その他", "Other liabilities", 2, "credit", [], {
    rest: "liability",
  }),
  total("current_liabilities", "流動負債合計", "Total current liabilities", 1, [
    ...CURRENT_LIABILITIES,
  ]),
  heading("fixed_liabilities_head", "固定負債", "Long-term liabilities", 1),
  line("loans_payable", "長期借入金", "Loans payable", 2, "credit", [
    "loans_payable",
  ]),
  line("officer_loans", "役員借入金", "Loans from officers", 2, "credit", [
    "officer_loans",
  ]),
  total("fixed_liabilities", "固定負債合計", "Total long-term liabilities", 1, [
    "loans_payable",
    "officer_loans",
  ]),
  total("total_liabilities", "負債合計", "Total liabilities", 0, [
    "current_liabilities",
    "fixed_liabilities",
  ]),
];

const COMPANY_EQUITY: readonly LedgerStatementLayoutLine[] = [
  heading("net_assets", "純資産の部", "Net assets", 0),
  line("capital_stock", "資本金", "Capital stock", 2, "credit", [
    "capital_stock",
  ]),
  line(
    "retained_earnings",
    "繰越利益剰余金",
    "Retained earnings",
    2,
    "credit",
    ["retained_earnings"],
    { netIncome: true },
  ),
  line("other_equity", "その他", "Other net assets", 2, "credit", [], {
    rest: "equity",
  }),
  total("total_net_assets", "純資産合計", "Total net assets", 0, [
    "capital_stock",
    "retained_earnings",
    "other_equity",
  ]),
  total(
    "total_liabilities_and_net_assets",
    "負債純資産合計",
    "Total liabilities and net assets",
    0,
    ["total_liabilities", "total_net_assets"],
  ),
];

// A sole proprietor: 元入金 with 事業主借 and 事業主貸, and the profit of the
// year before the blue return deduction.
const SOLE_PROPRIETOR_EQUITY: readonly LedgerStatementLayoutLine[] = [
  heading("net_assets", "資本の部", "Capital", 0),
  line("owner_capital", "元入金", "Owner's capital", 2, "credit", [
    "owner_capital",
  ]),
  line(
    "owner_contributions",
    "事業主借",
    "Owner's contributions",
    2,
    "credit",
    ["owner_contributions"],
  ),
  line("owner_drawings", "事業主貸", "Owner's drawings", 2, "credit", [
    "owner_drawings",
  ]),
  line(
    "profit_of_the_year",
    "青色申告特別控除前の所得金額",
    "Profit of the year",
    2,
    "credit",
    [],
    { netIncome: true, rest: "equity" },
  ),
  total("total_net_assets", "資本合計", "Total capital", 0, [
    "owner_capital",
    "owner_contributions",
    "owner_drawings",
    "profit_of_the_year",
  ]),
  total(
    "total_liabilities_and_net_assets",
    "負債資本合計",
    "Total liabilities and capital",
    0,
    ["total_liabilities", "total_net_assets"],
  ),
];

function incomeLines(
  form: LedgerBooksForm,
): readonly LedgerStatementLayoutLine[] {
  return [
    line("sales", "売上高", "Sales", 0, "credit", ["sales"]),
    heading("cost_of_sales_head", "売上原価", "Cost of sales", 0),
    line("opening_inventory", "期首棚卸高", "Opening inventory", 1, "debit", [
      "opening_inventory",
    ]),
    line("purchases", "当期仕入高", "Purchases", 1, "debit", ["purchases"]),
    line("closing_inventory", "期末棚卸高", "Closing inventory", 1, "credit", [
      "closing_inventory",
    ]),
    line(
      "transfers_to_other_accounts",
      "他勘定振替高",
      "Transfers to other accounts",
      1,
      "credit",
      ["transfers_to_other_accounts"],
    ),
    total(
      "cost_of_sales",
      "売上原価合計",
      "Total cost of sales",
      0,
      ["opening_inventory", "purchases"],
      ["closing_inventory", "transfers_to_other_accounts"],
    ),
    total(
      "gross_profit",
      "売上総利益",
      "Gross profit",
      0,
      ["sales"],
      ["cost_of_sales"],
    ),
    line(
      "selling_and_administrative",
      "販売費及び一般管理費",
      "Selling and administrative expenses",
      0,
      "debit",
      [],
      { rest: "expense" },
    ),
    total(
      "operating_profit",
      "営業利益",
      "Operating profit",
      0,
      ["gross_profit"],
      ["selling_and_administrative"],
    ),
    line(
      "non_operating_income",
      "営業外収益",
      "Non-operating income",
      0,
      "credit",
      ["interest_income", "miscellaneous_income"],
      { rest: "revenue" },
    ),
    line(
      "non_operating_expenses",
      "営業外費用",
      "Non-operating expenses",
      0,
      "debit",
      ["interest_expense", "miscellaneous_loss"],
    ),
    total(
      "ordinary_profit",
      "経常利益",
      "Ordinary profit",
      0,
      ["operating_profit", "non_operating_income"],
      ["non_operating_expenses"],
    ),
    line(
      "extraordinary_losses",
      "特別損失",
      "Extraordinary losses",
      0,
      "debit",
      ["asset_retirement_loss"],
    ),
    ...(form === "company"
      ? [
          total(
            "profit_before_tax",
            "税引前当期純利益",
            "Profit before tax",
            0,
            ["ordinary_profit"],
            ["extraordinary_losses"],
          ),
          line(
            "income_taxes",
            "法人税、住民税及び事業税",
            "Income taxes",
            0,
            "debit",
            ["income_taxes"],
          ),
          total(
            "net_income",
            "当期純利益",
            "Net income",
            0,
            ["profit_before_tax"],
            ["income_taxes"],
          ),
        ]
      : [
          total(
            "net_income",
            "青色申告特別控除前の所得金額",
            "Profit of the year",
            0,
            ["ordinary_profit"],
            ["extraordinary_losses"],
          ),
        ]),
  ];
}

/** The statement layout of the `jp` pack for one form of books. */
export function jpStatementLayout(
  form: LedgerBooksForm,
): LedgerStatementLayout {
  return {
    balanceSheet: [
      ...ASSET_LINES,
      ...LIABILITY_LINES,
      ...(form === "company" ? COMPANY_EQUITY : SOLE_PROPRIETOR_EQUITY),
    ],
    incomeStatement: incomeLines(form),
    netIncomeLine: "net_income",
    totalAssetsLine: "total_assets",
  };
}
