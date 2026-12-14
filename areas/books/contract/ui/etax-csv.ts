// The files of the e-Tax route (Plan 113, design 5, route 2; phase 7): the
// financial statements and the account details (勘定科目内訳明細書) of a
// company as the CSV files of the tax office, which the free e-Taxソフト
// loads. The server reads the books and gives them here; these functions
// write nothing and read no clock.
//
// The return of a company takes the 貸借対照表, the 損益計算書 and the
// 株主資本等変動計算書 (法人税法施行規則 第35条 第1号 and 第2号, read at
// e-Gov on 14 December 2026); 会社計算規則 第76条 (純資産の部) and 第96条
// (株主資本等変動計算書) give their items.
//
// The formats, read at the tax office on 14 December 2026:
// - 財務諸表 HOT010 Ver.3.0 (令和2年4月1日以後提出分):
//   https://www.e-tax.nta.go.jp/hojin/gimuka/csv_jyoho4.htm, its record
//   layout https://www.e-tax.nta.go.jp/hojin/gimuka/csv_jyoho4_5_1.pdf (of
//   28 February 2024) and the account codes of 一般商工業 (業種番号 10) in
//   the code lists of 2019 (2019年版): csv_jyoho3/1/BScode10_2019.xlsx (the
//   balance sheet) and csv_jyoho3/2/PLcode10_2019.xlsx (the profit and loss
//   statement) of https://www.e-tax.nta.go.jp/hojin/gimuka/. The
//   株主資本等変動計算書 (SS): csv_jyoho3/3/SScode_2019.xlsx (its codes),
//   csv_jyoho3/3/HOT010_3.0_SS.xlsx (the standard form) and
//   csv_jyoho4_5_5.pdf. One file may hold two or more statements, each from
//   its record A; a file of SS holds one SS (csv_jyoho4_5_1.pdf, page 2).
//   When e-Tax gets two or more files of statements, each file holds one
//   statement (csv_jyoho4.htm), so Books writes one file.
// - 勘定科目内訳明細書 (令和6年3月1日以後終了事業年度分):
//   https://www.e-tax.nta.go.jp/hojin/gimuka/csv_jyoho2_meisai_20240325a.htm,
//   the record layouts csv_jyoho1/10/HOI010.pdf, HOI090.pdf, HOI141.pdf,
//   HOI150.pdf and all2.pdf (HOI030), and csv_jyoho2/make_csv.pdf for the
//   file itself.
//
// Each file is Shift_JIS (the tax office: 文字コードを「SHIFT-JIS」) with
// CRLF line ends and no header row, as Excel writes "CSV (カンマ区切り)"
// (make_csv.pdf). A field holds no half-width comma, no quote and no line
// end, so no field needs quotes. A text field is in full-width characters of
// JIS X 0208 (JIS 第1水準 and 第2水準), the characters that e-Tax takes; an
// amount is half-width digits, with "-" before an amount below zero.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  StrictObject,
  literalUnion,
  recordParser,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerBooksFormSchema,
  ledgerBusinessStart,
  ledgerLastDay,
  ledgerMonthSchema,
  type LedgerAccount,
  type LedgerEntry,
  type LedgerStatementLine,
  type LedgerStatements,
} from "@kiji-kinetics/ledger-contracts";

/** The files that Books writes, by the key of their route. */
export const BOOKS_ETAX_FILE_KEYS = [
  "statements",
  "deposits",
  "receivables",
  "payables",
  "rent",
  "personnel",
] as const;
export type BooksEtaxFileKey = (typeof BOOKS_ETAX_FILE_KEYS)[number];

/** The form id (様式ID) and the version of each file, with its title. */
const ETAX_FORMS: Readonly<
  Record<
    BooksEtaxFileKey,
    Readonly<{ formId: string; version: string; title: string }>
  >
> = {
  statements: {
    formId: "HOT010",
    version: "3.0",
    title: "財務諸表（貸借対照表・損益計算書）",
  },
  deposits: { formId: "HOI010", version: "4.0", title: "預貯金等の内訳書" },
  receivables: {
    formId: "HOI030",
    version: "4.0",
    title: "売掛金（未収入金）の内訳書",
  },
  payables: {
    formId: "HOI090",
    version: "5.0",
    title: "買掛金（未払金・未払費用）の内訳書",
  },
  rent: { formId: "HOI150", version: "4.0", title: "地代家賃等の内訳書" },
  personnel: {
    formId: "HOI141",
    version: "5.0",
    title: "役員給与等の内訳書（人件費の内訳）",
  },
};

/** One file of the e-Tax route, as text: the server encodes it. */
export type BooksEtaxFile = Readonly<{
  key: BooksEtaxFileKey;
  formId: string;
  version: string;
  title: string;
  /** `<様式ID>_<バージョン>.csv`, the name that e-Tax needs. */
  fileName: string;
  text: string;
  /** The count of the records (lines) of the file. */
  records: number;
  /** The columns that the books do not hold: the person types them in e-Taxソフト. */
  complete: readonly string[];
}>;

/** A sheet or a statement that the books hold amounts for and do not write. */
type BooksEtaxSheet = Readonly<{ formId: string; title: string }>;

/** What the files read from the books, besides the statements. */
type BooksEtaxBooks = Readonly<{
  /** The chart: each account with its sub-accounts. */
  accounts: readonly LedgerAccount[];
  /**
   * Each posted entry from the first month of the books to the last month
   * of the year: the entries before the year, then the entries of the year.
   * An entry and its reversal are left out when both are in the year, or
   * both before it; a reversal in the year of an earlier entry stays, as in
   * the trial balance of the year. Their sum is the balance of the books at
   * the year end.
   */
  entries: readonly LedgerEntry[];
  /** The first year of the books: the company can start later in its first month. */
  firstYear: boolean;
}>;

// The account codes of the tax office (勘定科目コード): 業種番号 10, a group
// of the statement (A10 流動資産, E20 販売費及び一般管理費 and the like) and
// a number. Each name is the e-Tax name of the code list. The file names each
// record with the name of the books; the code says what it is.

/** A code of the tax office with its name in the code list. */
type EtaxCode = Readonly<{ code: string; name: string }>;

