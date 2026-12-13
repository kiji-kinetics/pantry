// Plan 113 phase 7, proof 6: the e-Tax CSV files of a company's year. The
// books open three months before this month, with a business year that
// ended with last month. The money is in two bank accounts (sub-accounts of
// 普通預金, named with the bank, the branch, the kind and the number) and in
// deposits that name no bank. A mill with a T-number and a dairy with none
// send bills on account (買掛金 of each supplier); a member pays with their
// own money and the shop's card pays an advertisement (未払金); the rent is a
// fixed entry of the landlord with a T-number; the director and the staff
// get their pay. After the three month closes and the year close:
// - the list of the files names each file of the tax office, the columns
//   that the person types and the sheets that the books cannot fill;
// - each file is Shift_JIS with CRLF line ends and no header row, and each
//   record has the field count and the codes of the published layout
//   (HOT010 Ver.3.0 of csv_jyoho4_5_1.pdf, HOI010, HOI090, HOI141 and
//   HOI150 of 令和6年3月1日以後終了事業年度分);
// - the totals of the files equal the statements of the year;
// - the ZIP file holds the same bytes, and an operator gets none of it.
// The artifacts are output/plan-113/etax/etax-files.zip (the files as they
// download) and books-etax-files.json (their text and the list).
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  ledgerLastDay,
  ledgerLocalDate,
  ledgerPreviousMonth,
  type LedgerStatements,
} from "@kiji-kinetics/ledger-contracts";
import { organisationLedger } from "@kiji-kinetics/area-books-contract/server/ledger-access";
import { parseBooksYearFilesView } from "@kiji-kinetics/area-books-contract/ui/etax-csv";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  booksYearCheckKey,
  parseBooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";

import { writeArtifact } from "./bake-support";
import { books, view } from "./books-support";
import { readZip } from "./books-pack-support";
import { commerceHeaders } from "./commerce-support";
import { controlBase } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";

const MILL_T_NUMBER = "T1234567890123";
const LANDLORD_T_NUMBER = "T9876543210987";
const CODE = /^10[A-F][0-9]{6}(-[0-9]+)?$/u;

