// Plan 110 phase 7, part 2: the bank and card statements and the wages. A
// café with Square, its books and its supplier closes last month through
// product routes. The admin names the shop's bank account and its card (the
// card closes on the 15th). In the month: Square pays a card charge, the
// rent is a fixed entry, the dairy sends two bills that one transfer pays
// with its fee, a receipt is paid by card, cash goes from the safe to the
// bank, KOMOJU pays its sales, a pay run is in the payroll file, and one
// bank line has no entry.
//
// The payroll file posts one entry for the run; the same file again posts
// nothing. The bank file comes from the bank in Shift_JIS, with a line of
// the account above its header: the payout, the run and the cash match, the
// transfer posts the payment of the two bills with its fee and clears them,
// the rent waits for the month close, the KOMOJU line waits for its fee and
// the line with no entry waits for a person. A second upload adds no line;
// a file with no balance column and a file that does not continue from the
// last balance are refused. The card file has columns that Pantry does not
// know: the admin maps them one time, and its line matches the receipt; a
// second card file uses the kept map. The admin answers No receipt for the
// line with no entry and enters the fee of KOMOJU, so 売掛金 of KOMOJU is
// back to 0. The month close passes its bank and card checks, matches the
// rent line to the rent that it posts, and keeps the statement figures in
// its proof. Square is a fake that only answers. The artifact is
// `output/plan-110/statements.json`.
import { env, exports } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  parseBooksMonthCloseResult,
  parseBooksMonthCloseView,
  type BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  parseBooksPayrollResult,
  parseBooksStatementAccounts,
  parseBooksStatementUploadResult,
  parseBooksStatementView,
  type BooksStatementColumns,
  type BooksStatementUploadResult,
  type BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  ledgerLocalDate,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import { writeArtifact } from "./bake-support";
import { previousMonth } from "./books-pack-support";
import { addReceipt, books, draftOf, month, photo } from "./books-support";
import { required } from "./cafe-order-support";
import {
  commerceClient,
  commerceHeaders,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { chatFixture, type Member } from "./memory-support";
import { network } from "./network";
import {
  FakeSquare,
  SQUARE,
  connectSquare,
  openCafeCounter,
  refreshResources,
  squareAccount,
  useSquareProduction,
} from "./square-cafe-support";

const OPEN = { closed: false, opensAtMinute: 0, closesAtMinute: 1440 };
const HOURS = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
  specialDays: [],
};
const DAIRY = "hinata-dairy";

/** The Shift_JIS bytes of the Japanese words of the bank's file. */
const SHIFT_JIS: Readonly<Record<string, string>> = {
  日付: "93fa9574",
  摘要: "93459776",
  お引出し: "82a888f88f6f82b5",
  お預入れ: "82a8976193fc82ea",
  残高: "8e638d82",
  口座: "8cfb8dc0",
  "みずほ銀行 普通 1234567": "82dd82b882d98be28d7320958192ca2031323334353637",
  "ATM ご入金": "41544d2082b293fc8be0",
  "振込 ヒナタデイリー": "90558d9e2083718369835e83668343838a815b",
  "ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ": "b6ccdebcb7b6deb2bcac20c5bfdec9bcadafb7dd",
  給与振込: "8b8b975e90558d9e",
  "振込 ｺﾓｼﾞｭ": "90558d9e20bad3bcdead",
  "振込 スクエア": "90558d9e208358834e83478341",
  "振込 キヨスミビル": "90558d9e20834c83888358837e8372838b",
};

/** A CSV file in Shift_JIS, as a Japanese bank writes it: each cell quoted, CRLF. */
function shiftJisCsv(rows: readonly (readonly string[])[]): Uint8Array {
  const bytes: number[] = [];
  const ascii = (text: string) => {
    for (const char of text) {
      const code = char.charCodeAt(0);
      if (code > 0x7f) throw new Error(`No Shift_JIS bytes for ${text}`);
      bytes.push(code);
    }
  };
  for (const row of rows) {
    row.forEach((cell, index) => {
      if (index > 0) ascii(",");
      ascii('"');
      const known = SHIFT_JIS[cell];
      if (known === undefined) ascii(cell);
      else
        for (let at = 0; at < known.length; at += 2)
          bytes.push(Number.parseInt(known.slice(at, at + 2), 16));
      ascii('"');
    });
    ascii("\r\n");
  }
  return new Uint8Array(bytes);
}

