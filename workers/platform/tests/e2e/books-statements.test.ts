// Plan 110 phase 7, part 2: the bank and card statements and the wages. A
// café with Square, its books and its supplier closes last month through
// product routes. The admin names the shop's bank account and its card (the
// card closes on the 15th). In the month: Square pays a card charge, the
// rent is a fixed entry, the dairy sends two bills that one transfer pays
// with its fee, a receipt is paid by card, cash goes from the safe to the
// bank and back by ATM (the amount of a bill), KOMOJU pays its sales with
// the text ご入金, a pay run is in the payroll file, and one bank line has no
// entry.
//
// The payroll file posts one entry for the run; the same file again posts
// nothing. The bank file comes from the bank in Shift_JIS, with a line of
// the account above its header: the payout, the run and the cash match, the
// ATM withdrawal posts as cash and pays no bill, the transfer posts the
// payment of the two bills with its fee and clears them,
// the rent waits for the month close, the KOMOJU line waits for its fee and
// the line with no entry waits for a person. A second upload adds no line;
// a file with no balance column and a file that does not continue from the
// last balance are refused. The card file has columns that Pantry does not
// know: the admin maps them one time, and its line matches the receipt; a
// second card file uses the kept map. The admin answers No receipt for the
// line with no entry and enters the fee of KOMOJU, so 売掛金 of KOMOJU is
// back to 0. The month close passes its bank and card checks, matches the
// rent line to the rent that it posts, and keeps the statement figures in
// its proof. The admin reverses the payment that the transfer rule posted;
// the same file again posts it as the replacement and clears the bills
// again. Square is a fake that only answers. The artifact is
// `output/plan-110/statements.json`.
//
// A second shop, with no Square, has a card that closes on the 15th and
// pays on the 27th of the next month. The bank pays the first cycle on the
// 27th of the month after it, in a file of one day that lists the newest
// line first, with amounts such as `4,000.00`: the payment posts for the
// cycle before (not the one that closed on the 15th of the same month) and
// clears its line, and both months close with their card check. A file
// whose match stopped (the engine did not answer the row of a line) gives
// each line its row when the same file comes again, and the fee of the
// KOMOJU line after 500 open lines posts. Amounts with `+` and `.00` read; a
// lone parenthesis is refused. The artifact is
// `output/plan-110/statements-cycles.json`.
import { env } from "cloudflare:workers";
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
  type BooksStatementColumns,
  type BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import { uploadStatement as uploadStatementWith } from "@kiji-kinetics/area-books/server/statements";