function etax(code: string, name: string): EtaxCode {
  return { code, name };
}

/**
 * The code of a line, and the records that the file adds around it:
 * - `then`: a title after the line, so that the lines after it go one
 *   level deeper;
 * - `under`: titles before the line, each one level deeper, with the line
 *   under the last one, and `total`: the total of the first title after the
 *   line, with the amount of the line;
 * - `lead`: a total before the line, two levels deeper, with the amount of
 *   the line.
 */
type LineCode = EtaxCode &
  Readonly<{
    then?: EtaxCode;
    under?: readonly EtaxCode[];
    total?: EtaxCode;
    lead?: EtaxCode;
  }>;

/**
 * The code of each line of the layout of the `jp` pack for a company
 * (`jp-statements.ts`): a heading is a title (タイトル項目), a line and a
 * total have an amount. Each account of the chart of the balance sheet is
 * in one line, so the balance sheet maps by line. An account of the
 * balance sheet that a person added counts in the `その他` line of its
 * kind; the net assets have no `その他` code, so that line takes a branch
 * (枝番) of 株主資本, which the record layout allows for an account that
 * the code list does not have. The net assets have the items of 会社計算規則
 * 第76条: 株主資本 with 資本金 and 利益剰余金, whose その他利益剰余金 holds
 * 繰越利益剰余金 (第5項, 第6項), and 株主資本合計. Each account of the net
 * assets of the `jp` layout is 株主資本, so 株主資本合計 is 純資産合計.
 */
const LINE_CODES: Readonly<Record<string, LineCode>> = {
  assets: etax("10A000010", "資産の部"),
  current_assets_head: etax("10A100010", "流動資産"),
  cash_and_deposits: etax("10A100020", "現金及び預金"),
  accounts_receivable: etax("10A100090", "売掛金"),
  finished_goods: etax("10A100310", "製品"),
  materials_and_supplies: etax("10A100370", "原材料及び貯蔵品"),
  prepaid_expenses: etax("10A100540", "前払費用"),
  other_receivables: etax("10A100670", "未収入金"),
  suspense_payments: etax("10A100850", "仮払金"),
  other_current_assets: etax("10A101150", "その他"),
  current_assets: etax("10A101160", "流動資産合計"),
  fixed_assets_head: etax("10A200010", "固定資産"),
  facilities: etax("10A210080", "建物附属設備"),
  machinery: etax("10A210240", "機械及び装置"),
  vehicles: etax("10A210360", "車両運搬具"),
  tools_and_fixtures: etax("10A210410", "工具、器具及び備品"),
  // 一括償却資産 has no code: the その他 of 有形固定資産 (OtherPPE).
  lump_sum_assets: etax("10A210870", "その他"),
  accumulated_depreciation: etax("10A210920", "減価償却累計額"),
  software: etax("10A220110", "ソフトウエア"),
  security_deposits: etax("10A230650", "敷金"),
  fixed_assets: etax("10A200020", "固定資産合計"),
  deferred_assets_head: etax("10A300010", "繰延資産"),
  founding_costs: etax("10A300020", "創立費"),
  opening_costs: etax("10A300030", "開業費"),
  deferred_assets: etax("10A300080", "繰延資産合計"),
  total_assets: etax("10A000020", "資産合計"),
  liabilities: etax("10B000010", "負債の部"),
  current_liabilities_head: etax("10B100010", "流動負債"),
  accounts_payable: etax("10B100040", "買掛金"),
  other_payables: etax("10B100630", "未払金"),
  accrued_expenses: etax("10B100160", "未払費用"),
  income_taxes_payable: etax("10B100640", "未払法人税等"),
  consumption_tax_payable: etax("10B100660", "未払消費税等"),
  deposits_received: etax("10B100690", "預り金"),
  advances_received: etax("10B100170", "前受金"),
  other_liabilities: etax("10B101060", "その他"),
  current_liabilities: etax("10B101070", "流動負債合計"),
  fixed_liabilities_head: etax("10B200010", "固定負債"),
  loans_payable: etax("10B200080", "長期借入金"),
  officer_loans: etax("10B200090", "株主、役員又は従業員からの長期借入金"),
  fixed_liabilities: etax("10B200670", "固定負債合計"),
  total_liabilities: etax("10B000020", "負債合計"),
  net_assets: {
    ...etax("10C000010", "純資産の部"),
    then: etax("10C100010", "株主資本"),
  },
  capital_stock: etax("10C110010", "資本金"),
  retained_earnings: {
    ...etax("10C130370", "繰越利益剰余金"),
    under: [
      etax("10C130010", "利益剰余金"),
      etax("10C130030", "その他利益剰余金"),
    ],
    total: etax("10C130390", "利益剰余金合計"),
  },
  other_equity: etax("10C100010-1", "株主資本（枝番）"),
  total_net_assets: {
    ...etax("10C000030", "純資産合計"),
    lead: etax("10C100040", "株主資本合計"),
  },
  total_liabilities_and_net_assets: etax("10C000040", "負債純資産合計"),
  sales: etax("10D100030", "売上高"),
  cost_of_sales_head: etax("10E100020", "売上原価"),
  opening_inventory: etax("10E100380", "商品及び製品期首たな卸高"),
  purchases: etax("10E100390", "当期商品及び製品仕入高"),
  closing_inventory: etax("10E100410", "商品及び製品期末たな卸高"),
  transfers_to_other_accounts: etax("10E100330", "他勘定振替高"),
  cost_of_sales: etax("10E100030", "売上原価"),
  gross_profit: etax("10F000010", "売上総利益"),
  operating_profit: etax("10F000110", "営業利益"),
  ordinary_profit: etax("10F000130", "経常利益"),
  profit_before_tax: etax("10F000150", "税引前当期純利益"),
  income_taxes: etax("10F100070", "法人税、住民税及び事業税"),
  net_income: etax("10F000160", "当期純利益"),
};

/**
 * The lines of the profit and loss statement that the file shows by
 * account, as the statements of the tax office do: a title, a record for
 * each account, and the total. An account with no code in `ACCOUNT_CODES`
 * goes to the `その他` code of its group; two or more of them are one
 * record.
 */