it(
  "writes the statements and the account details of a closed year as the Shift_JIS CSV files of e-Tax, with the totals of the statements; an operator is refused",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "etax-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "etax-register",
      "operator",
    );
    const thisMonth = ledgerLocalDate(
      new Date().toISOString(),
      "Asia/Tokyo",
    ).slice(0, 7);
    const third = ledgerPreviousMonth(thisMonth);
    const second = ledgerPreviousMonth(third);
    const first = ledgerPreviousMonth(second);
    const months = [first, second, third];
    const year = `${Number(thisMonth.slice(0, 4)) - 1}-${thisMonth.slice(5)}`;
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: Number(thisMonth.slice(5)),
      firstMonth: first,
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 6_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 6_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const booksId = (await setUpView(fixture, owner)).books.booksId;

    // The sub-accounts that the bank statements and the bills of Plan 110
    // add, through Pantry's client of the engine: two bank accounts, two
    // suppliers and the card of the shop.
    const ledger = await organisationLedger(
      env,
      fixture.organisationId,
      booksId,
    );
    if (ledger === null) throw new Error("No ledger client");
    for (const [accountCode, code, nameJa, role] of [
      [
        "ordinary_deposits",
        "bank-smbc",
        "三井住友銀行 渋谷支店 普通 1234567",
        "bank_account",
      ],
      [
        "ordinary_deposits",
        "bank-mizuho",
        "みずほ銀行　新宿支店　当座預金　7654321",
        "bank_account",
      ],
      ["accounts_payable", "supplier-takanashi-mill", "高梨製粉", "supplier"],
      ["accounts_payable", "supplier-corner-dairy", "コーナー乳業", "supplier"],
      ["other_payables", "card-company", "法人カード", "card"],
    ] as const) {
      const added = await ledger.addSubAccount(booksId, {
        accountCode,
        code,
        nameJa,
        nameEn: code,
        role,
      });
      expect(added.ok, JSON.stringify(added)).toBe(true);
    }

    const entry = async (
      bookDate: string,
      memo: string,
      lines: readonly Readonly<{
        accountCode: string;
        subAccountCode?: string;
        side: "debit" | "credit";
        amount: number;
      }>[],
    ): Promise<void> => {
      const posted = await books(
        fixture,
        admin,
        "POST",
        "/entries",
        { bookDate, memo, lines },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    };
    const smbc = {
      accountCode: "ordinary_deposits",
      subAccountCode: "bank-smbc",
    };
    // 4,500,000 of the opening goes to the two banks; 1,500,000 names none.
    await entry(`${first}-01`, "口座へ振替", [
      { ...smbc, side: "debit", amount: 3_500_000 },
      {
        accountCode: "ordinary_deposits",
        subAccountCode: "bank-mizuho",
        side: "debit",
        amount: 1_000_000,
      },
      { accountCode: "ordinary_deposits", side: "credit", amount: 4_500_000 },
    ]);
    for (const month of months) {
      await entry(`${month}-24`, "役員報酬", [
        { accountCode: "officer_pay", side: "debit", amount: 300_000 },
        { ...smbc, side: "credit", amount: 300_000 },
      ]);
      await entry(`${month}-24`, "給料", [
        { accountCode: "salaries", side: "debit", amount: 250_000 },
        { ...smbc, side: "credit", amount: 250_000 },
      ]);
    }
    await entry(`${third}-28`, "売上", [
      { ...smbc, side: "debit", amount: 2_400_000 },
      { accountCode: "sales", side: "credit", amount: 2_400_000 },
    ]);

    // The bills on account, as the bill of Plan 110 posts them: the
    // supplier's name and T-number on the entry, 買掛金 of the supplier.
    const bill = async (
      bookDate: string,
      supplier: string,
      counterparty: string,
      amount: number,
      registrationNumber?: string,
    ) => {
      const posted = await ledger.post(booksId, {
        bookDate,
        source: { kind: "bill", id: crypto.randomUUID() },
        memo: counterparty,
        counterparty,
        ...(registrationNumber === undefined ? {} : { registrationNumber }),
        actor: { kind: "person", id: admin.userId },
        lines: [
          { accountCode: "purchases", side: "debit", amount },
          {
            accountCode: "accounts_payable",
            subAccountCode: supplier,
            side: "credit",
            amount,
          },
        ],
      });
      expect(posted.ok, JSON.stringify(posted)).toBe(true);
    };
    await bill(
      `${first}-15`,
      "supplier-takanashi-mill",
      "高梨製粉",
      410_000,
      MILL_T_NUMBER,
    );
    await bill(
      `${second}-15`,
      "supplier-takanashi-mill",
      "高梨製粉",
      410_000,
      MILL_T_NUMBER,
    );
    await bill(
      `${second}-20`,
      "supplier-corner-dairy",
      "コーナー乳業",
      180_000,
    );
    await entry(`${third}-10`, "高梨製粉へ支払", [
      {
        accountCode: "accounts_payable",
        subAccountCode: "supplier-takanashi-mill",
        side: "debit",
        amount: 200_000,
      },
      { ...smbc, side: "credit", amount: 200_000 },
    ]);

    // The admin paid with their own money, and the card of the shop paid
    // an advertisement: both are 未払金, each of its sub-account.
    for (const [bookDate, payee, purpose, amount, accountCode, paidBy] of [
      [`${second}-05`, "文具店", "伝票", 12_000, "supplies", "me"],
      [`${third}-05`, "地域新聞", "広告", 33_000, "advertising", "card"],
    ] as const) {
      const paid = await books(
        fixture,
        admin,
        "POST",
        "/no-receipt",
        { bookDate, payee, purpose, amount, accountCode, paidBy },
        crypto.randomUUID(),
      );
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    }

    // The rent of the shop: a fixed entry of the landlord, which each
    // month close posts from the deposits that name no bank.
    const rent = await books(
      fixture,
      admin,
      "POST",
      "/fixed-entries",
      {
        kind: "rent",
        memo: "店舗家賃",
        counterparty: "株式会社大家不動産",
        registrationNumber: LANDLORD_T_NUMBER,
        amount: 220_000,
        dayOfMonth: 25,
        firstMonth: first,
      },
      crypto.randomUUID(),
    );
    expect(rent.status, JSON.stringify(rent.body)).toBe(200);

    for (const month of months) {
      const closed = await books(
        fixture,
        admin,
        "POST",
        `/months/${month}/close`,
        { safeCount: 0, postSafeDifference: false },
        crypto.randomUUID(),
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const result = parseBooksMonthCloseResult(closed.body);
      if (!result.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        result.value.outcome,
        JSON.stringify(result.value.close.checks),
      ).toBe("closed");
    }
    const ready = await yearView(fixture, admin, year);
    expect(ready.checks.filter((each) => each.blocking)).toEqual([]);
    const closedYear = await books(
      fixture,
      admin,
      "POST",
      `/years/${year}/close`,
      {
        netIncome: ready.statements.netIncome,
        totalAssets: ready.statements.totalAssets,
        accepted: ready.checks.map(booksYearCheckKey),
      },
    );
    expect(closedYear.status, JSON.stringify(closedYear.body)).toBe(200);
    const statements = (await yearView(fixture, admin, year)).statements;
    expect(statements.year.state).toBe("closed");

    // The list: each file with its name for e-Tax, the columns that the
    // person types, and the sheet that the books cannot fill.
    const listed = await books(fixture, admin, "GET", `/years/${year}/files`);
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    const list = parseBooksYearFilesView(listed.body);
    if (!list.ok) throw new Error(JSON.stringify(listed.body));
    expect(list.value).toMatchObject({
      year,
      form: "company",
      state: "closed",
    });
    expect(
      list.value.files.map((each) => [each.key, each.fileName, each.complete]),
    ).toEqual([
      ["statements", "HOT010_3.0.csv", ["法人名", "事業年度（自）"]],
      ["deposits", "HOI010_4.0.csv", ["金融機関名", "支店名", "口座番号"]],
      ["payables", "HOI090_5.0.csv", ["所在地（住所）"]],
      [
        "rent",
        "HOI150_4.0.csv",
        ["地代・家賃の区分", "借地（借家）物件の用途", "所在地"],
      ],
      ["personnel", "HOI141_5.0.csv", ["総額のうち代表者及びその家族分"]],
    ]);
    expect(list.value.files.flatMap((each) => each.replaced)).toEqual([]);
    expect(list.value.typed).toEqual([
      { formId: "HOI141", title: "役員給与等の内訳書（役員ごとの行）" },
    ]);

    // Each file: Shift_JIS, CRLF, no byte order mark, no header row.
    const texts = new Map<string, string>();
    const downloads = new Map<string, Uint8Array>();
    for (const listedFile of list.value.files) {
      const response = await download(
        fixture,
        admin,
        `/years/${year}/files/${listedFile.key}.csv`,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(
        "text/csv; charset=Shift_JIS",
      );
      expect(response.headers.get("content-disposition")).toBe(
        `attachment; filename="${listedFile.fileName}"`,
      );
      const bytes = new Uint8Array(await response.arrayBuffer());
      // Japanese text in Shift_JIS is no UTF-8; a file of digits is both.
      const strict = { fatal: true, ignoreBOM: false };
      if (bytes.some((byte) => byte >= 0x80))
        expect(
          () => new TextDecoder("utf-8", strict).decode(bytes),
          listedFile.fileName,
        ).toThrow();
      const text = new TextDecoder("shift_jis", strict).decode(bytes);
      expect(text.endsWith("\r\n")).toBe(true);
      expect(/[^\r]\n/u.test(text)).toBe(false);
      expect(text.split("\r\n").length - 1).toBe(listedFile.records);
      texts.set(listedFile.key, text);
      downloads.set(listedFile.fileName, bytes);
    }
    // The fifth line of the statements is 「貸借対照表」 in Shift_JIS; the
    // file starts with "A", with no byte order mark.
    const statementBytes = downloads.get("HOT010_3.0.csv")!;
    let fifthLine = 0;
    for (let line = 0; line < 4; line += 1)
      fifthLine = statementBytes.indexOf(0x0a, fifthLine) + 1;
    expect([...statementBytes.slice(fifthLine, fifthLine + 10)]).toEqual([
      0x91, 0xdd, 0x8e, 0xd8, 0x91, 0xce, 0x8f, 0xc6, 0x95, 0x5c,
    ]);
    expect(statementBytes[0]).toBe(0x41);

    // HOT010: five fields in each record, the header records, the codes of
    // the code list and the depth rule; the totals are the statements.
    const records = rows(texts.get("statements")!);
    for (const record of records) expect(record).toHaveLength(5);
    expect(records.slice(0, 5)).toEqual([
      ["A", "BS", "", "", ""],
      ["B", "", "", "", ""],
      ["C1", `${first}-01`, "", "", ""],
      ["C2", ledgerLastDay(third), "", "", ""],
      ["貸借対照表", "", "", "", ""],
    ]);
    const plAt = records.findIndex(
      (record) => record[0] === "A" && record[1] === "PL",
    );
    expect(records[plAt + 1]).toEqual(["損益計算書", "", "", "", ""]);
    const balanceSheet = records.slice(5, plAt);
    const incomeStatement = records.slice(plAt + 2);
    for (const statement of [balanceSheet, incomeStatement]) {
      let depth = 1;
      for (const [, amount, kind, level, code] of statement) {
        expect(CODE.test(code!), code).toBe(true);
        expect(kind === "T" ? amount : kind).toBe(kind === "T" ? "" : "1");
        if (kind === "1") expect(/^-?[0-9]{1,15}$/u.test(amount!)).toBe(true);
        expect(Number(level)).toBeGreaterThanOrEqual(2);
        expect(Number(level)).toBeLessThanOrEqual(depth + 1);
        depth = Number(level);
      }
      const codes = statement.map((record) => record[4]);
      expect(new Set(codes).size).toBe(codes.length);
    }
    const amountOf = (statement: string[][], code: string) =>
      Number(statement.find((record) => record[4] === code)?.[1]);
    expect(amountOf(balanceSheet, "10A000020")).toBe(statements.totalAssets);
    expect(amountOf(balanceSheet, "10C000040")).toBe(statements.totalAssets);
    expect(amountOf(balanceSheet, "10A100020")).toBe(
      lineAmount(statements, "cash_and_deposits"),
    );
    expect(amountOf(balanceSheet, "10B100040")).toBe(
      lineAmount(statements, "accounts_payable"),
    );
    expect(amountOf(balanceSheet, "10C130370")).toBe(
      lineAmount(statements, "retained_earnings"),
    );
    expect(amountOf(incomeStatement, "10F000160")).toBe(statements.netIncome);
    expect(amountOf(incomeStatement, "10D100030")).toBe(2_400_000);
    // 販売費及び一般管理費: a record for each account between its title and
    // its total, which is the line of the statements.
    const sgaFrom = incomeStatement.findIndex(
      (record) => record[4] === "10E200010",
    );
    const sgaTo = incomeStatement.findIndex(
      (record) => record[4] === "10E201330",
    );
    const sga = incomeStatement.slice(sgaFrom + 1, sgaTo);
    const byCode = (a: readonly string[], b: readonly string[]) =>
      a[2]!.localeCompare(b[2]!);
    expect(
      sga.map((record) => [record[0]!, record[1]!, record[4]!]).sort(byCode),
    ).toEqual(
      [
        ["給料手当", "750000", "10E200370"],
        ["地代家賃", "660000", "10E200720"],
        ["消耗品費", "12000", "10E200200"],
        ["広告宣伝費", "33000", "10E200050"],
        ["役員報酬", "900000", "10E200090"],
      ].sort(byCode),
    );
    expect(sga.reduce((sum, record) => sum + Number(record[1]), 0)).toBe(
      lineAmount(statements, "selling_and_administrative"),
    );
    expect(amountOf(incomeStatement, "10E201330")).toBe(
      lineAmount(statements, "selling_and_administrative"),
    );

    // HOI010: eight fields; each bank account with its parts, the deposits
    // that name no bank, and the total of the page, which is 普通預金.
    const deposits = rows(texts.get("deposits")!);
    for (const record of deposits) expect(record).toHaveLength(8);
    const depositsBalance = accountPart(
      statements,
      "cash_and_deposits",
      "ordinary_deposits",
    );
    expect(deposits).toEqual([
      ["1", "0", "三井住友銀行", "渋谷支店", "普通", "1234567", "4050000", ""],
      [
        "1",
        "0",
        "みずほ銀行",
        "新宿支店",
        "当座預金",
        "7654321",
        "1000000",
        "",
      ],
      ["1", "0", "", "", "普通預金", "", "840000", ""],
      ["1", "1", "", "", "", "", String(depositsBalance), ""],
    ]);
    expect(4_050_000 + 1_000_000 + 840_000).toBe(depositsBalance);

    // HOI090 (9-1): nine fields; the mill with its T-number, the dairy, the
    // card's charges and the money of the member; the total is 買掛金 and
    // 未払金 of the statements.
    const payables = rows(texts.get("payables")!);
    for (const record of payables) expect(record).toHaveLength(9);
    const member = (await setUpView(fixture, admin)).accounts
      .find((each) => each.code === "other_payables")
      ?.subAccounts.find((each) => each.role === "person");
    if (member === undefined) throw new Error("No sub-account of the member");
    expect(payables.slice(0, 2)).toEqual([
      [
        "9-1",
        "0",
        "買掛金",
        MILL_T_NUMBER.slice(1),
        "",
        "高梨製粉",
        "",
        "620000",
        "",
      ],
      ["9-1", "0", "買掛金", "", "", "コーナー乳業", "", "180000", ""],
    ]);
    expect(
      payables.slice(2, 4).map((record) => [record[2], record[7], record[8]]),
    ).toEqual([
      ["未払金", "33000", "カード利用代金"],
      ["未払金", "12000", "立替経費"],
    ]);
    expect(payables[3]![5]).not.toBe("");
    expect(payables[4]).toEqual(["9-1", "1", "", "", "", "", "", "845000", ""]);
    expect(620_000 + 180_000).toBe(lineAmount(statements, "accounts_payable"));
    expect(33_000 + 12_000).toBe(lineAmount(statements, "other_payables"));

    // HOI150 (15-1): nineteen fields; the landlord with its T-number, the
    // months of the rent in 令和, and the rent of the year.
    const rentRows = rows(texts.get("rent")!);
    expect(rentRows).toHaveLength(1);
    const [rentRow] = rentRows;
    expect(rentRow).toHaveLength(19);
    const reiwa = (date: string) => [
      "5",
      String(Number(date.slice(0, 4)) - 2018),
      date.slice(5, 7),
      date.slice(8, 10),
    ];
    expect(rentRow).toEqual([
      "15-1",
      "0",
      "",
      "",
      "",
      LANDLORD_T_NUMBER.slice(1),
      "",
      "株式会社大家不動産",
      "",
      ...reiwa(`${first}-01`),
      ...reiwa(ledgerLastDay(third)),
      String(accountPart(statements, "selling_and_administrative", "rent")),
      "",
    ]);
    expect(rentRow![17]).toBe("660000");

    // HOI141 (14-3): ten fields; the director pay and the salaries of the
    // statements and their sum.
    expect(rows(texts.get("personnel")!)).toEqual([
      ["14-3", "0", "900000", "", "750000", "", "", "", "1650000", ""],
    ]);
    expect(
      accountPart(statements, "selling_and_administrative", "officer_pay"),
    ).toBe(900_000);
    expect(
      accountPart(statements, "selling_and_administrative", "salaries"),
    ).toBe(750_000);

    // A sheet with no row has no file. The ZIP file holds each file with the
    // same bytes.
    const none = await download(
      fixture,
      admin,
      `/years/${year}/files/receivables.csv`,
    );
    expect(none.status).toBe(404);
    expect(await none.json()).toMatchObject({ error: "books_file_not_found" });
    const zipped = await download(
      fixture,
      admin,
      `/years/${year}/files/etax.zip`,
    );
    expect(zipped.status).toBe(200);
    expect(zipped.headers.get("content-disposition")).toBe(
      `attachment; filename="etax-${year}.zip"`,
    );
    const zip = new Uint8Array(await zipped.arrayBuffer());
    const files = readZip(zip);
    expect([...files.keys()]).toEqual([...downloads.keys()]);
    for (const [name, bytes] of downloads)
      expect(files.get(name)).toEqual(bytes);

    // An operator reads no file and no list.
    for (const path of [
      `/years/${year}/files`,
      `/years/${year}/files/statements.csv`,
      `/years/${year}/files/etax.zip`,
    ])
      expect((await download(fixture, operator, path)).status).toBe(404);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-113/etax/etax-files.zip",
      { method: "PUT", body: zip },
    );
    expect(written.status).toBe(200);
    await writeArtifact("plan-113/etax/books-etax-files.json", {
      year,
      zip: "etax-files.zip",
      list: list.value,
      files: Object.fromEntries(
        [...texts].map(([key, text]) => [key, text.split("\r\n").slice(0, -1)]),
      ),
    });
  },
);