/** A CSV file in UTF-8 with a byte order mark, as a card company writes it. */
function utf8Csv(rows: readonly (readonly string[])[]): Uint8Array {
  const line = (row: readonly string[]) =>
    row.map((cell) => `"${cell}"`).join(",");
  return new TextEncoder().encode(`﻿${rows.map(line).join("\r\n")}\r\n`);
}

/** A form with a CSV file, as the Close sheet sends it. */
async function uploadForm(
  shop: Readonly<{ organisationId: OrganisationId }>,
  person: Member,
  path: string,
  file: Uint8Array,
  name: string,
  fields: Readonly<Record<string, unknown>> = {},
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("file", new File([file], name, { type: "text/csv" }));
  for (const [field, value] of Object.entries(fields))
    form.set(field, JSON.stringify(value));
  const headers = commerceHeaders(person.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `${controlBase(shop.organisationId)}/books${path}`,
    { method: "POST", headers, body: form },
  );
  return { status: response.status, body: await response.json() };
}

it(
  "keeps each bank and card line once, matches it to its entry or posts it by its rule, waits for a person on a line with no entry, posts a pay run once, and closes the month with the bank and card figures in its proof",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const square = new FakeSquare();
    network.use(
      http.all(`${SQUARE}/*`, ({ request }) => square.answer(request)),
    );
    const sandboxApplication = useSquareProduction();
    try {
      const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
      const closing = previousMonth(today.slice(0, 7));
      const on = (day: number) => `${closing}-${String(day).padStart(2, "0")}`;
      const slash = (day: number) => on(day).replaceAll("-", "/");

      // 1. A café with Square, its hours, its people and its supplier.
      const client = await commerceClient(
        `statements-cafe-${crypto.randomUUID()}`,
      );
      const organisationId = await commerceWorkspace(
        client,
        "Statements café",
        "production",
      );
      await ensureCreatedOrganisationActor({
        env,
        organisationId,
        now: Date.now(),
      });
      const merchantId = `merchant_statements_${crypto.randomUUID().replaceAll("-", "")}`;
      await connectCommerceFixture(
        organisationId,
        client.identity.userId,
        merchantId,
        { environment: "production" },
      );
      await openCafeCounter(organisationId, merchantId, client);
      await connectSquare(organisationId, client.session);
      await refreshResources(
        organisationId,
        client.session,
        await squareAccount(organisationId),
      );
      const fixture = await chatFixture(organisationId, client);
      const owner = fixture.author;
      const admin = fixture.reviewer;
      const operatorCommerce = createCommerceClient(env, undefined, {
        kind: "operator",
      });
      if (operatorCommerce === null) throw new Error("No Commerce client");
      await required(
        operatorCommerce.setShopHours(merchantId, { hours: HOURS }),
      );
      const shop = { organisationId, owner };
      const commerce = (path: string, body: unknown) =>
        send(
          `${controlBase(organisationId)}/commerce/${path}`,
          owner.session,
          "POST",
          body,
        );
      const purchasing = await commerce("purchasing/activate", {});
      expect(purchasing.status, JSON.stringify(purchasing.body)).toBe(200);
      const supplier = await commerce("suppliers", {
        supplierId: DAIRY,
        displayName: "Hinata Dairy",
        legalName: "Hinata Dairy KK",
        countryCode: "JP",
        contactName: null,
        email: null,
        phone: null,
        leadTimeDays: 2,
        minimumOrderQuantity: null,
        minimumOrderUnit: null,
        purchasingNotes: null,
        inventoryItemIds: ["inventory_butter"],
      });
      expect(supplier.status, JSON.stringify(supplier.body)).toBe(200);

      // 2. The books from last month: ¥1,000,000 in the bank and ¥100,000
      //    in the safe. The admin names the bank account and the card.
      const setUp = await books(shop, owner, "POST", "/setup", {
        form: "company",
        businessYearStartMonth: Number(closing.slice(5)),
        firstMonth: closing,
        taxMethod: "standard",
        openingMemo: "Opening balances",
        openingLines: [
          {
            accountCode: "cash",
            subAccountCode: "safe",
            side: "debit",
            amount: 100_000,
          },
          {
            accountCode: "ordinary_deposits",
            side: "debit",
            amount: 1_000_000,
          },
          { accountCode: "capital_stock", side: "credit", amount: 1_100_000 },
        ],
      });
      expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
      const named = async (body: unknown) => {
        const added = await books(
          shop,
          admin,
          "POST",
          "/statement-accounts",
          body,
        );
        expect(added.status, JSON.stringify(added.body)).toBe(200);
        const parsed = parseBooksStatementAccounts(added.body);
        if (!parsed.ok) throw new Error(JSON.stringify(added.body));
        return parsed.value.accounts;
      };
      await named({ kind: "bank", name: "みずほ銀行 普通" });
      const accounts = await named({
        kind: "card",
        name: "三井住友カード",
        closingDay: 15,
      });
      expect(
        accounts.map((each) => [
          each.kind,
          each.subAccountCode,
          each.closingDay,
        ]),
      ).toEqual([
        ["bank", "bank-1", null],
        ["card", "card-1", 15],
      ]);
      const cardWithoutDay = await books(
        shop,
        admin,
        "POST",
        "/statement-accounts",
        { kind: "card", name: "JCB" },
      );
      expect(cardWithoutDay.status).toBe(422);

      // 3. The month: Square pays a charge less its fee on the 25th; the
      //    rent is a fixed entry of the 25th; the dairy's two bills; a
      //    receipt paid by the shop's card on the 8th.
      square.pay({
        id: "po_statements",
        status: "PAID",
        arrivalDate: on(25),
        createdAt: `${on(24)}T00:00:00.000Z`,
        entries: [{ type: "CHARGE", gross: 3_000, fee: 98 }],
      });
      const rent = await books(
        shop,
        admin,
        "POST",
        "/fixed-entries",
        {
          kind: "rent",
          memo: "Rent of the shop",
          counterparty: "Kiyosumi Building",
          amount: 110_000,
          dayOfMonth: 25,
          firstMonth: closing,
        },
        "statements-journey-rent",
      );
      expect(rent.status, JSON.stringify(rent.body)).toBe(200);
      for (const [day, amount] of [
        [2, 22_000],
        [3, 11_000],
      ] as const) {
        const bill = await books(
          shop,
          admin,
          "POST",
          "/bills",
          {
            bookDate: on(day),
            supplierId: DAIRY,
            memo: "Milk and cream",
            lines: [
              {
                accountCode: "purchases",
                taxCategory: "purchase_8_reduced",
                amount,
              },
            ],
          },
          `statements-journey-bill-${day}`,
        );
        expect(bill.status, JSON.stringify(bill.body)).toBe(200);
      }
      const receipt = await addReceipt(
        shop,
        admin,
        photo(1_200, 1_600, 11),
        on(8),
        "card",
      );
      expect(receipt.status, JSON.stringify(receipt.body)).toBe(200);
      const receiptRow = draftOf(receipt.body);
      expect(receiptRow.lines[1]).toMatchObject({
        accountCode: "other_payables",
        subAccountCode: "card-1",
      });
      const confirmed = await confirmRow(shop, admin, receiptRow.draftId, {
        bookDate: on(8),
        memo: "Baking paper",
        counterparty: "AMAZON.CO.JP",
        lines: [
          { accountCode: "supplies", side: "debit", amount: 4_378 },
          {
            accountCode: "other_payables",
            subAccountCode: "card-1",
            side: "credit",
            amount: 4_378,
          },
        ],
      });
      const cardReceipt = confirmed.entryId!;

      // 4. The payroll file: one pay run, posted once.
      const payroll = utf8Csv([
        [
          "支給日",
          "支給回",
          "総支給額",
          "源泉所得税",
          "社会保険料",
          "住民税",
          "差引支給額",
        ],
        [slash(20), "1", "250000", "8000", "37000", "20000", "185000"],
      ]);
      const paidFrom = { paidFrom: { kind: "bank", subAccountCode: "bank-1" } };
      const run = await uploadForm(
        shop,
        admin,
        "/payroll",
        payroll,
        "payroll.csv",
        { request: paidFrom },
      );
      expect(run.status, JSON.stringify(run.body)).toBe(200);
      const pay = parseBooksPayrollResult(run.body);
      if (!pay.ok) throw new Error(JSON.stringify(run.body));
      expect([pay.value.posted, pay.value.inBooks]).toEqual([1, 0]);
      const payEntry = await entryOf(shop, owner, pay.value.runs[0]!.entryId);
      expect(linesOf(payEntry)).toEqual([
        ["salaries", null, "debit", 250_000],
        ["deposits_received", "withholding_tax", "credit", 8_000],
        ["deposits_received", "social_insurance", "credit", 37_000],
        ["deposits_received", "resident_tax", "credit", 20_000],
        ["ordinary_deposits", "bank-1", "credit", 185_000],
      ]);
      const runAgain = await uploadForm(
        shop,
        admin,
        "/payroll",
        payroll,
        "payroll.csv",
        { request: paidFrom },
      );
      const payAgain = parseBooksPayrollResult(runAgain.body);
      if (!payAgain.ok) throw new Error(JSON.stringify(runAgain.body));
      expect([payAgain.value.posted, payAgain.value.inBooks]).toEqual([0, 1]);

      // 5. The bank file in Shift_JIS, with the account above its header.
      const bankRows = [
        ["口座", "みずほ銀行 普通 1234567"],
        ["日付", "摘要", "お引出し", "お預入れ", "残高"],
        [slash(5), "ATM ご入金", "", "50,000", "1,050,000"],
        [slash(10), "振込 ヒナタデイリー", "33,220", "", "1,016,780"],
        [slash(12), "ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ", "4,400", "", "1,012,380"],
        [slash(20), "給与振込", "185,000", "", "827,380"],
        [slash(24), "振込 ｺﾓｼﾞｭ", "", "9,700", "837,080"],
        [slash(25), "振込 スクエア", "", "2,902", "839,982"],
        [slash(25), "振込 キヨスミビル", "110,000", "", "729,982"],
      ];
      const bankFile = shiftJisCsv(bankRows);
      const statementPath = `/statements/bank-1/${closing}`;
      const first = await upload(shop, admin, statementPath, bankFile);
      if (first.outcome !== "read") throw new Error("The bank file waits");
      expect(first).toMatchObject({
        added: 7,
        known: 0,
        matched: 4,
        waiting: 2,
      });
      const states = (statement: BooksStatementView) =>
        statement.lines.map((line) => [line.text, line.state]);
      expect(states(first.statement)).toEqual([
        ["ATM ご入金", "matched"],
        ["振込 ヒナタデイリー", "matched"],
        ["ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ", "waiting"],
        ["給与振込", "matched"],
        ["振込 ｺﾓｼﾞｭ", "fee"],
        ["振込 スクエア", "matched"],
        ["振込 キヨスミビル", "at_close"],
      ]);
      expect(first.statement.closingBalance).toBe(729_982);
      const line = (statement: BooksStatementView, text: string) =>
        statement.lines.find((each) => each.text === text)!;
      // The transfer posted the payment of both bills with its fee, and
      // cleared them: the dairy has no open bill.
      const transfer = await entryOf(
        shop,
        owner,
        line(first.statement, "振込 ヒナタデイリー").entries[0]!.entryId,
      );
      expect(linesOf(transfer)).toEqual([
        ["accounts_payable", `supplier-${DAIRY}`, "debit", 33_000],
        ["fees", null, "debit", 220],
        ["ordinary_deposits", "bank-1", "credit", 33_220],
      ]);
      const openBills = await books(
        shop,
        owner,
        "GET",
        `/open-items?accountCode=accounts_payable&subAccountCode=supplier-${DAIRY}`,
      );
      expect(openBills.body).toMatchObject({ items: [] });
      const deposit = await entryOf(
        shop,
        owner,
        line(first.statement, "ATM ご入金").entries[0]!.entryId,
      );
      expect(linesOf(deposit)).toEqual([
        ["cash", "safe", "credit", 50_000],
        ["ordinary_deposits", "bank-1", "debit", 50_000],
      ]);
      expect(line(first.statement, "振込 スクエア").entries[0]!.memo).toBe(
        `Square 入金 ${on(25)}`,
      );
      expect(line(first.statement, "給与振込").entries[0]!.entryId).toBe(
        payEntry.entryId,
      );

      // 6. A second upload adds no line; a file with no balance column and
      //    a file that does not continue from the last balance are refused.
      const again = await upload(shop, admin, statementPath, bankFile);
      expect(again).toMatchObject({ outcome: "read", added: 0, known: 7 });
      const noBalance = await uploadForm(
        shop,
        admin,
        statementPath,
        utf8Csv([
          ["日付", "摘要", "お引出し", "お預入れ"],
          [slash(28), "振込", "", "1,000"],
        ]),
        "no-balance.csv",
      );
      expect(noBalance.status).toBe(422);
      expect(noBalance.body).toMatchObject({ error: "statement_no_balance" });
      const gap = await uploadForm(
        shop,
        admin,
        statementPath,
        utf8Csv([
          ["日付", "摘要", "お引出し", "お預入れ", "残高"],
          [slash(28), "振込", "", "1,000", "999,999"],
        ]),
        "gap.csv",
      );
      expect(gap.status).toBe(422);
      expect(gap.body).toMatchObject({ error: "statement_lines_invalid" });

      // 7. The card file has columns that Pantry does not know: the admin
      //    maps them one time; its line matches the receipt paid by card.
      const cardFile = utf8Csv([
        ["取扱日", "ご利用内容", "請求額"],
        [slash(8), "AMAZON.CO.JP", "4,378"],
      ]);
      const cardPath = `/statements/card-1/${closing}`;
      const unknown = await upload(shop, admin, cardPath, cardFile);
      expect(unknown).toMatchObject({
        outcome: "columns_needed",
        headers: ["取扱日", "ご利用内容", "請求額"],
      });
      const columns: BooksStatementColumns = {
        date: "取扱日",
        text: "ご利用内容",
        moneyOut: null,
        moneyIn: null,
        amount: "請求額",
        balance: null,
      };
      const card = await upload(shop, admin, cardPath, cardFile, columns);
      if (card.outcome !== "read") throw new Error("The card file waits");
      expect(card).toMatchObject({ added: 1, matched: 1, waiting: 0 });
      expect(card.statement.lines[0]!.entries[0]!.entryId).toBe(cardReceipt);
      expect([card.statement.from, card.statement.to]).toEqual([
        `${previousMonth(closing)}-16`,
        on(15),
      ]);
      const cardAgain = await upload(shop, admin, cardPath, cardFile);
      expect(cardAgain).toMatchObject({ outcome: "read", added: 0, known: 1 });

      // 8. The line with no entry: the admin answers No receipt. KOMOJU's
      //    sales of the month are in 売掛金; the admin enters the fee of its
      //    statement, and 売掛金 of KOMOJU is back to 0.
      const nazono = line(first.statement, "ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ");
      const noReceipt = await books(
        shop,
        admin,
        "POST",
        "/no-receipt",
        {
          bookDate: on(12),
          payee: "Nazono Collection",
          purpose: "Repair of the shop sign",
          amount: 4_400,
          accountCode: "supplies",
          paidBy: "drawer",
          statementLineId: nazono.lineId,
        },
        "statements-journey-no-receipt",
      );
      expect(noReceipt.status, JSON.stringify(noReceipt.body)).toBe(200);
      const expense = noReceipt.body as LedgerEntry;
      expect(expense.source).toEqual({
        kind: "statement_line",
        id: nazono.lineId,
      });
      expect(linesOf(expense)).toEqual([
        ["ordinary_deposits", "bank-1", "credit", 4_400],
        ["supplies", null, "debit", 4_400],
      ]);
      expect(expense.lines[1]!.invoiceState).not.toBeNull();
      const sales = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate: on(22),
          memo: "KOMOJU sales of the month",
          lines: [
            {
              accountCode: "accounts_receivable",
              subAccountCode: "komoju",
              side: "debit",
              amount: 10_000,
            },
            {
              accountCode: "sales",
              subAccountCode: "online",
              side: "credit",
              amount: 10_000,
            },
          ],
        },
        "statements-journey-komoju-sales",
      );
      expect(sales.status, JSON.stringify(sales.body)).toBe(200);
      const komoju = line(
        await statement(shop, admin, statementPath),
        "振込 ｺﾓｼﾞｭ",
      );
      const fee = await books(
        shop,
        admin,
        "POST",
        `/statement-lines/${komoju.lineId}/fee`,
        { fee: 300, version: komoju.draftVersion },
        "statements-journey-komoju-fee",
      );
      expect(fee.status, JSON.stringify(fee.body)).toBe(200);
      const afterFee = await statement(shop, admin, statementPath);
      const payout = await entryOf(
        shop,
        owner,
        line(afterFee, "振込 ｺﾓｼﾞｭ").entries[0]!.entryId,
      );
      expect(linesOf(payout)).toEqual([
        ["ordinary_deposits", "bank-1", "debit", 9_700],
        ["fees", "komoju", "debit", 300],
        ["accounts_receivable", "komoju", "credit", 10_000],
      ]);
      const trial = await month(shop, owner, closing);
      expect(subBalance(trial.entries, "accounts_receivable", "komoju")).toBe(
        0,
      );
      expect(states(afterFee)).toEqual([
        ["ATM ご入金", "matched"],
        ["振込 ヒナタデイリー", "matched"],
        ["ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ", "matched"],
        ["給与振込", "matched"],
        ["振込 ｺﾓｼﾞｭ", "matched"],
        ["振込 スクエア", "matched"],
        ["振込 キヨスミビル", "at_close"],
      ]);

      // 9. The checks: the bank and the card agree with their statements.
      const checks = await closeView(shop, admin, closing);
      const statementChecks = (view: BooksMonthCloseView) =>
        view.checks
          .filter((each) => each.code === "bank" || each.code === "cards")
          .map((each) => ({
            code: each.code,
            account: each.account?.subAccountCode ?? null,
            state: each.state,
            books: each.books,
            expected: each.expected,
          }));
      expect(statementChecks(checks)).toEqual([
        {
          code: "bank",
          account: "bank-1",
          state: "ok",
          books: 729_982,
          expected: 729_982,
        },
        {
          code: "cards",
          account: "card-1",
          state: "ok",
          books: 4_378,
          expected: 4_378,
        },
      ]);
      expect(
        checks.checks.find((each) => each.code === "nothing_waits")?.state,
      ).toBe("ok");

      // 10. The close posts the rent, matches its bank line, and keeps the
      //     figures of the statements in its proof.
      const closed = await books(
        shop,
        admin,
        "POST",
        `/months/${closing}/close`,
        {
          safeCount: 50_000,
          postSafeDifference: false,
        },
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const result = parseBooksMonthCloseResult(closed.body);
      if (!result.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        result.value.outcome,
        JSON.stringify(result.value.close.checks),
      ).toBe("closed");
      const proof = result.value.close.proof!;
      expect(proof.balances).toEqual([
        {
          accountCode: "cash",
          subAccountCode: "safe",
          balance: 50_000,
          basis: "counted",
        },
        {
          accountCode: "ordinary_deposits",
          subAccountCode: null,
          balance: 729_982,
          basis: "statement",
        },
        {
          accountCode: "other_payables",
          subAccountCode: "card-1",
          balance: -4_378,
          basis: "statement",
          date: on(15),
        },
      ]);
      const afterClose = await statement(shop, admin, statementPath);
      const rentLine = line(afterClose, "振込 キヨスミビル");
      expect(rentLine.state).toBe("matched");
      expect(rentLine.entries[0]!.memo).toBe("Rent of the shop");

      writeArtifact("plan-110/statements.json", {
        status: "passed",
        month: closing,
        bankFile: {
          encoding: "Shift_JIS",
          first: {
            added: first.added,
            matched: first.matched,
            waiting: first.waiting,
          },
          again: { added: 0, known: 7 },
          refused: [
            (noBalance.body as { code?: string }).code,
            (gap.body as { code?: string }).code,
          ],
        },
        cardFile: {
          columnsAsked: unknown.outcome === "columns_needed",
          period: [card.statement.from, card.statement.to],
          again: { added: 0, known: 1 },
        },
        payroll: { posted: pay.value.posted, again: payAgain.value.inBooks },
        lines: afterClose.lines.map((each) => ({
          date: each.date,
          text: each.text,
          amount: each.amount,
          balance: each.balance,
          state: each.state,
          entries: each.entries.map((entry) => entry.memo),
        })),
        close: { outcome: result.value.outcome, proof },
      });
    } finally {
      sandboxApplication();
    }
  },
);

