// Plan 113 phase 7, proof 6: the e-Tax CSV files of a company's year. The
// books open three months before this month, with a business year that
// ended with last month. The money is in two bank accounts (sub-accounts of
// 普通預金, named with the bank, the branch, the kind and the number) and in
// deposits that name no bank. A mill with a T-number and a dairy with none
// send bills on account (買掛金 of each supplier); a member pays with their
// own money and the shop's card pays an advertisement (未払金); the rent is a
// fixed entry of the landlord with a T-number; the director and the staff
// get their pay. The card also pays the rent of a store room: a person
// saves it with the wrong month and amount and corrects it (its reversal
// and a new entry in the next month), and reverses a rent that the shop
// never paid. After the three month closes and the year close:
// - the list of the files names each file of the tax office, the columns
//   that the person types and the sheets that the books cannot fill;
// - each file is Shift_JIS with CRLF line ends and no header row, and each
//   record has the field count and the codes of the published layout
//   (HOT010 Ver.3.0 of csv_jyoho4_5_1.pdf with SScode_2019.xlsx, HOI010,
//   HOI090, HOI141 and HOI150 of 令和6年3月1日以後終了事業年度分);
// - each title of the statements has an amount under it; the net assets
//   have the items of 会社計算規則 第76条, and the 株主資本等変動計算書
//   (法人税法施行規則 第35条 第2号) has those of 第96条;
// - the totals of the files equal the statements of the year, and the rent
//   sheet holds no reversed rent;
// - the ZIP file holds the same bytes, and an operator gets none of it.
// After the year close, a person reverses the landlord's rent of the last
// month: the reversal is in the next year, so the closed year keeps the
// rent, and the rent sheet of the next year holds the reversal, as its
// statements do.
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
import { books, entryId, view } from "./books-support";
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
const LANDLORD = "株式会社大家不動産";
const LANDLORD_T_NUMBER = "T9876543210987";
/** The codes of the balance sheet and the profit and loss statement (業種番号 10). */
const CODE = /^10[A-F][0-9]{6}(-[0-9]+)?$/u;
/** The codes of the 株主資本等変動計算書 (SScode_2019.xlsx). */
const SS_CODE = /^SS[0-9]{4}$/u;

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
    // The opening names no bank (the setup has no sub-account), and the
    // month close refuses a balance of 普通預金 that names neither bank:
    // all 6,000,000 goes to the two banks.
    await entry(`${first}-01`, "口座へ振替", [
      { ...smbc, side: "debit", amount: 5_000_000 },
      {
        accountCode: "ordinary_deposits",
        subAccountCode: "bank-mizuho",
        side: "debit",
        amount: 1_000_000,
      },
      { accountCode: "ordinary_deposits", side: "credit", amount: 6_000_000 },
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

    // The card pays the rent of a store room. The person saves ¥35,000 in
    // the first month, then sees that it was ¥30,000 of the second month:
    // the edit posts the reversal in the first month and the new entry in
    // the second. A rent of ¥8,000 that the shop never paid is reversed.
    const storeRoom = async (
      bookDate: string,
      payee: string,
      amount: number,
    ): Promise<string> => {
      const paid = await books(
        fixture,
        admin,
        "POST",
        "/no-receipt",
        {
          bookDate,
          payee,
          purpose: "倉庫賃料",
          amount,
          accountCode: "rent",
          paidBy: "card",
        },
        crypto.randomUUID(),
      );
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
      return entryId(paid.body);
    };
    const corrected = await books(
      fixture,
      admin,
      "POST",
      `/entries/${await storeRoom(`${first}-20`, "山田倉庫", 35_000)}/correct`,
      {
        reason: "金額と月の誤り",
        bookDate: `${second}-20`,
        memo: "倉庫賃料",
        lines: [
          { accountCode: "rent", side: "debit", amount: 30_000 },
          {
            accountCode: "other_payables",
            subAccountCode: "card-company",
            side: "credit",
            amount: 30_000,
          },
        ],
      },
      crypto.randomUUID(),
    );
    expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
    const reversed = await books(
      fixture,
      admin,
      "POST",
      `/entries/${await storeRoom(`${third}-12`, "誤登録の倉庫", 8_000)}/reverse`,
      { memo: "支払っていない" },
      crypto.randomUUID(),
    );
    expect(reversed.status, JSON.stringify(reversed.body)).toBe(200);

    // The rent of the shop: a fixed entry of the landlord, which each
    // month close posts from the account at みずほ (a shop with two bank
    // accounts names the one that pays).
    const rent = await books(
      fixture,
      admin,
      "POST",
      "/fixed-entries",
      {
        kind: "rent",
        memo: "店舗家賃",
        counterparty: LANDLORD,
        registrationNumber: LANDLORD_T_NUMBER,
        amount: 220_000,
        dayOfMonth: 25,
        firstMonth: first,
        bankSubAccountCode: "bank-mizuho",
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
    // The first year of the books: the opening balances are 当期首残高 of
    // the 株主資本等変動計算書, which a company that starts in the year
    // shows as new shares.
    expect(
      list.value.files.map((each) => [
        each.key,
        each.fileName,
        each.title,
        each.complete,
      ]),
    ).toEqual([
      [
        "statements",
        "HOT010_3.0.csv",
        "財務諸表（貸借対照表・損益計算書・株主資本等変動計算書）",
        [
          "法人名",
          "事業年度（自）",
          "株主資本等変動計算書の当期首残高（設立した年は新株の発行）",
        ],
      ],
      [
        "deposits",
        "HOI010_4.0.csv",
        "預貯金等の内訳書",
        // Each deposit names its bank, so the person types no column.
        [],
      ],
      [
        "payables",
        "HOI090_5.0.csv",
        "買掛金（未払金・未払費用）の内訳書",
        ["所在地（住所）"],
      ],
      [
        "rent",
        "HOI150_4.0.csv",
        "地代家賃等の内訳書",
        [
          "地代・家賃の区分",
          "借地（借家）物件の用途",
          "所在地",
          "貸主の所在地（住所）",
        ],
      ],
      [
        "personnel",
        "HOI141_5.0.csv",
        "役員給与等の内訳書（人件費の内訳）",
        ["総額のうち代表者及びその家族分"],
      ],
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
    const startOf = (kind: string) =>
      records.findIndex((record) => record[0] === "A" && record[1] === kind);
    const plAt = startOf("PL");
    const ssAt = startOf("SS");
    expect(records[plAt + 1]).toEqual(["損益計算書", "", "", "", ""]);
    expect(records[ssAt + 1]).toEqual(["株主資本等変動計算書", "", "", "", ""]);
    const balanceSheet = records.slice(5, plAt);
    const incomeStatement = records.slice(plAt + 2, ssAt);
    const changes = records.slice(ssAt + 2);
    for (const [statement, codeForm] of [
      [balanceSheet, CODE],
      [incomeStatement, CODE],
      [changes, SS_CODE],
    ] as const) {
      let depth = 1;
      statement.forEach(([, amount, kind, level, code], index) => {
        expect(codeForm.test(code!), code).toBe(true);
        expect(kind === "T" ? amount : kind).toBe(kind === "T" ? "" : "1");
        if (kind === "1") expect(/^-?[0-9]{1,15}$/u.test(amount!)).toBe(true);
        expect(Number(level)).toBeGreaterThanOrEqual(2);
        expect(Number(level)).toBeLessThanOrEqual(depth + 1);
        depth = Number(level);
        // A title has an amount other than 0 under it, before the next
        // record at its depth or above.
        if (kind !== "T") return;
        const rest = statement.slice(index + 1);
        const end = rest.findIndex((each) => Number(each[3]) <= depth);
        const under = end === -1 ? rest : rest.slice(0, end);
        expect(
          under.some((each) => each[2] === "1" && each[1] !== "0"),
          code,
        ).toBe(true);
      });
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
    expect(amountOf(incomeStatement, "10F000160")).toBe(statements.netIncome);
    expect(amountOf(incomeStatement, "10D100030")).toBe(2_400_000);
    // The profit before tax, by hand: sales 2,400,000 less the purchases
    // (410,000 × 2 + 180,000) and the costs (900,000 + 750,000 + the rent
    // 690,000 + 12,000 + 33,000).
    expect(amountOf(incomeStatement, "10F000150")).toBe(
      2_400_000 - 1_000_000 - 2_385_000,
    );
    const netIncome = statements.netIncome;
    expect(netIncome).toBe(
      -985_000 - (amountOf(incomeStatement, "10F100070") || 0),
    );

    // The net assets in the items of 会社計算規則 第76条: 株主資本 holds
    // 資本金 and 利益剰余金, whose その他利益剰余金 holds 繰越利益剰余金
    // (第5項, 第6項); the books have no other equity, so 株主資本合計 is
    // 純資産合計. 繰越利益剰余金 is the result of the first year.
    const netAssets = balanceSheet.slice(
      balanceSheet.findIndex((record) => record[4] === "10C000010"),
    );
    expect(netAssets).toEqual([
      ["純資産の部", "", "T", "2", "10C000010"],
      ["株主資本", "", "T", "3", "10C100010"],
      ["資本金", "6000000", "1", "4", "10C110010"],
      ["利益剰余金", "", "T", "4", "10C130010"],
      ["その他利益剰余金", "", "T", "5", "10C130030"],
      ["繰越利益剰余金", String(netIncome), "1", "6", "10C130370"],
      ["利益剰余金合計", String(netIncome), "1", "5", "10C130390"],
      ["株主資本合計", String(6_000_000 + netIncome), "1", "4", "10C100040"],
      ["純資産合計", String(6_000_000 + netIncome), "1", "2", "10C000030"],
      ["負債純資産合計", String(statements.totalAssets), "1", "2", "10C000040"],
    ]);
    expect(lineAmount(statements, "retained_earnings")).toBe(netIncome);
    expect(lineAmount(statements, "total_net_assets")).toBe(
      6_000_000 + netIncome,
    );

    // The 株主資本等変動計算書 (会社計算規則 第96条): for each item the
    // balance at the start, each change with its cause and the balance at
    // the end. The opening balances are the start of the first year; the
    // one change is the result of the year (当期純利益).
    const yearResult = (block: string, depth: number) => [
      ["当期首残高", "0", "1", String(depth + 1), `SS${block}01`],
      ["当期変動額", "", "T", String(depth + 1), `SS${block}02`],
      ["当期純利益", String(netIncome), "1", String(depth + 2), `SS${block}06`],
      [
        "当期変動額合計",
        String(netIncome),
        "1",
        String(depth + 2),
        `SS${block}98`,
      ],
      ["当期末残高", String(netIncome), "1", String(depth + 1), `SS${block}99`],
    ];
    const withCapital = (rows: string[][]) =>
      rows.map(([name, amount, kind, depth, code]) => [
        name!,
        name === "当期首残高" || name === "当期末残高"
          ? String(Number(amount) + 6_000_000)
          : amount!,
        kind!,
        depth!,
        code!,
      ]);
    expect(changes).toEqual([
      ["株主資本", "", "T", "2", "SS0100"],
      ["資本金", "", "T", "3", "SS0200"],
      ["当期首残高", "6000000", "1", "4", "SS0201"],
      ["当期末残高", "6000000", "1", "4", "SS0299"],
      ["利益剰余金", "", "T", "3", "SS0700"],
      ["その他利益剰余金", "", "T", "4", "SS0900"],
      ["繰越利益剰余金", "", "T", "5", "SS2000"],
      ...yearResult("20", 5),
      ["利益剰余金合計", "", "T", "4", "SS2100"],
      ...yearResult("21", 4),
      ["株主資本合計", "", "T", "3", "SS2300"],
      ...withCapital(yearResult("23", 3)),
      ["純資産合計", "", "T", "2", "SS3100"],
      ...withCapital(yearResult("31", 2)),
    ]);
    // The statement agrees with the engine's changes of each equity
    // account, and its end with the balance sheet.
    expect(
      statements.equity.map((each) => [
        each.accountCode,
        each.opening,
        each.change,
        each.netIncome,
        each.closing,
      ]),
    ).toEqual([
      ["capital_stock", 0, 6_000_000, 0, 6_000_000],
      ["retained_earnings", 0, 0, netIncome, netIncome],
    ]);
    expect(amountOf(changes, "SS3199")).toBe(
      amountOf(balanceSheet, "10C000030"),
    );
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
        ["地代家賃", "690000", "10E200720"],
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

    // HOI010: eight fields; each bank account with its parts, and the total
    // of the page, which is 普通預金.
    const deposits = rows(texts.get("deposits")!);
    for (const record of deposits) expect(record).toHaveLength(8);
    const depositsBalance = accountPart(
      statements,
      "cash_and_deposits",
      "ordinary_deposits",
    );
    expect(deposits).toEqual([
      ["1", "0", "三井住友銀行", "渋谷支店", "普通", "1234567", "5550000", ""],
      ["1", "0", "みずほ銀行", "新宿支店", "当座預金", "7654321", "340000", ""],
      ["1", "1", "", "", "", "", String(depositsBalance), ""],
    ]);
    expect(5_550_000 + 340_000).toBe(depositsBalance);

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
    // The card's charges: the advertisement and the corrected rent of the
    // store room (33,000 + 30,000); the reversed rents add nothing.
    expect(
      payables.slice(2, 4).map((record) => [record[2], record[7], record[8]]),
    ).toEqual([
      ["未払金", "63000", "カード利用代金"],
      ["未払金", "12000", "立替経費"],
    ]);
    expect(payables[3]![5]).not.toBe("");
    expect(payables[4]).toEqual(["9-1", "1", "", "", "", "", "", "875000", ""]);
    expect(620_000 + 180_000).toBe(lineAmount(statements, "accounts_payable"));
    expect(63_000 + 12_000).toBe(lineAmount(statements, "other_payables"));

    // HOI150 (15-1): nineteen fields; the landlord with its T-number and
    // the store room, each with the months of its rent in 令和. The store
    // room's rent is the corrected entry of the second month only: its
    // reversed entry of the first month is in no row, nor is the rent that
    // the person reversed. The sum is 地代家賃 of the statements.
    const rentRows = rows(texts.get("rent")!);
    const reiwa = (date: string) => [
      "5",
      String(Number(date.slice(0, 4)) - 2018),
      date.slice(5, 7),
      date.slice(8, 10),
    ];
    const rentRow = (
      tNumber: string,
      lessor: string,
      from: string,
      to: string,
      amount: number,
    ) => [
      "15-1",
      "0",
      "",
      "",
      "",
      tNumber,
      "",
      lessor,
      "",
      ...reiwa(`${from}-01`),
      ...reiwa(ledgerLastDay(to)),
      String(amount),
      "",
    ];
    expect(rentRows).toEqual([
      rentRow(LANDLORD_T_NUMBER.slice(1), LANDLORD, first, third, 660_000),
      rentRow("", "山田倉庫", second, second, 30_000),
    ]);
    expect(texts.get("rent")).not.toContain("誤登録の倉庫");
    expect(660_000 + 30_000).toBe(
      accountPart(statements, "selling_and_administrative", "rent"),
    );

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

    // After the year close, the person reverses the landlord's rent of the
    // last month. That month is closed, so the reversal is in this month:
    // the next business year. The closed year keeps its rent sheet; the
    // rent sheet of the next year holds the reversal, as its statements do.
    const thirdEntries = await ledger.listEntries(booksId, { month: third });
    if (!thirdEntries.ok) throw new Error(JSON.stringify(thirdEntries));
    const landlordRent = thirdEntries.value.entries.find(
      (each) =>
        each.counterparty === LANDLORD &&
        each.lines.some((line) => line.accountCode === "rent"),
    );
    if (landlordRent === undefined) throw new Error("No rent of the landlord");
    const lateReversal = await books(
      fixture,
      admin,
      "POST",
      `/entries/${landlordRent.entryId}/reverse`,
      { memo: "家賃の二重計上" },
      crypto.randomUUID(),
    );
    expect(lateReversal.status, JSON.stringify(lateReversal.body)).toBe(200);
    const closedRent = await download(
      fixture,
      admin,
      `/years/${year}/files/rent.csv`,
    );
    expect(new Uint8Array(await closedRent.arrayBuffer())).toEqual(
      downloads.get("HOI150_4.0.csv"),
    );
    const nextStatements = (await yearView(fixture, admin, thisMonth))
      .statements;
    expect(
      accountPart(nextStatements, "selling_and_administrative", "rent"),
    ).toBe(-220_000);
    const nextRent = await download(
      fixture,
      admin,
      `/years/${thisMonth}/files/rent.csv`,
    );
    expect(nextRent.status).toBe(200);
    const nextRentText = new TextDecoder("shift_jis").decode(
      await nextRent.arrayBuffer(),
    );
    expect(rows(nextRentText)).toEqual([
      rentRow(
        LANDLORD_T_NUMBER.slice(1),
        LANDLORD,
        thisMonth,
        thisMonth,
        -220_000,
      ),
    ]);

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
      nextYear: {
        year: thisMonth,
        rent: nextRentText.split("\r\n").slice(0, -1),
      },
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