import {
  ledgerLocalDate,
  ledgerPreviousMonth,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import { writeArtifact } from "./bake-support";
import { previousMonth } from "./books-pack-support";
import {
  addReceipt,
  books,
  draftOf,
  ledgerFailing,
  month,
  photo,
  statement,
  uploadForm,
  uploadStatement,
  utf8Csv,
} from "./books-support";
import { required } from "./cafe-order-support";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  chatFixture,
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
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
  ATMお引出し: "41544d82a888f88f6f82b5",
  "振込 ヒナタデイリー": "90558d9e2083718369835e83668343838a815b",
  "ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ": "b6ccdebcb7b6deb2bcac20c5bfdec9bcadafb7dd",
  給与振込: "8b8b975e90558d9e",
  "ｺﾓｼﾞｭ ご入金": "bad3bcdead2082b293fc8be0",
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
        [slash(6), "ATMお引出し", "11,000", "", "1,039,000"],
        [slash(10), "振込 ヒナタデイリー", "33,220", "", "1,005,780"],
        [slash(12), "ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ", "4,400", "", "1,001,380"],
        [slash(20), "給与振込", "185,000", "", "816,380"],
        [slash(24), "ｺﾓｼﾞｭ ご入金", "", "9,700", "826,080"],
        [slash(25), "振込 スクエア", "", "2,902", "828,982"],
        [slash(25), "振込 キヨスミビル", "110,000", "", "718,982"],
      ];
      const bankFile = shiftJisCsv(bankRows);
      const statementPath = `/statements/bank-1/${closing}`;
      const first = await uploadStatement(shop, admin, statementPath, bankFile);
      if (first.outcome !== "read") throw new Error("The bank file waits");
      expect(first).toMatchObject({
        added: 8,
        known: 0,
        matched: 5,
        waiting: 2,
      });
      const states = (statement: BooksStatementView) =>
        statement.lines.map((line) => [line.text, line.state]);
      expect(states(first.statement)).toEqual([
        ["ATM ご入金", "matched"],
        ["ATMお引出し", "matched"],
        ["振込 ヒナタデイリー", "matched"],
        ["ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ", "waiting"],
        ["給与振込", "matched"],
        ["ｺﾓｼﾞｭ ご入金", "fee"],
        ["振込 スクエア", "matched"],
        ["振込 キヨスミビル", "at_close"],
      ]);
      expect(first.statement.closingBalance).toBe(718_982);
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
      // The ATM withdrawal has the amount of the dairy's bill of the 3rd,
      // but its text is cash: it moves money to the safe and pays no bill.
      const withdrawal = await entryOf(
        shop,
        owner,
        line(first.statement, "ATMお引出し").entries[0]!.entryId,
      );
      expect(linesOf(withdrawal)).toEqual([
        ["cash", "safe", "debit", 11_000],
        ["ordinary_deposits", "bank-1", "credit", 11_000],
      ]);
      expect(line(first.statement, "振込 スクエア").entries[0]!.memo).toBe(
        `Square 入金 ${on(25)}`,
      );
      expect(line(first.statement, "給与振込").entries[0]!.entryId).toBe(
        payEntry.entryId,
      );

      // 6. A second upload adds no line; a file with no balance column and
      //    a file that does not continue from the last balance are refused.
      const again = await uploadStatement(shop, admin, statementPath, bankFile);
      expect(again).toMatchObject({ outcome: "read", added: 0, known: 8 });

      // 6b. The admin reverses the payment that the transfer rule posted:
      //     its line and the dairy's bills are open again. The same file
      //     again posts the payment as the replacement of the reversed
      //     entry, which clears the bills again.
      const firstPayment = line(first.statement, "振込 ヒナタデイリー")
        .entries[0]!.entryId;
      const reversed = await books(
        shop,
        admin,
        "POST",
        `/entries/${firstPayment}/reverse`,
        { memo: "Reversed to check the transfer" },
        "statements-journey-reverse-transfer",
      );
      expect(reversed.status, JSON.stringify(reversed.body)).toBe(200);
      expect(
        line(await statement(shop, admin, statementPath), "振込 ヒナタデイリー")
          .state,
      ).toBe("open");
      const replayed = await uploadStatement(
        shop,
        admin,
        statementPath,
        bankFile,
      );
      if (replayed.outcome !== "read") throw new Error("The bank file waits");
      expect(replayed).toMatchObject({ added: 0, known: 8, matched: 1 });
      const replacedLine = line(replayed.statement, "振込 ヒナタデイリー");
      expect(replacedLine.state).toBe("matched");
      const replacement = await entryOf(
        shop,
        owner,
        replacedLine.entries[0]!.entryId,
      );
      expect(replacement.replacesEntryId).toBe(firstPayment);
      expect(linesOf(replacement)).toEqual(linesOf(transfer));
      const reopenedBills = await books(
        shop,
        owner,
        "GET",
        `/open-items?accountCode=accounts_payable&subAccountCode=supplier-${DAIRY}`,
      );
      expect(reopenedBills.body).toMatchObject({ items: [] });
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
      const unknown = await uploadStatement(shop, admin, cardPath, cardFile);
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
      const card = await uploadStatement(
        shop,
        admin,
        cardPath,
        cardFile,
        columns,
      );
      if (card.outcome !== "read") throw new Error("The card file waits");
      expect(card).toMatchObject({ added: 1, matched: 1, waiting: 0 });
      expect(card.statement.lines[0]!.entries[0]!.entryId).toBe(cardReceipt);
      expect([card.statement.from, card.statement.to]).toEqual([
        `${previousMonth(closing)}-16`,
        on(15),
      ]);
      const cardAgain = await uploadStatement(shop, admin, cardPath, cardFile);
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
        "ｺﾓｼﾞｭ ご入金",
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
        line(afterFee, "ｺﾓｼﾞｭ ご入金").entries[0]!.entryId,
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
        ["ATMお引出し", "matched"],
        ["振込 ヒナタデイリー", "matched"],
        ["ｶﾌﾞｼｷｶﾞｲｼｬ ﾅｿﾞﾉｼｭｯｷﾝ", "matched"],
        ["給与振込", "matched"],
        ["ｺﾓｼﾞｭ ご入金", "matched"],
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
          books: 718_982,
          expected: 718_982,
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
          safeCount: 61_000,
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
          balance: 61_000,
          basis: "counted",
        },
        {
          accountCode: "ordinary_deposits",
          subAccountCode: null,
          balance: 718_982,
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
          again: { added: 0, known: 8 },
          afterReversal: {
            reversed: firstPayment,
            replacement: replacement.entryId,
            matched: replayed.matched,
          },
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

it(
  "pays a card's cycle in the month after it and closes two months with each card check, gives each line its row after a match that stopped, posts the fee of a line after 500 open lines, and reads a one-day file that lists the newest first",
  { timeout: 600_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "cycles-admin",
      "admin",
    );
    const shop = { organisationId: fixture.organisationId, owner };
    const thisMonth = ledgerLocalDate(
      new Date().toISOString(),
      "Asia/Tokyo",
    ).slice(0, 7);
    const closing = ledgerPreviousMonth(thisMonth);
    const earlier = ledgerPreviousMonth(closing);
    const on = (value: string, day: number) =>
      `${value}-${String(day).padStart(2, "0")}`;
    const slash = (value: string, day: number) =>
      on(value, day).replaceAll("-", "/");

    // 1. Books from two months ago, a bank account and a card that closes
    //    on the 15th. The card pays three purchases: one in the cycle that
    //    closes on the 15th of the first month, two in the next cycle.
    const setUp = await books(shop, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: earlier,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    for (const body of [
      { kind: "bank", name: "りそな銀行 普通" },
      { kind: "card", name: "楽天カード", closingDay: 15 },
    ]) {
      const named = await books(
        shop,
        admin,
        "POST",
        "/statement-accounts",
        body,
      );
      expect(named.status, JSON.stringify(named.body)).toBe(200);
    }
    const purchases: [string, number][] = [
      [on(earlier, 10), 4_000],
      [on(earlier, 20), 3_000],
      [on(closing, 5), 2_500],
    ];
    for (const [bookDate, amount] of purchases) {
      const posted = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate,
          memo: "Flour by card",
          lines: [
            { accountCode: "supplies", side: "debit", amount },
            {
              accountCode: "other_payables",
              subAccountCode: "card-1",
              side: "credit",
              amount,
            },
          ],
        },
        `cycles-purchase-${bookDate}`,
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    }
    const cardColumns: BooksStatementColumns = {
      date: "利用日",
      text: "利用店名",
      moneyOut: null,
      moneyIn: null,
      amount: "利用金額",
      balance: null,
    };
    const bankHeader = ["日付", "摘要", "お引出し", "お預入れ", "残高"];

    // 2. The first month: the card's cycle and an ATM withdrawal. The month
    //    closes with the card at ¥4,000 against its statement.
    const firstCard = await uploadStatement(
      shop,
      admin,
      `/statements/card-1/${earlier}`,
      utf8Csv([
        ["利用日", "利用店名", "利用金額"],
        [slash(earlier, 10), "ﾄﾐｻﾞﾜｼｮｳﾃﾝ", "4,000"],
      ]),
      cardColumns,
    );
    expect(firstCard).toMatchObject({ outcome: "read", matched: 1 });
    const firstBank = await uploadStatement(
      shop,
      admin,
      `/statements/bank-1/${earlier}`,
      utf8Csv([
        bankHeader,
        [slash(earlier, 5), "ATM引出", "20,000", "", "980,000"],
      ]),
    );
    expect(firstBank).toMatchObject({ outcome: "read", matched: 1 });
    const cardChecks = async (value: string) =>
      (await closeView(shop, admin, value)).checks
        .filter((each) => each.code === "cards" || each.code === "bank")
        .map((each) => [each.code, each.state, each.books, each.expected]);
    expect(await cardChecks(earlier)).toEqual([
      ["bank", "ok", 980_000, 980_000],
      ["cards", "ok", 4_000, 4_000],
    ]);
    const closeOf = async (value: string, safeCount: number) => {
      const closed = await books(
        shop,
        admin,
        "POST",
        `/months/${value}/close`,
        { safeCount, postSafeDifference: false },
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const result = parseBooksMonthCloseResult(closed.body);
      if (!result.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        result.value.outcome,
        JSON.stringify(result.value.close.checks),
      ).toBe("closed");
      return result.value.close.proof!;
    };
    const firstProof = await closeOf(earlier, 20_000);

    // 3. The second month: the card's next cycle, and a bank file of one
    //    day, the newest line first, with amounts such as `4,000.00`. The
    //    payment of the 27th pays the cycle that closed on the 15th of the
    //    month before, and clears its purchase.
    const secondCard = await uploadStatement(
      shop,
      admin,
      `/statements/card-1/${closing}`,
      utf8Csv([
        ["利用日", "利用店名", "利用金額"],
        [slash(earlier, 20), "ｶﾌﾞｼｷｶﾞｲｼｬ ｺﾅﾔ", "3,000"],
        [slash(closing, 5), "ﾄﾐｻﾞﾜｼｮｳﾃﾝ", "2,500"],
      ]),
    );
    expect(secondCard).toMatchObject({ outcome: "read", matched: 2 });
    const secondBank = await uploadStatement(
      shop,
      admin,
      `/statements/bank-1/${closing}`,
      utf8Csv([
        bankHeader,
        [slash(closing, 27), "ATM引出", "10,000.00", "", "966,000.00"],
        [slash(closing, 27), "ﾗｸﾃﾝｶｰﾄﾞｻｰﾋﾞｽ", "4,000.00", "", "976,000.00"],
      ]),
    );
    if (secondBank.outcome !== "read") throw new Error("The bank file waits");
    expect(
      secondBank.statement.lines.map((each) => [
        each.date,
        each.text,
        each.amount,
        each.balance,
        each.state,
      ]),
    ).toEqual([
      [on(closing, 27), "ﾗｸﾃﾝｶｰﾄﾞｻｰﾋﾞｽ", -4_000, 976_000, "matched"],
      [on(closing, 27), "ATM引出", -10_000, 966_000, "matched"],
    ]);
    const payment = secondBank.statement.lines[0]!.entries[0]!;
    expect(payment.memo).toBe(`楽天カード 引落 ${on(earlier, 15)}`);
    const cardOpen = await books(
      shop,
      owner,
      "GET",
      "/open-items?accountCode=other_payables&subAccountCode=card-1",
    );
    expect(cardOpen.status, JSON.stringify(cardOpen.body)).toBe(200);
    expect(
      (
        cardOpen.body as { items: { bookDate: string; openAmount: number }[] }
      ).items.map((each) => [each.bookDate, each.openAmount]),
    ).toEqual([
      [on(earlier, 20), 3_000],
      [on(closing, 5), 2_500],
    ]);
    // The card owes ¥9,500 on the 15th (the first cycle is paid on the
    // 27th), but its statement bills the cycle: ¥5,500. The check compares
    // the cycle.
    expect(await cardChecks(closing)).toEqual([
      ["bank", "ok", 966_000, 966_000],
      ["cards", "ok", 5_500, 5_500],
    ]);
    const secondProof = await closeOf(closing, 30_000);
    expect(
      secondProof.balances.find(
        (each) => each.accountCode === "other_payables",
      ),
    ).toEqual({
      accountCode: "other_payables",
      subAccountCode: "card-1",
      balance: -9_500,
      basis: "statement",
      date: on(closing, 15),
    });

    // 4. The amounts: `+1,000` and `1,000.00` read; a lone parenthesis is
    //    refused, and so is a part of a yen.
    for (const cell of ["(1000", "1000)", "1000.50"]) {
      const refused = await uploadForm(
        shop,
        admin,
        `/statements/bank-1/${thisMonth}`,
        utf8Csv([
          bankHeader,
          [slash(thisMonth, 1), "振込 ﾃｽﾄ", "", cell, "967,000"],
        ]),
        "amount.csv",
      );
      expect(refused.status, cell).toBe(422);
      expect(refused.body).toMatchObject({ error: "statement_amount_invalid" });
    }

    // 5. A file of 500 transfers in and a KOMOJU payout. The first upload
    //    stops when the engine does not answer the first row; the same file
    //    again gives each line its row, and the fee of the KOMOJU line, the
    //    501st open line, posts.
    const deposits = Array.from({ length: 500 }, (_, index) => [
      slash(thisMonth, 1),
      `振込 ｻｸﾗﾏﾙｼｪ ${String(index + 1).padStart(3, "0")}`,
      "",
      "+1,000",
      String(966_000 + 1_000 * (index + 1)),
    ]);
    const bigFile = utf8Csv([
      bankHeader,
      ...deposits,
      [slash(thisMonth, 1), "ｺﾓｼﾞｭ ご入金", "", "9,700", "1,475,700"],
    ]);
    const stopped = await uploadStatementWith(
      {
        env: ledgerFailing("/drafts", "POST"),
        db: organisationDatabase(fixture.organisationId),
        organisationId: fixture.organisationId,
        execution: await requireOrganisationExecutionScope(
          env,
          fixture.organisationId,
        ),
      },
      {
        userId: admin.userId,
        subAccountCode: "bank-1",
        month: thisMonth,
        file: {
          bytes: bigFile,
          contentType: "text/csv",
          fileName: "sakura.csv",
        },
        columns: null,
        now: Date.now(),
      },
    );
    expect(stopped.ok).toBe(false);
    const bigPath = `/statements/bank-1/${thisMonth}`;
    const counts = (view: BooksStatementView) =>
      Object.fromEntries(
        ["open", "waiting", "fee", "matched"].map((state) => [
          state,
          view.lines.filter((each) => each.state === state).length,
        ]),
      );
    expect(counts(await statement(shop, admin, bigPath))).toEqual({
      open: 501,
      waiting: 0,
      fee: 0,
      matched: 0,
    });
    const again = await uploadStatement(shop, admin, bigPath, bigFile);
    if (again.outcome !== "read") throw new Error("The big file waits");
    expect(again).toMatchObject({ added: 0, known: 501, waiting: 501 });
    expect(counts(again.statement)).toEqual({
      open: 0,
      waiting: 500,
      fee: 1,
      matched: 0,
    });
    const komoju = again.statement.lines.find(
      (each) => each.text === "ｺﾓｼﾞｭ ご入金",
    )!;
    const fee = await books(
      shop,
      admin,
      "POST",
      `/statement-lines/${komoju.lineId}/fee`,
      { fee: 300, version: komoju.draftVersion },
      "cycles-komoju-fee",
    );
    expect(fee.status, JSON.stringify(fee.body)).toBe(200);
    const after = await statement(shop, admin, bigPath);
    const paid = after.lines.find((each) => each.lineId === komoju.lineId)!;
    expect(paid.state).toBe("matched");
    // A line of a transfer in is no KOMOJU row: the fee route refuses it.
    const notFee = after.lines.find((each) => each.state === "waiting")!;
    const refusedFee = await books(
      shop,
      admin,
      "POST",
      `/statement-lines/${notFee.lineId}/fee`,
      { fee: 10, version: notFee.draftVersion },
      "cycles-transfer-fee",
    );
    expect(refusedFee.status).toBe(409);

    writeArtifact("plan-110/statements-cycles.json", {
      status: "passed",
      months: [earlier, closing],
      card: {
        closingDay: 15,
        payment: { date: on(closing, 27), memo: payment.memo },
        checks: {
          [earlier]: await cardChecks(earlier),
          [closing]: await cardChecks(closing),
        },
        proofs: [firstProof.balances, secondProof.balances],
        openAfterPayment: cardOpen.body,
      },
      oneDayNewestFirst: secondBank.statement.lines.map((each) => [
        each.text,
        each.balance,
      ]),
      retry: {
        firstUpload: stopped.ok ? "read" : stopped.error.code,
        again: { added: again.added, known: again.known, rows: again.waiting },
      },
      line501: { lineId: komoju.lineId, state: paid.state },
      refusedFee: refusedFee.body,
    });
  },
);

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