/** The fields of each record of a file of e-Tax: no field has quotes. */
function rows(text: string): string[][] {
  return text
    .split("\r\n")
    .slice(0, -1)
    .map((line) => line.split(","));
}

function lineAmount(statements: LedgerStatements, code: string): number {
  return (
    [...statements.balanceSheet, ...statements.incomeStatement].find(
      (each) => each.code === code,
    )?.amount ?? 0
  );
}

function accountPart(
  statements: LedgerStatements,
  line: string,
  accountCode: string,
): number {
  return (
    [...statements.balanceSheet, ...statements.incomeStatement]
      .find((each) => each.code === line)
      ?.accounts.find((each) => each.accountCode === accountCode)?.amount ?? 0
  );
}

function download(
  fixture: MemoryFixture,
  person: Member,
  path: string,
): Promise<Response> {
  return exports.default.fetch(
    `${controlBase(fixture.organisationId)}/books${path}`,
    { headers: commerceHeaders(person.session) },
  );
}

async function setUpView(fixture: MemoryFixture, person: Member) {
  const read = await view(fixture, person);
  if (read.state !== "set_up") throw new Error("The books are not set up");
  return read;
}

async function yearView(fixture: MemoryFixture, person: Member, year: string) {
  const read = await books(fixture, person, "GET", `/years/${year}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksYearView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}