const GROUP_LINES: Readonly<
  Record<
    string,
    Readonly<{ title: EtaxCode; other: EtaxCode; total: EtaxCode }>
  >
> = {
  selling_and_administrative: {
    title: etax("10E200010", "販売費及び一般管理費"),
    other: etax("10E201320", "その他"),
    total: etax("10E201330", "販売費及び一般管理費合計"),
  },
  non_operating_income: {
    title: etax("10D200010", "営業外収益"),
    other: etax("10D200730", "その他"),
    total: etax("10D200740", "営業外収益合計"),
  },
  non_operating_expenses: {
    title: etax("10E300010", "営業外費用"),
    other: etax("10E300900", "その他"),
    total: etax("10E300910", "営業外費用合計"),
  },
  extraordinary_losses: {
    title: etax("10E400010", "特別損失"),
    other: etax("10E401080", "その他"),
    total: etax("10E401090", "特別損失合計"),
  },
};

/**
 * The code of each account of the chart in a group line. 廃棄損 has no
 * code of its own in the list of 販売費及び一般管理費: it is the その他 of
 * its group (OtherSGA), with its name from the books.
 */
const ACCOUNT_CODES: Readonly<Record<string, EtaxCode>> = {
  officer_pay: etax("10E200090", "役員報酬"),
  salaries: etax("10E200370", "給料及び手当"),
  statutory_welfare: etax("10E200540", "法定福利費"),
  welfare: etax("10E200140", "福利厚生費"),
  rent: etax("10E200720", "地代家賃"),
  utilities: etax("10E201040", "水道光熱費"),
  fees: etax("10E200690", "支払手数料"),
  communication: etax("10E200180", "通信費"),
  supplies: etax("10E200200", "消耗品費"),
  packing: etax("10E200030", "荷造費"),
  insurance: etax("10E200240", "保険料"),
  travel: etax("10E201230", "旅費及び交通費"),
  advertising: etax("10E200050", "広告宣伝費"),
  entertainment: etax("10E200150", "交際費"),
  meetings: etax("10E201130", "会議費"),
  repairs: etax("10E200230", "修繕費"),
  depreciation: etax("10E200220", "減価償却費"),
  taxes_and_dues: etax("10E200210", "租税公課"),
  miscellaneous: etax("10E201270", "雑費"),
  interest_income: etax("10D200020", "受取利息"),
  miscellaneous_income: etax("10D200720", "雑収入"),
  interest_expense: etax("10E300020", "支払利息"),
  miscellaneous_loss: etax("10E300890", "雑損失"),
  asset_retirement_loss: etax("10E400110", "固定資産除却損"),
};

// The accounts of the account details and of the 株主資本等変動計算書, in
// the `jp` chart.
const CAPITAL_STOCK = "capital_stock";
const RETAINED_EARNINGS = "retained_earnings";
const DEPOSITS = "ordinary_deposits";
const RENT = "rent";
const OFFICER_PAY = "officer_pay";
const SALARIES = "salaries";
const SELLING_AND_ADMINISTRATIVE = "selling_and_administrative";

