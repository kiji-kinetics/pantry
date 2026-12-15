// Plan 110: the banks of the setup. A shop with two bank accounts starts its
// books in the month before this one. In the setup the owner names the bank
// of each bank balance: 三井住友銀行 本店 ¥600,000 and ゆうちょ銀行 ¥400,000,
// against ¥1,000,000 of capital. A setup that names one bank twice is
// refused, and so is an opening line that names a third bank that the setup
// does not name: each leaves the books not set up, and the corrected setup
// then sets them up.
//
// The Close sheet lists both banks with the names that the owner typed. The
// admin pays the rent from the first bank and uploads its statement, whose
// line matches the rent. The month closes with each bank in its own
// account: the first bank passes against its statement, the second waits
// for its statement, and no yen of 普通預金 is outside the two banks. A
// bank that the admin names later takes the next code. The artifact is
// `output/plan-110/opening-banks.json`.
import { expect, it } from "vitest";
import {
  parseBooksMonthCloseResult,
  parseBooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import { parseBooksStatementAccounts } from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  ledgerLocalDate,
  ledgerPreviousMonth,
} from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { books, uploadStatement, utf8Csv, view } from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

const SMBC = "三井住友銀行 本店";
const YUCHO = "ゆうちょ銀行";

it(
  "sets up the books with the bank of each opening bank balance, refuses a setup with a bank named twice or a bank it does not name, and closes the month with each bank in its own account",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "opening-banks-admin",
      "admin",
    );
    const shop = { organisationId: fixture.organisationId, owner };
    const month = ledgerPreviousMonth(
      ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo").slice(0, 7),
    );
    const setup = (
      banks: readonly string[],
      secondBank: string,
    ): Record<string, unknown> => ({
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: month,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      banks,
      openingLines: [
        {
          accountCode: "ordinary_deposits",
          subAccountCode: "bank-1",
          side: "debit",
          amount: 600_000,
        },
        {
          accountCode: "ordinary_deposits",
          subAccountCode: secondBank,
          side: "debit",
          amount: 400_000,
        },
        { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
      ],
    });

    // 1. One bank named twice: refused before the books exist.
    const twice = await books(
      shop,
      owner,
      "POST",
      "/setup",
      setup([SMBC, ` ${SMBC} `], "bank-2"),
    );
    expect(twice.status, JSON.stringify(twice.body)).toBe(422);
    expect((await view(shop, owner)).state).toBe("not_set_up");

    // 2. A balance in a third bank that the setup does not name: the engine
    //    refuses the whole setup, and the books stay not set up.
    const unnamed = await books(
      shop,
      owner,
      "POST",
      "/setup",
      setup([SMBC, YUCHO], "bank-3"),
    );
    expect(unnamed.status, JSON.stringify(unnamed.body)).toBe(422);
    expect(unnamed.body).toMatchObject({ error: "sub_account_unknown" });
    expect((await view(shop, owner)).state).toBe("not_set_up");

    // 3. The corrected setup sets up the books with both banks.
    const setUp = await books(
      shop,
      owner,
      "POST",
      "/setup",
      setup([SMBC, YUCHO], "bank-2"),
    );
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    expect((await view(shop, owner)).state).toBe("set_up");

    // 4. The Close sheet knows both banks by the names that the owner typed.
    const listed = await books(shop, admin, "GET", "/statement-accounts");
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    const accounts = parseBooksStatementAccounts(listed.body);
    if (!accounts.ok) throw new Error(JSON.stringify(listed.body));
    expect(
      accounts.value.accounts.map((each) => [
        each.subAccountCode,
        each.kind,
        each.nameJa,
      ]),
    ).toEqual([
      ["bank-1", "bank", SMBC],
      ["bank-2", "bank", YUCHO],
    ]);

    // 5. The rent leaves the first bank, and its statement shows it.
    const rent = await books(
      shop,
      admin,
      "POST",
      "/entries",
      {
        bookDate: `${month}-25`,
        memo: "Rent",
        lines: [
          { accountCode: "rent", side: "debit", amount: 50_000 },
          {
            accountCode: "ordinary_deposits",
            subAccountCode: "bank-1",
            side: "credit",
            amount: 50_000,
          },
        ],
      },
      "opening-banks-rent",
    );
    expect(rent.status, JSON.stringify(rent.body)).toBe(200);
    const uploaded = await uploadStatement(
      shop,
      admin,
      `/statements/bank-1/${month}`,
      utf8Csv([
        ["日付", "摘要", "お引出し", "お預入れ", "残高"],
        [
          `${month.replace("-", "/")}/25`,
          "振込 サクラエステート",
          "50000",
          "",
          "550000",
        ],
      ]),
    );
    expect(uploaded).toMatchObject({ outcome: "read", matched: 1 });

    // 6. The checks of the month: each bank on its own, nothing outside.
    const read = await books(shop, admin, "GET", `/months/${month}/close`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const close = parseBooksMonthCloseView(read.body);
    if (!close.ok) throw new Error(JSON.stringify(read.body));
    const bankChecks = close.value.checks
      .filter((each) => each.code === "bank")
      .map((each) => [
        each.account?.nameJa,
        each.state,
        each.books,
        each.expected,
      ]);
    expect(bankChecks).toEqual([
      [SMBC, "ok", 550_000, 550_000],
      [YUCHO, "todo", 400_000, null],
    ]);
    expect(
      close.value.checks
        .filter((each) => each.code === "sub_accounts")
        .map((each) => each.state),
    ).toEqual(["ok"]);

    // 7. The month closes: the second bank only waits for its statement.
    const closed = await books(
      shop,
      admin,
      "POST",
      `/months/${month}/close`,
      { safeCount: 0, postSafeDifference: false },
      `opening-banks-close-${month}`,
    );
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const result = parseBooksMonthCloseResult(closed.body);
    if (!result.ok) throw new Error(JSON.stringify(closed.body));
    expect(
      result.value.outcome,
      JSON.stringify(result.value.close.checks),
    ).toBe("closed");

    // 8. A bank that the admin names later takes the next code.
    const later = await books(shop, admin, "POST", "/statement-accounts", {
      kind: "bank",
      name: "りそな銀行",
    });
    expect(later.status, JSON.stringify(later.body)).toBe(200);
    const after = parseBooksStatementAccounts(later.body);
    if (!after.ok) throw new Error(JSON.stringify(later.body));
    expect(
      after.value.accounts.map((each) => [each.subAccountCode, each.nameJa]),
    ).toEqual([
      ["bank-1", SMBC],
      ["bank-2", YUCHO],
      ["bank-3", "りそな銀行"],
    ]);

    await writeArtifact("plan-110/opening-banks.json", {
      month,
      refused: {
        bankNamedTwice: twice.body,
        bankNotNamed: unnamed.body,
      },
      banks: accounts.value.accounts.map((each) => ({
        subAccountCode: each.subAccountCode,
        name: each.nameJa,
      })),
      checks: close.value.checks.map((each) => ({
        code: each.code,
        state: each.state,
        bank: each.account?.nameJa ?? null,
        books: each.books,
        expected: each.expected,
      })),
      outcome: result.value.outcome,
      laterBank: after.value.accounts.at(-1)?.subAccountCode,
    });
  },
);
