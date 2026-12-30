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

export const BOOKS_ETAX_FILE_KEYS = [
  "statements",
  "deposits",
  "receivables",
  "payables",
  "rent",
  "personnel",
] as const;
export type BooksEtaxFileKey = (typeof BOOKS_ETAX_FILE_KEYS)[number];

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

export type BooksEtaxFile = Readonly<{
  key: BooksEtaxFileKey;
  formId: string;
  version: string;
  title: string;
  fileName: string;
  text: string;
  records: number;
  complete: readonly string[];
}>;

type BooksEtaxSheet = Readonly<{ formId: string; title: string }>;

type BooksEtaxBooks = Readonly<{
  accounts: readonly LedgerAccount[];
  entries: readonly LedgerEntry[];
  firstYear: boolean;
}>;

type EtaxCode = Readonly<{ code: string; name: string }>;

function etax(code: string, name: string): EtaxCode {
  return { code, name };
}

type LineCode = EtaxCode &
  Readonly<{
    then?: EtaxCode;
    under?: readonly EtaxCode[];
    total?: EtaxCode;
    lead?: EtaxCode;
  }>;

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

const CAPITAL_STOCK = "capital_stock";
const RETAINED_EARNINGS = "retained_earnings";
const DEPOSITS = "ordinary_deposits";
const RENT = "rent";
const OFFICER_PAY = "officer_pay";
const SALARIES = "salaries";
const SELLING_AND_ADMINISTRATIVE = "selling_and_administrative";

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

function groupRecords(
  line: LedgerStatementLine,
  depth: number,
  names: ReadonlyMap<string, string>,
): StatementRecord[] {
  const group = GROUP_LINES[line.code]!;
  const records: StatementRecord[] = [
    titleRecord(group.title.name, depth, group.title.code),
  ];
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

type EquityColumn = Readonly<{
  opening: number;
  change: number;
  netIncome: number;
  closing: number;
}>;

type ChangeCause = Readonly<{ code: string; name: string }>;

const NEW_SHARES: ChangeCause = { code: "03", name: "新株の発行" };
const NET_INCOME: ChangeCause = { code: "06", name: "当期純利益" };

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

type Party = Readonly<{
  code: string | null;
  name: string;
  role: string | null;
  registrationNumber: string | null;
  amount: number;
}>;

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

type DetailRow = Readonly<{ fields: readonly string[]; amount: number }>;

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

function emptyColumns(
  rows: readonly DetailRow[],
  columns: Readonly<Record<number, string>>,
): string[] {
  return Object.entries(columns)
    .filter(([index]) => rows.some((row) => row.fields[Number(index)] === ""))
    .map(([, name]) => name);
}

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

type CounterpartyAccount = Readonly<{
  code: string;
  note?: Readonly<Partial<Record<string, string>>>;
}>;

const ITEMIZED_FROM = 500_000;
const ITEMIZED_AT_LEAST = 5;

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

function eraDate(date: string): [string, string, string, string] {
  const [year, month, day] = date.split("-") as [string, string, string];
  return date >= "2019-05-01"
    ? ["5", String(Number(year) - 2018), month, day]
    : ["4", String(Number(year) - 1988), month, day];
}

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

function accountAmount(statements: LedgerStatements, accountCode: string) {
  return [...statements.balanceSheet, ...statements.incomeStatement]
    .flatMap((line) => line.accounts)
    .filter((part) => part.accountCode === accountCode)
    .reduce((sum, part) => sum + part.amount, 0);
}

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
        { code: "other_receivables", note: {} },
      ],
    }),
    counterpartyFile(books, {
      key: "payables",
      format: "9-1",
      pageRows: 23,
      accounts: [
        { code: "accounts_payable" },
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

const JIS_LEAD_BYTES = [
  [0x81, 0x84],
  [0x88, 0x9f],
  [0xe0, 0xea],
] as const;
const JIS_ALIASES: readonly (readonly [string, number])[] = [
  ["〜", 0x8160],
  ["‖", 0x8161],
  ["−", 0x817c],
  ["—", 0x815c],
  ["¢", 0x8191],
  ["£", 0x8192],
  ["¬", 0x81ca],
];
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
  replaced: Type.Array(Type.String()),
});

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