/** Text in full-width characters: the record layouts take no half-width text. */
function fullWidth(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\r\n\t]+/gu, " ")
    .trim()
    .replace(/"/gu, "”")
    .replace(/'/gu, "’")
    .replace(/[!-~]/gu, (char) =>
      String.fromCharCode(char.charCodeAt(0) + 0xfee0),
    )
    .replace(/ /gu, "　");
}

/** The text of a CSV file of e-Tax: no quotes are needed (see the top). */
function csvText(records: readonly (readonly string[])[]): string {
  return records.map((fields) => `${fields.join(",")}\r\n`).join("");
}

function file(
  key: BooksEtaxFileKey,
  records: readonly (readonly string[])[],
  complete: readonly string[],
  title: string = ETAX_FORMS[key].title,
): BooksEtaxFile {
  const form = ETAX_FORMS[key];
  return {
    key,
    ...form,
    title,
    fileName: `${form.formId}_${form.version}.csv`,
    text: csvText(records),
    records: records.length,
    complete,
  };
}

/** One record of a statement: name, amount, 行区分, 階層番号, code. */
type StatementRecord = readonly [string, string, string, number, string];

function titleRecord(name: string, depth: number, code: string) {
  return [fullWidth(name), "", "T", depth, code] as const;
}

function amountRecord(
  name: string,
  amount: number,
  depth: number,
  code: string,
) {
  return [fullWidth(name), String(amount), "1", depth, code] as const;
}

/** The records of one group line: its title, each account and its total. */
function groupRecords(
  line: LedgerStatementLine,
  depth: number,
  names: ReadonlyMap<string, string>,
): StatementRecord[] {
  const group = GROUP_LINES[line.code]!;
  const records: StatementRecord[] = [
    titleRecord(group.title.name, depth, group.title.code),
  ];
  // A person names an added account: only the table's own keys count.
  const codeOf = (account: string) =>
    Object.hasOwn(ACCOUNT_CODES, account) ? ACCOUNT_CODES[account] : undefined;
  const others = line.accounts.filter(
    (part) => codeOf(part.accountCode) === undefined,
  );
  for (const part of line.accounts) {
    const mapped = codeOf(part.accountCode);
    if (mapped !== undefined)
      records.push(
        amountRecord(
          names.get(part.accountCode) ?? mapped.name,
          part.amount,
          depth + 1,
          mapped.code,
        ),
      );
  }
  if (others.length > 0)
    records.push(
      amountRecord(
        others.length === 1
          ? (names.get(others[0]!.accountCode) ?? group.other.name)
          : group.other.name,
        others.reduce((sum, part) => sum + part.amount, 0),
        depth + 1,
        group.other.code,
      ),
    );
  records.push(
    amountRecord(
      group.total.name,
      line.amount ?? 0,
      depth + 1,
      group.total.code,
    ),
  );
  return records;
}

/**
 * The records of a statement as the file writes them. A title (タイトル項目)
 * with no amount but 0 under it is an empty section: it goes, with each
 * record under it and the total of 0 that closes it at its depth, as the
 * tax office deletes the unused rows of its standard forms
 * (csv_jyoho4_5_4_1.pdf, 手順7). 階層番号 starts at 2 (1 is the name of the
 * statement) and is at most one more than the record before it
 * (csv_jyoho4_5_1.pdf, page 4).
 */
function filedRecords(records: readonly StatementRecord[]): StatementRecord[] {
  const dropped = new Set<number>();
  records.forEach((record, index) => {
    if (record[2] !== "T" || dropped.has(index)) return;
    let end = index + 1;
    while (end < records.length && records[end]![3] > record[3]) end += 1;
    const section = records.slice(index + 1, end);
    if (section.some((each) => each[2] === "1" && each[1] !== "0")) return;
    for (let at = index; at < end; at += 1) dropped.add(at);
    const closing = records[end];
    if (closing?.[1] === "0" && closing[3] === record[3]) dropped.add(end);
  });
  let before = 1;
  return records
    .filter((_, index) => !dropped.has(index))
    .map((record) => {
      const depth = Math.min(record[3], before + 1);
      before = depth;
      return [record[0], record[1], record[2], depth, record[4]] as const;
    });
}

/**
 * The records of one statement in the order of its lines. A line of no
 * amount has no record; a total has one. A line of `LINE_CODES` adds the
 * titles and totals of its code (`LineCode`).
 */
function statementRecords(
  lines: readonly LedgerStatementLine[],
  names: ReadonlyMap<string, string>,
): StatementRecord[] {
  const records: StatementRecord[] = [];
  for (const line of lines) {
    const depth = line.depth + 2;
    if (GROUP_LINES[line.code] !== undefined) {
      if (line.accounts.length > 0)
        records.push(...groupRecords(line, depth, names));
      continue;
    }
    const mapped = LINE_CODES[line.code];
    if (mapped === undefined)
      throw new Error(`etax_line_unmapped:${line.code}`);
    const amount = line.amount ?? 0;
    if (mapped.lead !== undefined)
      records.push(
        amountRecord(mapped.lead.name, amount, depth + 2, mapped.lead.code),
      );
    if (line.kind === "heading")
      records.push(titleRecord(line.nameJa, depth, mapped.code));
    else if (line.kind === "total" || amount !== 0) {
      const titles = mapped.under ?? [];
      titles.forEach((title, index) =>
        records.push(titleRecord(title.name, depth + index, title.code)),
      );
      records.push(
        amountRecord(line.nameJa, amount, depth + titles.length, mapped.code),
      );
      if (mapped.total !== undefined)
        records.push(
          amountRecord(mapped.total.name, amount, depth + 1, mapped.total.code),
        );
    }
    if (mapped.then !== undefined)
      records.push(titleRecord(mapped.then.name, depth + 1, mapped.then.code));
  }
  return filedRecords(records);
}

/** The balance of an equity account at the start and the end of the year, with its changes. */
type EquityColumn = Readonly<{
  opening: number;
  change: number;
  netIncome: number;
  closing: number;
}>;

/** A cause of a change (変動事由): the last two digits of its code and its name. */
type ChangeCause = Readonly<{ code: string; name: string }>;

const NEW_SHARES: ChangeCause = { code: "03", name: "新株の発行" };
const NET_INCOME: ChangeCause = { code: "06", name: "当期純利益" };

/**
 * The records of one column of the 株主資本等変動計算書, by the codes of
 * the code list: `SS<block>00` is the title of the column, then 01 当期首残高,
 * 02 当期変動額 (a title) with each cause of a change and 98 当期変動額合計,
 * and 99 当期末残高. A column with no change has no records of 当期変動額.
 */
function changesColumn(
  column: Readonly<{
    block: string;
    name: string;
    depth: number;
    opening: number;
    changes: readonly (readonly [ChangeCause, number])[];
    closing: number;
  }>,
): StatementRecord[] {
  const { block, depth } = column;
  const code = (last: string) => `SS${block}${last}`;
  const changes = column.changes.filter(([, amount]) => amount !== 0);
  return [
    titleRecord(column.name, depth, code("00")),
    amountRecord("当期首残高", column.opening, depth + 1, code("01")),
    ...(changes.length === 0
      ? []
      : [
          titleRecord("当期変動額", depth + 1, code("02")),
          ...changes.map(([cause, amount]) =>
            amountRecord(cause.name, amount, depth + 2, code(cause.code)),
          ),
          amountRecord(
            "当期変動額合計",
            changes.reduce((sum, [, amount]) => sum + amount, 0),
            depth + 2,
            code("98"),
          ),
        ]),
    amountRecord("当期末残高", column.closing, depth + 1, code("99")),
  ];
}

/**
 * The 株主資本等変動計算書 of a company's year (会社計算規則 第96条): for
 * 資本金, 繰越利益剰余金 (in 利益剰余金 and その他利益剰余金, 第96条 第4項),
 * 利益剰余金合計, 株主資本合計 and 純資産合計, the balance at the start
 * (当期首残高), each change with its cause (第7項) and the balance at the end.
 * The books know two causes: new shares for a rise of 資本金, and the profit
 * of the year in 繰越利益剰余金. In the first year of the books the opening
 * entry is in the year; its amounts are the balance at the start
 * (`opening`). `null` when the books cannot name a cause: an equity
 * account that a person added, a fall of 資本金, or a change of
 * 繰越利益剰余金 other than the profit (a dividend, a reserve). Then the
 * person types the statement.
 */
function statementOfChanges(
  statements: LedgerStatements,
  books: BooksEtaxBooks,
): Readonly<{ records: StatementRecord[]; opening: boolean }> | null {
  const { firstMonth, lastMonth } = statements.year;
  const atStart = new Map<string, number>();
  for (const entry of books.entries) {
    if (entry.source.kind !== "opening") continue;
    if (entry.period < firstMonth || entry.period > lastMonth) continue;
    for (const line of entry.lines)
      atStart.set(
        line.accountCode,
        (atStart.get(line.accountCode) ?? 0) +
          (line.side === "credit" ? line.amount : -line.amount),
      );
  }
  const column = (accountCode: string): EquityColumn => {
    const found = statements.equity.find(
      (each) => each.accountCode === accountCode,
    );
    const start = atStart.get(accountCode) ?? 0;
    return {
      opening: (found?.opening ?? 0) + start,
      change: (found?.change ?? 0) - start,
      netIncome: found?.netIncome ?? 0,
      closing: found?.closing ?? 0,
    };
  };
  const capital = column(CAPITAL_STOCK);
  const retained = column(RETAINED_EARNINGS);
  const added = statements.equity.some(
    (each) =>
      each.accountCode !== CAPITAL_STOCK &&
      each.accountCode !== RETAINED_EARNINGS &&
      (each.opening !== 0 || each.change !== 0 || each.closing !== 0),
  );
  if (added || capital.change < 0 || retained.change !== 0) return null;
  const retainedChanges = [[NET_INCOME, retained.netIncome]] as const;
  const totalChanges = [
    [NEW_SHARES, capital.change],
    [NET_INCOME, retained.netIncome],
  ] as const;
  const records = filedRecords([
    titleRecord("株主資本", 2, "SS0100"),
    ...changesColumn({
      block: "02",
      name: "資本金",
      depth: 3,
      opening: capital.opening,
      changes: [[NEW_SHARES, capital.change]],
      closing: capital.closing,
    }),
    titleRecord("利益剰余金", 3, "SS0700"),
    titleRecord("その他利益剰余金", 4, "SS0900"),
    ...changesColumn({
      block: "20",
      name: "繰越利益剰余金",
      depth: 5,
      opening: retained.opening,
      changes: retainedChanges,
      closing: retained.closing,
    }),
    ...changesColumn({
      block: "21",
      name: "利益剰余金合計",
      depth: 4,
      opening: retained.opening,
      changes: retainedChanges,
      closing: retained.closing,
    }),
    ...changesColumn({
      block: "23",
      name: "株主資本合計",
      depth: 3,
      opening: capital.opening + retained.opening,
      changes: totalChanges,
      closing: capital.closing + retained.closing,
    }),
    ...changesColumn({
      block: "31",
      name: "純資産合計",
      depth: 2,
      opening: capital.opening + retained.opening,
      changes: totalChanges,
      closing: capital.closing + retained.closing,
    }),
  ]);
  return records.length === 0
    ? null
    : {
        records,
        opening:
          (atStart.get(CAPITAL_STOCK) ?? 0) !== 0 ||
          (atStart.get(RETAINED_EARNINGS) ?? 0) !== 0,
      };
}

/**
 * The financial statements of a company's business year: the 貸借対照表,
 * the 損益計算書 and the 株主資本等変動計算書 in one file of HOT010
 * (`HOT010_3.0.csv`, the name for two or more statements in one file). Each
 * record of an amount is a line of the statements of the engine, an account
 * of a group line or a change of an equity account, so the totals of the
 * file are the totals of the statements. The books hold no name of the
 * company (法人名), so the record B is empty. When the books cannot name a
 * change of the net assets, the file has no 株主資本等変動計算書 and the
 * person types it (`booksTypedSheets`). In the first year of the books, the
 * opening balances are 当期首残高; a company that starts in the year shows
 * its first capital as new shares (新株の発行), which the person types.
 */
export function booksStatementsCsv(
  statements: LedgerStatements,
  books: BooksEtaxBooks,
): BooksEtaxFile {
  const names = new Map(
    books.accounts.map((account) => [account.code, account.nameJa]),
  );
  const row = (record: StatementRecord) => [
    record[0],
    record[1],
    record[2],
    String(record[3]),
    record[4],
  ];
  const changes = statementOfChanges(statements, books);
  const records = [
    ["A", "BS", "", "", ""],
    ["B", "", "", "", ""],
    // The period of the statements is the business year, also when the
    // books start inside it.
    ["C1", `${ledgerBusinessStart(statements.year)}-01`, "", "", ""],
    ["C2", ledgerLastDay(statements.year.lastMonth), "", "", ""],
    ["貸借対照表", "", "", "", ""],
    ...statementRecords(statements.balanceSheet, names).map(row),
    ["A", "PL", "", "", ""],
    ["損益計算書", "", "", "", ""],
    ...statementRecords(statements.incomeStatement, names).map(row),
    ...(changes === null
      ? []
      : [
          ["A", "SS", "", "", ""],
          ["株主資本等変動計算書", "", "", "", ""],
          ...changes.records.map(row),
        ]),
  ];
  return file(
    "statements",
    records,
    [
      "法人名",
      ...(books.firstYear ? ["事業年度（自）"] : []),
      ...(changes?.opening === true
        ? ["株主資本等変動計算書の当期首残高（設立した年は新株の発行）"]
        : []),
    ],
    changes === null
      ? ETAX_FORMS.statements.title
      : "財務諸表（貸借対照表・損益計算書・株主資本等変動計算書）",
  );
}

/** The balance of one sub-account (or of the lines with none) at the year end. */
type Party = Readonly<{
  code: string | null;
  name: string;
  role: string | null;
  registrationNumber: string | null;
  amount: number;
}>;

/**
 * The balance of each sub-account of an account at the year end, signed on
 * the normal side of the account, in the order of the chart; the lines with
 * no sub-account are one party with no name, last. A party at 0 is left
 * out. The T-number is the one of the last entry of a supplier: an entry of
 * another sub-account names the shop of a receipt, not the party.
 */
function partyBalances(books: BooksEtaxBooks, account: LedgerAccount): Party[] {
  const sums = new Map<string, number>();
  const numbers = new Map<string, string>();
  for (const entry of books.entries)
    for (const line of entry.lines) {
      if (line.accountCode !== account.code) continue;
      const key = line.subAccountCode ?? "";
      sums.set(
        key,
        (sums.get(key) ?? 0) +
          (line.side === account.normalSide ? line.amount : -line.amount),
      );
      if (entry.registrationNumber !== null)
        numbers.set(key, entry.registrationNumber);
    }
  const parties: Party[] = account.subAccounts.map((sub) => ({
    code: sub.code,
    name: sub.nameJa,
    role: sub.role,
    registrationNumber:
      sub.role === "supplier" ? (numbers.get(sub.code) ?? null) : null,
    amount: sums.get(sub.code) ?? 0,
  }));
  parties.push({
    code: null,
    name: "",
    role: null,
    registrationNumber: null,
    amount: sums.get("") ?? 0,
  });
  return parties.filter((party) => party.amount !== 0);
}

/** A detail row of a sheet with its amount, before the total rows. */
type DetailRow = Readonly<{ fields: readonly string[]; amount: number }>;

/**
 * The rows of a sheet with a total row (行区分 1) after each page: e-Taxソフト
 * starts a new page at a total row, and a page holds at most `pageRows`
 * detail rows (the record layout of each sheet).
 */
function withPageTotals(
  rows: readonly DetailRow[],
  pageRows: number,
  totalRow: (sum: number) => readonly string[],
): (readonly string[])[] {
  const records: (readonly string[])[] = [];
  for (let start = 0; start < rows.length; start += pageRows) {
    const page = rows.slice(start, start + pageRows);
    records.push(...page.map((row) => row.fields));
    records.push(totalRow(page.reduce((sum, row) => sum + row.amount, 0)));
  }
  return records;
}

const BANK_KIND = /^(普通|当座|定期|通知|貯蓄|別段|積立)(預金|貯金)?$/u;
const BANK_NUMBER = /^[0-9]{1,13}(-[0-9]{1,12})?$/u;

/**
 * The bank, the branch, the kind and the number of a bank account from the
 * name of its sub-account: words with a space (or "/") between them, the
 * bank first and then the branch, such as 「三井住友銀行 渋谷支店 普通
 * 1234567」. A word such as 普通 or 当座預金 is the kind, and a number of at
 * most 13 digits is the account number.
 */
function bankAccount(name: string) {
  const words = name
    .normalize("NFKC")
    .split(/[\s/]+/u)
    .filter((word) => word !== "");
  const kind = words.find((word) => BANK_KIND.test(word));
  const number = words.find(
    (word) => BANK_NUMBER.test(word) && word.replace("-", "").length <= 13,
  );
  const rest = words.filter((word) => word !== kind && word !== number);
  return {
    bank: rest[0] ?? "",
    branch: rest.slice(1).join(" "),
    kind: kind ?? null,
    number: number ?? "",
  };
}

/** Each column of `columns` that a detail row leaves empty, by its name. */
function emptyColumns(
  rows: readonly DetailRow[],
  columns: Readonly<Record<number, string>>,
): string[] {
  return Object.entries(columns)
    .filter(([index]) => rows.some((row) => row.fields[Number(index)] === ""))
    .map(([, name]) => name);
}

/**
 * 預貯金等の内訳書 (HOI010): each bank account, a sub-account of 普通預金,
 * with its balance at the year end; the balance on no sub-account is one
 * row with no bank. A page holds 23 rows.
 */
function depositsFile(books: BooksEtaxBooks): BooksEtaxFile | null {
  const account = books.accounts.find((each) => each.code === DEPOSITS);
  if (account === undefined) return null;
  const rows = partyBalances(books, account).map((party): DetailRow => {
    const bank = bankAccount(party.name);
    return {
      fields: [
        "1",
        "0",
        fullWidth(bank.bank),
        fullWidth(bank.branch),
        fullWidth(bank.kind ?? account.nameJa),
        bank.number,
        String(party.amount),
        "",
      ],
      amount: party.amount,
    };
  });
  if (rows.length === 0) return null;
  return file(
    "deposits",
    withPageTotals(rows, 23, (sum) => [
      "1",
      "1",
      "",
      "",
      "",
      "",
      String(sum),
      "",
    ]),
    emptyColumns(rows, { 2: "金融機関名", 3: "支店名", 5: "口座番号" }),
  );
}

/** An account of a sheet of counterparties, with the text of 摘要 for a role. */
type CounterpartyAccount = Readonly<{
  code: string;
  /** 摘要 of a party of the role, for an account whose rows need it. */
  note?: Readonly<Partial<Record<string, string>>>;
}>;

// (注2) of HOI030 and HOI090: each party of ¥500,000 or more at the year end
// has its row, or the 5 largest when fewer than 5 have; the others are one
// row. A page holds 26 rows (HOI030) or 23 rows (HOI090).
const ITEMIZED_FROM = 500_000;
const ITEMIZED_AT_LEAST = 5;

/**
 * 売掛金（未収入金）の内訳書 (HOI030) and 買掛金（未払金・未払費用）の内訳書
 * (HOI090, フォーマット区分 9-1): the parties of each account at the year
 * end, the largest first. A party is a sub-account: a supplier (with its
 * T-number as 登録番号), a payment provider, a card or a person.
 */
function counterpartyFile(
  books: BooksEtaxBooks,
  sheet: Readonly<{
    key: "receivables" | "payables";
    format: string;
    pageRows: number;
    accounts: readonly CounterpartyAccount[];
  }>,
): BooksEtaxFile | null {
  const rows: DetailRow[] = [];
  const unexplained: string[] = [];
  for (const each of sheet.accounts) {
    const account = books.accounts.find((one) => one.code === each.code);
    if (account === undefined) continue;
    const parties = partyBalances(books, account).sort(
      (a, b) => b.amount - a.amount,
    );
    const large = parties.filter((party) => party.amount >= ITEMIZED_FROM);
    const listed =
      large.length >= ITEMIZED_AT_LEAST
        ? large
        : parties.slice(0, ITEMIZED_AT_LEAST);
    const rest = parties.filter((party) => !listed.includes(party));
    const row = (
      name: string,
      amount: number,
      registrationNumber: string,
      note: string,
    ): DetailRow => ({
      fields: [
        sheet.format,
        "0",
        fullWidth(account.nameJa),
        registrationNumber,
        "",
        fullWidth(name),
        "",
        String(amount),
        fullWidth(note),
      ],
      amount,
    });
    for (const party of listed) {
      const note = each.note === undefined ? "" : each.note[party.role ?? ""];
      if (note === undefined) unexplained.push(account.nameJa);
      rows.push(
        row(
          party.name,
          party.amount,
          party.registrationNumber?.slice(1) ?? "",
          note ?? "",
        ),
      );
    }
    const restAmount = rest.reduce((sum, party) => sum + party.amount, 0);
    if (rest.length > 0 && restAmount !== 0)
      rows.push(row("その他", restAmount, "", ""));
  }
  if (rows.length === 0) return null;
  const named = rows.filter((each) => each.fields[5] !== fullWidth("その他"));
  return file(
    sheet.key,
    withPageTotals(rows, sheet.pageRows, (sum) => [
      sheet.format,
      "1",
      "",
      "",
      "",
      "",
      "",
      String(sum),
      "",
    ]),
    [
      ...emptyColumns(named, { 5: "名称（氏名）" }),
      ...(named.some((each) => each.fields[3] === "")
        ? ["所在地（住所）"]
        : []),
      ...(unexplained.length > 0
        ? [`摘要（${[...new Set(unexplained)].join("・")}の取引内容）`]
        : []),
    ],
  );
}

/** The era (元号) of a date as the record layouts write it: 4 平成, 5 令和. */
function eraDate(date: string): [string, string, string, string] {
  const [year, month, day] = date.split("-") as [string, string, string];
  return date >= "2019-05-01"
    ? ["5", String(Number(year) - 2018), month, day]
    : ["4", String(Number(year) - 1988), month, day];
}

/**
 * 地代家賃等の内訳書 (HOI150, フォーマット区分 15-1): the rent of the year
 * (地代家賃) by the counterparty of its entries, with the T-number of the
 * last one and the months of the entries as the period. The books do not
 * hold the kind (地代 or 家賃), the use and the place of the property. A
 * page holds 8 rows; this sheet has no total row.
 */
function rentFile(
  statements: LedgerStatements,
  books: BooksEtaxBooks,
): BooksEtaxFile | null {
  const { firstMonth, lastMonth } = statements.year;
  const lessors = new Map<
    string,
    { amount: number; number: string | null; first: string; last: string }
  >();
  for (const entry of books.entries) {
    if (entry.period < firstMonth || entry.period > lastMonth) continue;
    for (const line of entry.lines) {
      if (line.accountCode !== RENT) continue;
      const name = entry.counterparty.trim();
      const lessor = lessors.get(name) ?? {
        amount: 0,
        number: null,
        first: entry.period,
        last: entry.period,
      };
      lessor.amount += line.side === "debit" ? line.amount : -line.amount;
      lessor.number = entry.registrationNumber ?? lessor.number;
      if (entry.period < lessor.first) lessor.first = entry.period;
      if (entry.period > lessor.last) lessor.last = entry.period;
      lessors.set(name, lessor);
    }
  }
  const rows = [...lessors]
    .filter(([, lessor]) => lessor.amount !== 0)
    .sort(([, a], [, b]) => b.amount - a.amount)
    .map(([name, lessor]): DetailRow => ({
      fields: [
        "15-1",
        "0",
        "",
        "",
        "",
        lessor.number?.slice(1) ?? "",
        "",
        fullWidth(name),
        "",
        ...eraDate(`${lessor.first}-01`),
        ...eraDate(ledgerLastDay(lessor.last)),
        String(lessor.amount),
        "",
      ],
      amount: lessor.amount,
    }));
  if (rows.length === 0) return null;
  return file(
    "rent",
    rows.map((row) => row.fields),
    [
      "地代・家賃の区分",
      "借地（借家）物件の用途",
      "所在地",
      ...emptyColumns(rows, { 7: "貸主の名称（氏名）" }),
      ...(rows.some((row) => row.fields[5] === "")
        ? ["貸主の所在地（住所）"]
        : []),
    ],
  );
}

/** The amount of an account in the statements: its part of the line that holds it. */
function accountAmount(statements: LedgerStatements, accountCode: string) {
  return [...statements.balanceSheet, ...statements.incomeStatement]
    .flatMap((line) => line.accounts)
    .filter((part) => part.accountCode === accountCode)
    .reduce((sum, part) => sum + part.amount, 0);
}

/**
 * 役員給与等の内訳書, the part 人件費の内訳 (HOI141, フォーマット区分
 * 14-3): the director pay (役員報酬) and the salaries (給料手当) of the
 * year, from the 販売費及び一般管理費 of the statements. The books have no
 * wages in the cost of sales (従業員賃金手当), and do not know the part of
 * the representative and the family.
 */
function personnelFile(statements: LedgerStatements): BooksEtaxFile | null {
  const line = statements.incomeStatement.find(
    (each) => each.code === SELLING_AND_ADMINISTRATIVE,
  );
  const part = (code: string) =>
    line?.accounts.find((each) => each.accountCode === code)?.amount ?? 0;
  const officers = part(OFFICER_PAY);
  const salaries = part(SALARIES);
  if (officers === 0 && salaries === 0) return null;
  return file(
    "personnel",
    [
      [
        "14-3",
        "0",
        String(officers),
        "",
        String(salaries),
        "",
        "",
        "",
        String(officers + salaries),
        "",
      ],
    ],
    ["総額のうち代表者及びその家族分"],
  );
}

/**
 * The sheets of the account details that the books can fill, each only
 * when it has a row: the bank accounts, the receivables, the payables, the
 * rent and the pay. A column that the books do not hold stays empty and is
 * in `complete`.
 */
export function booksAccountDetailsCsv(
  statements: LedgerStatements,
  books: BooksEtaxBooks,
): BooksEtaxFile[] {
  return [
    depositsFile(books),
    counterpartyFile(books, {
      key: "receivables",
      format: "3",
      pageRows: 26,
      accounts: [
        { code: "accounts_receivable" },
        // 未収入金 needs the kind of each one in 摘要.
        { code: "other_receivables", note: {} },
      ],
    }),
    counterpartyFile(books, {
      key: "payables",
      format: "9-1",
      pageRows: 23,
      accounts: [
        { code: "accounts_payable" },
        // 未払金 needs its kind in 摘要: a card's charges, or the money of
        // a member that the shop pays back.
        {
          code: "other_payables",
          note: { card: "カード利用代金", person: "立替経費" },
        },
        { code: "accrued_expenses" },
      ],
    }),
    rentFile(statements, books),
    personnelFile(statements),
  ].filter((each): each is BooksEtaxFile => each !== null);
}

/**
 * The sheets of the account details that the person types in e-Taxソフト:
 * each sheet whose accounts have an amount in the statements and that
 * Books does not write, or writes in part.
 */
const TYPED_SHEETS: readonly (BooksEtaxSheet &
  Readonly<{ accounts: readonly string[] }>)[] = [
  {
    formId: "HOI040",
    title: "仮払金（前渡金）の内訳書",
    accounts: ["suspense_payments"],
  },
  {
    formId: "HOI050",
    title: "棚卸資産の内訳書",
    accounts: ["raw_materials", "finished_goods", "stored_supplies"],
  },
  {
    formId: "HOI100",
    title: "仮受金（前受金・預り金）の内訳書",
    accounts: ["deposits_received", "advances_received"],
  },
  {
    formId: "HOI110",
    title: "借入金及び支払利子の内訳書",
    accounts: ["loans_payable", "officer_loans", "interest_expense"],
  },
  {
    formId: "HOI141",
    title: "役員給与等の内訳書（役員ごとの行）",
    accounts: [OFFICER_PAY],
  },
  {
    formId: "HOI160",
    title: "雑益、雑損失等の内訳書",
    accounts: ["miscellaneous_income", "miscellaneous_loss"],
  },
];

/**
 * The sheets that the person types, for the statements of a year: first
 * the 株主資本等変動計算書 when the books cannot name a change of the net
 * assets (`statementOfChanges`).
 */
export function booksTypedSheets(
  statements: LedgerStatements,
  books: BooksEtaxBooks,
): BooksEtaxSheet[] {
  return [
    ...(statementOfChanges(statements, books) === null
      ? [{ formId: "HOT010", title: "株主資本等変動計算書" }]
      : []),
    ...TYPED_SHEETS.filter((sheet) =>
      sheet.accounts.some((code) => accountAmount(statements, code) !== 0),
    ).map(({ formId, title }) => ({ formId, title })),
  ];
}

// Shift_JIS. TextEncoder writes UTF-8 only, so the table of JIS X 0208 comes
// from TextDecoder("shift_jis") (WHATWG; the Workers runtime has it): each
// double-byte code of the rows of JIS X 0208 decodes to its character. The
// rows are lead bytes 0x81–0x84 (symbols, kana, Greek, Cyrillic), 0x88–0x9F
// and 0xE0–0xEA (kanji of 第1水準 and 第2水準). 0x87 (NEC) and 0xED–0xFC
// (IBM) are outside JIS X 0208, and e-Tax does not take them.
const JIS_LEAD_BYTES = [
  [0x81, 0x84],
  [0x88, 0x9f],
  [0xe0, 0xea],
] as const;
/** Characters that a Mac or a phone types for a code that the decoder gives as another one. */
const JIS_ALIASES: readonly (readonly [string, number])[] = [
  ["〜", 0x8160],
  ["‖", 0x8161],
  ["−", 0x817c],
  ["—", 0x815c],
  ["¢", 0x8191],
  ["£", 0x8192],
  ["¬", 0x81ca],
];
/** 「？」, for a character that JIS X 0208 does not have. */
const JIS_REPLACEMENT = 0x8148;

let jisTable: ReadonlyMap<string, number> | undefined;

function jisCodes(): ReadonlyMap<string, number> {
  if (jisTable !== undefined) return jisTable;
  const decoder = new TextDecoder("shift_jis");
  const table = new Map<string, number>();
  for (const [first, last] of JIS_LEAD_BYTES)
    for (let lead = first; lead <= last; lead += 1)
      for (let trail = 0x40; trail <= 0xfc; trail += 1) {
        if (trail === 0x7f) continue;
        const char = decoder.decode(new Uint8Array([lead, trail]));
        if (char.length === 1 && char !== "�" && !table.has(char))
          table.set(char, (lead << 8) | trail);
      }
  for (const [char, code] of JIS_ALIASES)
    if (!table.has(char)) table.set(char, code);
  jisTable = table;
  return table;
}

/**
 * The bytes of a file in Shift_JIS. A character that JIS X 0208 does not
 * have becomes 「？」, as the tax office says for SHIFT-JIS; `replaced`
 * names each such character, so the person can correct it in e-Taxソフト.
 */
export function booksEtaxShiftJis(
  text: string,
): Readonly<{ bytes: Uint8Array; replaced: string[] }> {
  const table = jisCodes();
  const bytes: number[] = [];
  const replaced = new Set<string>();
  for (const char of text) {
    const point = char.codePointAt(0)!;
    if (point < 0x80) {
      bytes.push(point);
      continue;
    }
    const code = table.get(char);
    if (code === undefined) replaced.add(char);
    const written = code ?? JIS_REPLACEMENT;
    bytes.push(written >> 8, written & 0xff);
  }
  return { bytes: Uint8Array.from(bytes), replaced: [...replaced] };
}

const booksEtaxFileViewSchema = StrictObject({
  key: literalUnion(BOOKS_ETAX_FILE_KEYS),
  formId: Type.String(),
  version: Type.String(),
  title: Type.String(),
  fileName: Type.String(),
  records: NonNegativeInteger,
  complete: Type.Array(Type.String()),
  /** Each character that Shift_JIS of e-Tax cannot hold, written as 「？」. */
  replaced: Type.Array(Type.String()),
});

/**
 * The e-Tax files of a business year (`GET …/books/years/<year>/files`):
 * each file that the books can write, and the sheets that the person types.
 * A sole proprietor files no corporate return, so the list is empty.
 */
const booksYearFilesViewSchema = StrictObject({
  year: ledgerMonthSchema,
  form: ledgerBooksFormSchema,
  state: literalUnion(["open", "closed"] as const),
  files: Type.Array(booksEtaxFileViewSchema),
  typed: Type.Array(
    StrictObject({ formId: Type.String(), title: Type.String() }),
  ),
});
export type BooksYearFilesView = Static<typeof booksYearFilesViewSchema>;
export const parseBooksYearFilesView = recordParser(
  booksYearFilesViewSchema,
  "books.year_files",
);