async function upload(
  shop: Readonly<{ organisationId: OrganisationId }>,
  person: Member,
  path: string,
  file: Uint8Array,
  columns?: BooksStatementColumns,
): Promise<BooksStatementUploadResult> {
  const sent = await uploadForm(
    shop,
    person,
    path,
    file,
    "statement.csv",
    columns === undefined ? {} : { columns },
  );
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  const parsed = parseBooksStatementUploadResult(sent.body);
  if (!parsed.ok) throw new Error(JSON.stringify(sent.body));
  return parsed.value;
}

async function statement(
  shop: Readonly<{ organisationId: OrganisationId; owner: Member }>,
  person: Member,
  path: string,
): Promise<BooksStatementView> {
  const read = await books(shop, person, "GET", path);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksStatementView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

async function closeView(
  shop: Readonly<{ organisationId: OrganisationId; owner: Member }>,
  person: Member,
  value: string,
): Promise<BooksMonthCloseView> {
  const read = await books(shop, person, "GET", `/months/${value}/close`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksMonthCloseView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

/** Confirms a row with the version that the month shows now. */
async function confirmRow(
  shop: Readonly<{ organisationId: OrganisationId; owner: Member }>,
  person: Member,
  draftId: string,
  request: Readonly<{
    bookDate: string;
    memo: string;
    counterparty: string;
    lines: readonly unknown[];
  }>,
) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const waiting = (
      await month(shop, shop.owner, request.bookDate.slice(0, 7))
    ).drafts.find((each) => each.draftId === draftId);
    if (waiting === undefined) throw new Error("The row is gone");
    const confirmed = await books(
      shop,
      person,
      "POST",
      `/drafts/${draftId}/confirm`,
      { version: waiting.version, ...request },
    );
    if (confirmed.status === 200) return draftOf(confirmed.body);
    // A read of the photo may give the row a new version first.
    expect(confirmed.body).toMatchObject({ error: "decision_stale" });
  }
  throw new Error("The row did not confirm");
}

/** An entry of the month to close, as the month view gives it. */
async function entryOf(
  shop: Readonly<{ organisationId: OrganisationId; owner: Member }>,
  person: Member,
  entryId: string,
): Promise<LedgerEntry> {
  const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
  const found = (
    await month(shop, person, previousMonth(today.slice(0, 7)))
  ).entries.find((each) => each.entryId === entryId);
  if (found === undefined) throw new Error(`No entry ${entryId}`);
  return found;
}

function linesOf(entry: LedgerEntry) {
  return entry.lines.map((each) => [
    each.accountCode,
    each.subAccountCode,
    each.side,
    each.amount,
  ]);
}

function subBalance(
  entries: readonly LedgerEntry[],
  accountCode: string,
  subAccountCode: string,
): number {
  return entries
    .flatMap((entry) => entry.lines)
    .filter(
      (each) =>
        each.accountCode === accountCode &&
        each.subAccountCode === subAccountCode,
    )
    .reduce(
      (sum, each) => sum + (each.side === "debit" ? each.amount : -each.amount),
      0,
    );
}
