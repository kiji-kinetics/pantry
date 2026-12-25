import {
  jpChartTemplate,
  ledgerFixedEntryPlan,
  ledgerLastDay,
  ledgerNextMonth,
  type LedgerAccount,
  type LedgerDocument,
  type LedgerDocumentFound,
  type LedgerDraft,
  type LedgerEntry,
  type LedgerFixedEntry,
  type LedgerLine,
  type LedgerOpenItemList,
  type LedgerSide,
  type LedgerTaxCategory,
} from "@kiji-kinetics/ledger-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  unlinkedSenderReason,
  type BooksSupplierList,
  type BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  BooksMonthCloseCheck,
  BooksMonthClosePost,
  BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";

import {
  BOOKS_ROOM_SPEC,
  type BooksRoomEvent,
  type BooksSelection,
} from "@kiji-kinetics/area-books-contract/ui/books-room";
import {
  createPresenceProtocol,
  type CollaborationParticipant,
} from "@kiji-kinetics/collaboration";

import { NOT_SAVED, isRead, type DemoAnswer, type DemoArea } from "./answers";
import { demoReturn, demoYearFacts } from "./books-returns";
import {
  demoAssetPurchases,
  demoAssets,
  demoTaxDates,
  demoYear,
  type DemoYearBooks,
} from "./books-year";
import {
  CARD_PURCHASE_SOURCE,
  DEMO_CARD,
  STATEMENT_SUB_ACCOUNTS,
  demoCardPurchases,
  demoStatement,
  demoStatementAccounts,
  demoStatementChecks,
  demoStatementDrafts,
  draftLine,
  type AtClose,
} from "./books-statements";
import { SUPPLIERS, supplierName } from "./catalogue";
import { DEMO_LOCALE, demoText } from "./language";
import { presenceRoom, type Room } from "./rooms";
import { DEMO_PERSON } from "./shop";
import { numbers } from "./generate/random";

/*
 * The Books page of the demo (Plan 110): a café company whose business year
 * starts in April. The books start three months before this one, from the
 * accountant's last balances. Each open day (the shop closes on Tuesdays)
 * has the close of its counter: cash and card, the takeaway at 8% and the
 * café seats at 10%. Each month has the rent, the flour, the milk, the
 * coffee, the tea and the boxes, the power, the gas and the water, the
 * wages with the tax and the insurance that they withhold, the payment of
 * that insurance and of the resident tax, the card company's payout with its
 * fee, and the cash of the safe into the bank. One wrong rent was reversed
 * and posted again. Each bill of a supplier has its file in the Documents
 * sheet. Two rows wait in the month of today: a
 * receipt photo and a bill, each with its picture. The shop bought its
 * machines in these months: the Assets sheet and the Year sheet are in
 * `books-year.ts`, and the tax returns of the year in `books-returns.ts`. A
 * change is refused, as each change of the demo is.
 */

/** The words that the demo person and the demo's papers wrote. */
const TEXT = demoText(
  defineMessages({
    en: {
      dayClose: (date: string) => `Close of the counter, ${date}`,
      coffee: "Coffee beans",
      fruit: "Fruit, eggs and chocolate",
      tea: "Tea leaves",
      boxes: "Cake boxes and bags",
      power: "Electricity",
      gas: "Gas",
      water: "Water",
      socialInsurance: "Social insurance of the month before",
      residentTax: "Resident tax withheld, the payment",
      powerCompany: "Minato Power",
      gasCompany: "Sakura Gas",
      waterBureau: "City Water Bureau",
      pensionOffice: "Pension Office",
      city: "City Tax Office",
      rent: "Rent",
      rentContract: "Rent of the shop",
      phoneLine: "Phone and internet line",
      telco: "Hikari Telecom",
      wrongAmount: "Wrong amount: one zero short",
      flour: "Flour and butter",
      milk: "Milk and cream",
      cardPaid: "Card sales paid in",
      wages: "Wages",
      landlord: "Sakura Estate",
      mill: "Kotobuki Flour",
      dairy: "Hinata Dairy",
      toolShop: "Kappabashi Tool Shop",
      total: "Total",
      totalTax: (percent: number) => `Total (tax ${percent}%)`,
      moulds: "Tart moulds ×6",
      mat: "Silicone mat ×1",
      butter: "Butter 450 g ×20",
      cream: "Cream 1 L ×12",
      billReason:
        "A bill by email. Check the account and the tax, then confirm.",
      dairyTransfer: "Hinata Dairy: a bill and the fee",
      safeToBank: "Cash from the safe into the bank",
      produce: "Fruit for the tarts",
    },
    ja: {
      dayClose: (date: string) => `${date} のレジ締め`,
      coffee: "コーヒー豆",
      fruit: "果物・卵・チョコレート",
      tea: "茶葉",
      boxes: "ケーキ箱と袋",
      power: "電気料金",
      gas: "ガス料金",
      water: "水道料金",
      socialInsurance: "前月分の社会保険料",
      residentTax: "住民税（特別徴収）の納付",
      powerCompany: "みなと電力",
      gasCompany: "さくらガス",
      waterBureau: "市水道局",
      pensionOffice: "年金事務所",
      city: "市税事務所",
      rent: "家賃",
      rentContract: "店舗の家賃",
      phoneLine: "電話とインターネット回線",
      telco: "ひかり通信",
      wrongAmount: "金額の誤り:ゼロが一つ不足",
      flour: "小麦粉とバター",
      milk: "牛乳と生クリーム",
      cardPaid: "カード売上の入金",
      wages: "給与",
      landlord: "さくら不動産",
      mill: "ことぶき製粉",
      dairy: "ひなた乳業",
      toolShop: "合羽橋 道具店",
      total: "合計",
      totalTax: (percent: number) => `合計(税${percent}%)`,
      moulds: "タルト型 ×6",
      mat: "シリコンマット ×1",
      butter: "バター 450 g ×20",
      cream: "生クリーム 1 L ×12",
      billReason:
        "メールで届いた請求書です。勘定科目と税区分を確かめてから確定してください。",
      dairyTransfer: "ひなた乳業：請求書と振込手数料",
      safeToBank: "金庫の現金を銀行へ入金",
      produce: "タルト用の果物",
    },
  }),
);

/** The other party of the demo's entries, by their memo, and its file name. */
const COUNTERPARTY_OF: Readonly<
  Record<string, Readonly<{ name: string; file: string }>>
> = {
  [TEXT.rent]: { name: TEXT.landlord, file: "sakura-estate" },
  [TEXT.flour]: { name: TEXT.mill, file: "kotobuki-flour" },
  [TEXT.milk]: { name: TEXT.dairy, file: "hinata-dairy" },
  [TEXT.coffee]: {
    name: supplierName("minato_roasters"),
    file: "minato-roasters",
  },
  [TEXT.fruit]: {
    name: supplierName("tsubame_produce"),
    file: "tsubame-produce",
  },
  [TEXT.tea]: { name: supplierName("asagiri_tea"), file: "asagiri-tea" },
  [TEXT.boxes]: {
    name: supplierName("orizuru_packaging"),
    file: "orizuru-packaging",
  },
  [TEXT.power]: { name: TEXT.powerCompany, file: "minato-power" },
  [TEXT.gas]: { name: TEXT.gasCompany, file: "sakura-gas" },
};

/** The supplier's sub-account of 買掛金 of the demo's bills on account. */
const DAIRY_PAYABLE = "supplier-hinata_dairy";

function yen(amount: number): string {
  return `¥${amount.toLocaleString(DEMO_LOCALE)}`;
}

const BOOKS_ID = "books_demo";

const CHART = jpChartTemplate("company");

const ACCOUNTS: readonly LedgerAccount[] = CHART.accounts.map((account) => ({
  code: account.code,
  nameJa: account.nameJa,
  nameEn: account.nameEn,
  kind: account.kind,
  normalSide:
    account.normalSide ??
    (account.kind === "asset" || account.kind === "expense"
      ? "debit"
      : "credit"),
  defaultTaxCategory: account.defaultTaxCategory ?? "outside_scope",
  subAccounts: [
    ...CHART.subAccounts
      .filter((sub) => sub.accountCode === account.code)
      .map((sub) => ({
        code: sub.code,
        nameJa: sub.nameJa,
        nameEn: sub.nameEn,
        role: sub.role,
        defaultTaxCategory: sub.defaultTaxCategory ?? null,
      })),
    ...(STATEMENT_SUB_ACCOUNTS[account.code] ?? []),
    // Each supplier's bills on account are a sub-account of 買掛金.
    ...(account.code === "accounts_payable"
      ? SUPPLIERS.map((supplier) => ({
          code: `supplier-${supplier.id}`,
          nameJa: supplier.name,
          nameEn: supplier.name,
          role: "supplier" as const,
          defaultTaxCategory: null,
        }))
      : []),
  ],
}));

function tax(
  code: string,
  nameJa: string,
  nameEn: string,
  group: LedgerTaxCategory["group"],
  ratePercent: number,
): LedgerTaxCategory {
  return { code, nameJa, nameEn, group, ratePercent };
}

/** The tax categories that the chart of the demo names. */
const TAX_CATEGORIES: readonly LedgerTaxCategory[] = [
  tax("sales_10", "課税売上 10%", "Taxable sales 10%", "sales", 10),
  tax(
    "sales_8_reduced",
    "課税売上 8% (軽減)",
    "Taxable sales 8% (reduced)",
    "sales",
    8,
  ),
  tax("purchase_10", "課税仕入 10%", "Taxable purchases 10%", "purchase", 10),
  tax(
    "purchase_8_reduced",
    "課税仕入 8% (軽減)",
    "Taxable purchases 8% (reduced)",
    "purchase",
    8,
  ),
  tax(
    "purchase_non_taxable",
    "非課税仕入",
    "Non-taxable purchases",
    "purchase",
    0,
  ),
  tax("not_taxable", "不課税", "Not subject to tax", "outside", 0),
  tax("outside_scope", "対象外", "Outside the scope", "outside", 0),
];

type Line = readonly [
  account: string,
  side: LedgerSide,
  amount: number,
  sub?: string,
  /** The tax category, when it is not the default of the account. */
  tax?: string,
];

/** The day of `now` on the clock of the tab, as `YYYY-MM-DD`. */
function dayOf(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthOf(now: number, back: number): string {
  const date = new Date(now);
  const shifted = new Date(date.getFullYear(), date.getMonth() - back, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
}

function rateOf(category: string): number {
  return category.endsWith("_10") ? 10 : category.includes("_8_") ? 8 : 0;
}

function lineOf(line: Line, index: number): LedgerLine {
  const [accountCode, side, amount, sub, explicit] = line;
  const account = ACCOUNTS.find((each) => each.code === accountCode);
  const subAccount = account?.subAccounts.find((each) => each.code === sub);
  const taxCategory =
    explicit ??
    subAccount?.defaultTaxCategory ??
    account?.defaultTaxCategory ??
    "outside_scope";
  const rate = rateOf(taxCategory);
  return {
    lineNo: index + 1,
    accountCode,
    subAccountCode: sub ?? null,
    side,
    amount,
    taxCategory,
    taxAmount: Math.floor((amount * rate) / (100 + rate)),
    invoiceState: null,
    memo: "",
  };
}

/** The wages of a month and what the shop withholds from them. */
const WAGES = (() => {
  const gross = 420_000;
  const incomeTax = 9_860;
  const residentTax = 12_400;
  const insurance = 61_800;
  return {
    gross,
    incomeTax,
    residentTax,
    insurance,
    net: gross - incomeTax - residentTax - insurance,
  };
})();

/** The open days of `month`: each day but Tuesday, the closed day. */
function demoOpenDays(month: string): string[] {
  const days = Number(ledgerLastDay(month).slice(8));
  return Array.from({ length: days }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, "0")}`;
    return date;
  }).filter((date) => new Date(`${date}T12:00:00`).getDay() !== 2);
}

/**
 * The sales of one open day: a weekend sells more. The cash and the card
 * pay for the takeaway (8%) and the café seats (10%).
 */
function demoDaySales(date: string) {
  const random = numbers("books-day", date);
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const level = weekday === 0 || weekday === 6 ? 1.45 : 1;
  const total = Math.round((random.whole(44, 58) * 1_000 * level) / 10) * 10;
  const seats = Math.round((total * random.whole(24, 34)) / 1_000) * 10;
  const cash = Math.round((total * random.whole(28, 38)) / 1_000) * 10;
  return { cash, card: total - cash, takeaway: total - seats, seats };
}

/** The entries of the demo books, oldest first. */
function demoEntries(now: number): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  const add = (
    bookDate: string,
    memo: string,
    source: string,
    lines: readonly Line[],
    links: Partial<
      Pick<LedgerEntry, "reversesEntryId" | "replacesEntryId" | "counterparty">
    > = {},
  ): string => {
    const entryId = `ent_${(entries.length + 1).toString(16).padStart(32, "0")}`;
    entries.push({
      entryId,
      bookDate,
      period: bookDate.slice(0, 7),
      source: { kind: source.split(":")[0]!, id: source.split(":")[1]! },
      memo,
      counterparty: links.counterparty ?? COUNTERPARTY_OF[memo]?.name ?? "",
      registrationNumber: null,
      actor: { kind: "person", id: DEMO_PERSON.userId },
      confirmer: null,
      reversesEntryId: links.reversesEntryId ?? null,
      replacesEntryId: links.replacesEntryId ?? null,
      reversedByEntryId: null,
      replacedByEntryId: null,
      postedAt: `${bookDate}T09:00:00.000Z`,
      lines: lines.map(lineOf),
      documentIds: [],
    });
    return entryId;
  };
  const todayText = dayOf(now);
  const first = monthOf(now, 3);
  add(`${first}-01`, "開始残高", "opening:opening", [
    ["ordinary_deposits", "debit", 2_400_000],
    ["cash", "debit", 100_000, "safe"],
    ["capital_stock", "credit", 2_000_000],
    ["retained_earnings", "credit", 500_000],
  ]);
  /**
   * The card sales of each half of a month (`2026-11a`, `2026-11b`), which
   * the card company pays later.
   */
  const cardSales = new Map<string, number>();
  for (let back = 3; back >= 0; back -= 1) {
    const month = monthOf(now, back);
    const on = (day: number) => `${month}-${String(day).padStart(2, "0")}`;
    const due = (day: number) => on(day) <= todayText;
    // The close of the counter of each open day, today's when it is done.
    for (const date of demoOpenDays(month))
      if (date < todayText) {
        const day = demoDaySales(date);
        const half = `${month}${date.slice(8) <= "15" ? "a" : "b"}`;
        cardSales.set(half, (cardSales.get(half) ?? 0) + day.card);
        add(date, TEXT.dayClose(date), `pantry.day_close:${date}`, [
          ["cash", "debit", day.cash, "drawer"],
          ["accounts_receivable", "debit", day.card],
          ["sales", "credit", day.takeaway, "counter"],
          ["sales", "credit", day.seats, "counter", "sales_10"],
        ]);
      }
    // The bills of the suppliers, paid from the bank with their file.
    const random = numbers("books-bills", month);
    const bill = (
      key: string,
      day: number,
      memo: string,
      accountCode: string,
      amount: number,
    ) => {
      if (due(day))
        add(on(day), memo, `manual:${key}-${month}`, [
          [accountCode, "debit", amount],
          ["ordinary_deposits", "credit", amount],
        ]);
    };
    bill("boxes", 3, TEXT.boxes, "packing", random.whole(26, 34) * 1_100);
    bill("coffee", 8, TEXT.coffee, "purchases", random.whole(36, 44) * 1_080);
    bill("power", 12, TEXT.power, "utilities", random.whole(41, 55) * 1_000);
    bill("tea", 14, TEXT.tea, "purchases", random.whole(11, 15) * 1_080);
    bill("gas", 16, TEXT.gas, "utilities", random.whole(17, 25) * 1_000);
    bill("fruit", 18, TEXT.fruit, "purchases", random.whole(150, 185) * 1_080);
    // The water is billed every two months.
    if (back % 2 === 0 && due(22))
      add(
        on(22),
        TEXT.water,
        `manual:water-${month}`,
        [
          ["utilities", "debit", 18_700],
          ["ordinary_deposits", "credit", 18_700],
        ],
        { counterparty: TEXT.waterBureau },
      );
    const rentDate = `${month}-01`;
    if (rentDate > todayText) continue;
    const rent: Line[] = [
      ["rent", "debit", 180_000],
      ["ordinary_deposits", "credit", 180_000],
    ];
    if (back === 1) {
      const wrong = add(rentDate, TEXT.rent, `manual:rent-${month}`, [
        ["rent", "debit", 18_000],
        ["ordinary_deposits", "credit", 18_000],
      ]);
      add(
        rentDate,
        TEXT.wrongAmount,
        `manual:rent-${month}`,
        [
          ["rent", "credit", 18_000],
          ["ordinary_deposits", "debit", 18_000],
        ],
        { reversesEntryId: wrong },
      );
      add(rentDate, TEXT.rent, `manual:rent-${month}`, rent, {
        replacesEntryId: wrong,
      });
    } else add(rentDate, TEXT.rent, `manual:rent-${month}`, rent);
    const flourDate = `${month}-10`;
    if (flourDate <= todayText)
      add(flourDate, TEXT.flour, `manual:flour-${month}`, [
        ["purchases", "debit", 146_880],
        ["ordinary_deposits", "credit", 146_880],
      ]);
    // The card company pays twice a month, less its fee of 3.25%: on the
    // 5th the sales from the 16th of the month before, on the 20th the sales
    // to the 15th.
    for (const [day, half] of [
      [5, `${monthOf(now, back + 1)}b`],
      [20, `${month}a`],
    ] as const) {
      const paid = cardSales.get(half) ?? 0;
      if (paid === 0 || !due(day)) continue;
      const fee = Math.round(paid * 0.0325);
      add(on(day), TEXT.cardPaid, `manual:card-${month}-${day}`, [
        ["ordinary_deposits", "debit", paid - fee],
        ["fees", "debit", fee],
        ["accounts_receivable", "credit", paid],
      ]);
    }
    // The dairy bills the shop on account. Last month the bank paid the
    // bill of the month before, with the transfer fee (振込手数料); the
    // bills of last month and of this month wait on the Accounts sheet.
    const milkDate = `${month}-${back === 0 ? "05" : "18"}`;
    if (back <= 2 && milkDate <= todayText)
      add(milkDate, TEXT.milk, `bill:milk-${month}`, [
        ["purchases", "debit", 64_800],
        ["accounts_payable", "credit", 64_800, DAIRY_PAYABLE],
      ]);
    if (back === 1) {
      add(
        `${month}-05`,
        TEXT.dairyTransfer,
        `bill_pay:milk-${monthOf(now, 2)}`,
        [
          ["accounts_payable", "debit", 64_800, DAIRY_PAYABLE],
          ["fees", "debit", 440],
          ["ordinary_deposits", "credit", 65_240],
        ],
        { counterparty: TEXT.dairy },
      );
    }
    // The cash of the safe above its float goes to the bank each month.
    if (due(26))
      add(on(26), TEXT.safeToBank, `manual:safe-${month}`, [
        ["ordinary_deposits", "debit", 450_000],
        ["cash", "credit", 450_000, "safe"],
      ]);
    // The wages of three people. The shop withholds the income tax (paid
    // twice a year, 納期の特例), the resident tax and their part of the
    // social insurance (預り金).
    if (due(25))
      add(on(25), TEXT.wages, `manual:wages-${month}`, [
        ["salaries", "debit", WAGES.gross],
        ["deposits_received", "credit", WAGES.incomeTax],
        ["deposits_received", "credit", WAGES.residentTax],
        ["deposits_received", "credit", WAGES.insurance],
        ["ordinary_deposits", "credit", WAGES.net],
      ]);
    // From the second month: the social insurance of the month before, both
    // parts, and the resident tax that the shop withheld.
    if (back < 3 && due(10))
      add(
        on(10),
        TEXT.residentTax,
        `manual:resident-${month}`,
        [
          ["deposits_received", "debit", WAGES.residentTax],
          ["ordinary_deposits", "credit", WAGES.residentTax],
        ],
        { counterparty: TEXT.city },
      );
    if (back < 3 && on(28) <= todayText)
      add(
        on(28),
        TEXT.socialInsurance,
        `manual:insurance-${month}`,
        [
          ["deposits_received", "debit", WAGES.insurance],
          ["statutory_welfare", "debit", WAGES.insurance],
          ["ordinary_deposits", "credit", WAGES.insurance * 2],
        ],
        { counterparty: TEXT.pensionOffice },
      );
  }
  // The purchases on the shop card, each with its receipt.
  for (const purchase of demoCardPurchases(monthOf(now, 1)))
    if (purchase.date <= todayText)
      add(
        purchase.date,
        purchase.memo,
        `${CARD_PURCHASE_SOURCE}:${purchase.date}`,
        [
          ["supplies", "debit", purchase.amount],
          ["other_payables", "credit", purchase.amount, DEMO_CARD],
        ],
        { counterparty: purchase.counterparty },
      );
  // The machines of the shop, paid from the bank (`books-year.ts`). They come
  // last, so the ids of the entries above stay as they were.
  for (const purchase of demoAssetPurchases(first, todayText))
    add(purchase.bookDate, purchase.memo, `manual:${purchase.sourceId}`, [
      [purchase.accountCode, "debit", purchase.amount],
      ["ordinary_deposits", "credit", purchase.amount],
    ]);
  const namedBy = (field: "reversesEntryId" | "replacesEntryId") =>
    new Map(
      entries.flatMap((entry) => {
        const named = entry[field];
        return named === null ? [] : [[named, entry.entryId] as const];
      }),
    );
  const reversals = namedBy("reversesEntryId");
  const replacements = namedBy("replacesEntryId");
  return entries
    .map((entry) => ({
      ...entry,
      reversedByEntryId: reversals.get(entry.entryId) ?? null,
      replacedByEntryId: replacements.get(entry.entryId) ?? null,
    }))
    .sort((a, b) => a.bookDate.localeCompare(b.bookDate));
}

function account(code: string): LedgerAccount | undefined {
  return ACCOUNTS.find((each) => each.code === code);
}

function signed(code: string, side: LedgerSide, amount: number): number {
  return (account(code)?.normalSide ?? "debit") === side ? amount : -amount;
}

/** The first month of the business year of `month`: April. */
function yearStart(month: string): string {
  const year = Number(month.slice(0, 4));
  return Number(month.slice(5)) >= 4 ? `${year}-04` : `${year - 1}-04`;
}

function inYearOnly(code: string): boolean {
  const kind = account(code)?.kind;
  return kind === "revenue" || kind === "expense";
}

function openingOf(
  entries: readonly LedgerEntry[],
  code: string,
  month: string,
): number {
  let total = 0;
  for (const entry of entries)
    for (const line of entry.lines) {
      if (entry.period >= month) continue;
      if (
        line.accountCode === code &&
        (!inYearOnly(code) || entry.period >= yearStart(month))
      )
        total += signed(code, line.side, line.amount);
      // The profit of the earlier business years opens in retained earnings.
      if (
        code === "retained_earnings" &&
        inYearOnly(line.accountCode) &&
        entry.period < yearStart(month)
      )
        total += line.side === "credit" ? line.amount : -line.amount;
    }
  return total;
}

function trialBalance(entries: readonly LedgerEntry[], month: string) {
  let debitTotal = 0;
  let creditTotal = 0;
  const rows = ACCOUNTS.flatMap((each) => {
    const opening = openingOf(entries, each.code, month);
    let debit = 0;
    let credit = 0;
    for (const entry of entries)
      if (entry.period === month)
        for (const line of entry.lines)
          if (line.accountCode === each.code)
            if (line.side === "debit") debit += line.amount;
            else credit += line.amount;
    if (opening === 0 && debit === 0 && credit === 0) return [];
    debitTotal += debit;
    creditTotal += credit;
    return [
      {
        accountCode: each.code,
        opening,
        debit,
        credit,
        closing:
          opening +
          signed(each.code, "debit", debit) +
          signed(each.code, "credit", credit),
      },
    ];
  });
  return { month, rows, debitTotal, creditTotal };
}

function accountLedger(
  entries: readonly LedgerEntry[],
  code: string,
  month: string,
) {
  const opening = openingOf(entries, code, month);
  let balance = opening;
  const rows = entries
    .filter((entry) => entry.period === month)
    .flatMap((entry) =>
      entry.lines
        .filter((line) => line.accountCode === code)
        .map((line) => {
          balance += signed(code, line.side, line.amount);
          return {
            entryId: entry.entryId,
            bookDate: entry.bookDate,
            memo: entry.memo,
            subAccountCode: line.subAccountCode,
            counterAccountCodes: [
              ...new Set(
                entry.lines
                  .map((other) => other.accountCode)
                  .filter((other) => other !== code),
              ),
            ].sort(),
            side: line.side,
            amount: line.amount,
            balance,
          };
        }),
    );
  return { accountCode: code, month, opening, rows, closing: balance };
}

/** A paper document as a picture: a receipt or a bill with its lines. */
function paper(title: string, date: string, rows: readonly string[]): Blob {
  const height = 120 + rows.length * 26;
  const text = (y: number, value: string, size = 14, weight = 400) =>
    `<text x="24" y="${y}" font-size="${size}" font-weight="${weight}" font-family="sans-serif" fill="#2b2622">${value}</text>`;
  return new Blob(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="${height}" viewBox="0 0 320 ${height}">`,
      `<rect width="320" height="${height}" fill="#fffdf8" stroke="#e4dfd7"/>`,
      text(40, title, 18, 600),
      text(64, date, 12),
      ...rows.map((row, index) => text(100 + index * 26, row)),
      "</svg>",
    ],
    { type: "image/svg+xml" },
  );
}

type DemoDocument = Readonly<{ document: LedgerDocument; file: Blob }>;

/**
 * The bill of each live rent and flour entry, linked both ways, and the
 * entries with their bills.
 */
function withBills(entries: readonly LedgerEntry[]): Readonly<{
  entries: LedgerEntry[];
  bills: DemoDocument[];
}> {
  const bills: DemoDocument[] = [];
  const linked = entries.map((entry) => {
    const live =
      entry.reversesEntryId === null && entry.reversedByEntryId === null;
    const party = COUNTERPARTY_OF[entry.memo];
    if (!live || party === undefined) return entry;
    const number = 100 + bills.length;
    const documentId = `doc_${String(number).padStart(32, "0")}`;
    const total = entry.lines
      .filter((line) => line.side === "debit")
      .reduce((sum, line) => sum + line.amount, 0);
    const file = paper(entry.counterparty, entry.bookDate, [
      entry.memo,
      `${TEXT.total}    ${yen(total)}`,
      "T9876543210987",
    ]);
    bills.push({
      document: {
        documentId,
        kind: "bill",
        sha256: String(number).repeat(32).slice(0, 64),
        contentType: file.type,
        byteSize: file.size,
        fileName: `${party.file}-${entry.bookDate}.pdf`,
        receivedAt: `${entry.bookDate}T00:30:00.000Z`,
        actor: { kind: "person", id: DEMO_PERSON.userId },
        pixelCount: null,
        mark: "original",
        copyReasons: [],
        entryIds: [entry.entryId],
        replacesDocumentId: null,
      },
      file,
    });
    return { ...entry, documentIds: [documentId] };
  });
  return { entries: linked, bills };
}

/** The search of the Documents sheet over the demo's documents. */
function searchDemoDocuments(
  entries: readonly LedgerEntry[],
  documents: readonly DemoDocument[],
  query: URLSearchParams,
): LedgerDocumentFound[] {
  const number = (name: string) => {
    const value = query.get(name);
    return value === null ? null : Number(value);
  };
  const from = query.get("from");
  const to = query.get("to");
  const min = number("minAmount");
  const max = number("maxAmount");
  const who = query.get("counterparty")?.toLowerCase() ?? null;
  return documents
    .map(({ document }): LedgerDocumentFound => {
      const entry = entries.find((each) =>
        each.documentIds.includes(document.documentId),
      );
      return {
        document,
        bookDate: entry?.bookDate ?? null,
        amount:
          entry === undefined
            ? null
            : entry.lines
                .filter((line) => line.side === "debit")
                .reduce((sum, line) => sum + line.amount, 0),
        counterparty: entry?.counterparty ?? null,
      };
    })
    .filter(
      (found) =>
        (from === null || (found.bookDate ?? "") >= from) &&
        (to === null || (found.bookDate !== null && found.bookDate <= to)) &&
        (min === null || (found.amount ?? -1) >= min) &&
        (max === null || (found.amount !== null && found.amount <= max)) &&
        (who === null ||
          (found.counterparty ?? "").toLowerCase().includes(who)),
    )
    .sort((a, b) =>
      (b.bookDate ?? b.document.receivedAt).localeCompare(
        a.bookDate ?? a.document.receivedAt,
      ),
    );
}

/** The rows that wait in a month: the statement lines of last month too. */
function monthDrafts(
  drafts: readonly LedgerDraft[],
  month: string,
  now: number,
): LedgerDraft[] {
  return [...demoStatementDrafts(monthOf(now, 1)), ...drafts].filter(
    (draft) => draft.bookDate.slice(0, 7) === month,
  );
}

/** How many rows wait in the journal, over each month. */
export function waitingBookDrafts(now: number): number {
  return (
    demoStatementDrafts(monthOf(now, 1)).length + demoWaiting(now).drafts.length
  );
}

/** The rows that wait in the month of today, and their documents. */
function demoWaiting(now: number): Readonly<{
  drafts: LedgerDraft[];
  documents: DemoDocument[];
}> {
  const date = dayOf(now);
  const person = { kind: "person", id: DEMO_PERSON.userId } as const;
  const documentOf = (
    number: number,
    kind: LedgerDocument["kind"],
    fileName: string,
    file: Blob,
  ): DemoDocument => ({
    document: {
      documentId: `doc_${String(number).padStart(32, "0")}`,
      kind,
      sha256: String(number).repeat(64).slice(0, 64),
      contentType: file.type,
      byteSize: file.size,
      fileName,
      receivedAt: `${date}T01:${String(10 + number).padStart(2, "0")}:00.000Z`,
      actor: person,
      pixelCount: null,
      mark: "original",
      copyReasons: [],
      entryIds: [],
      replacesDocumentId: null,
    },
    file,
  });
  const documents = [
    documentOf(
      1,
      "receipt_photo",
      "receipt.jpg",
      paper(TEXT.toolShop, date, [
        `${TEXT.moulds}    ${yen(1_980)}`,
        `${TEXT.mat}    ${yen(880)}`,
        `${TEXT.totalTax(10)}    ${yen(2_860)}`,
      ]),
    ),
    documentOf(
      2,
      "bill",
      "hinata-dairy-invoice.pdf",
      paper(TEXT.dairy, date, [
        `${TEXT.butter}    ${yen(27_000)}`,
        `${TEXT.cream}    ${yen(16_200)}`,
        `${TEXT.totalTax(8)}    ${yen(43_200)}`,
        "T1234567890123",
      ]),
    ),
    documentOf(
      3,
      "bill",
      "seikyusho.pdf",
      paper(PRODUCE.name, date, [
        `${TEXT.produce}    ${yen(22_000)}`,
        `${TEXT.totalTax(8)}    ${yen(23_760)}`,
        PRODUCE.registrationNumber,
      ]),
    ),
  ];
  const draftOf = (
    number: number,
    document: DemoDocument,
    row: Pick<LedgerDraft, "counterparty" | "reason" | "lines"> &
      Partial<Pick<LedgerDraft, "source" | "actor" | "registrationNumber">>,
  ): LedgerDraft => ({
    draftId: `drf_${String(number).padStart(32, "0")}`,
    state: "waiting",
    version: 1,
    bookDate: date,
    source: { kind: "receipt", id: document.document.documentId },
    memo: "",
    registrationNumber: null,
    documentIds: [document.document.documentId],
    actor: person,
    createdAt: document.document.receivedAt,
    entryId: null,
    decidedBy: null,
    decidedAt: null,
    dismissReason: null,
    ...row,
  });
  const [receipt, dairyBill, produceBill] = documents as [
    DemoDocument,
    DemoDocument,
    DemoDocument,
  ];
  return {
    documents,
    drafts: [
      draftOf(1, receipt, {
        counterparty: TEXT.toolShop,
        reason: "",
        lines: [
          draftLine("debit", "supplies", 2_860),
          draftLine("credit", null, 2_860),
        ],
      }),
      draftOf(2, dairyBill, {
        counterparty: TEXT.dairy,
        reason: TEXT.billReason,
        lines: [
          draftLine("debit", "purchases", 43_200, {
            taxCategory: "purchase_8_reduced",
          }),
          draftLine("credit", "accounts_payable", 43_200),
        ],
      }),
      // A bill from the Inbox: the mail names the greengrocer, but its
      // sender is not the address that a person linked to the supplier.
      draftOf(6, produceBill, {
        counterparty: PRODUCE.name,
        registrationNumber: PRODUCE.registrationNumber,
        reason: unlinkedSenderReason(PRODUCE.unknownSender),
        source: { kind: "inbox_bill", id: "0".repeat(63) + "6" },
        actor: { kind: "agent", id: "inbox" },
        lines: [
          draftLine("debit", "purchases", 23_760, {
            taxCategory: "purchase_8_reduced",
          }),
          draftLine("credit", "accounts_payable", 23_760, {
            subAccountCode: PRODUCE.payable,
          }),
        ],
      }),
    ],
  };
}

/** The greengrocer of the bill from an unknown sender. */
const PRODUCE = {
  name: supplierName("tsubame_produce"),
  payable: "supplier-tsubame_produce",
  registrationNumber: registrationNumberOf("tsubame_produce")!,
  unknownSender: "seikyu@tsubame-seika-billing.example",
};

/**
 * The contracts that the demo's books post each month (Plan 110 phase 6):
 * the rent and a phone line, both from the first month of the books.
 */
function demoFixedEntries(now: number): LedgerFixedEntry[] {
  const firstMonth = monthOf(now, 3);
  const fixed = (
    seq: number,
    memo: string,
    counterparty: string,
    accountCode: string,
    amount: number,
    dayOfMonth: number,
  ): LedgerFixedEntry => ({
    fixedEntryId: `fix_${String(seq).padStart(32, "0")}`,
    seq,
    memo,
    counterparty,
    registrationNumber: null,
    debit: {
      accountCode,
      subAccountCode: null,
      taxCategory: null,
      invoiceState: null,
    },
    credit: { accountCode: "ordinary_deposits", subAccountCode: null },
    amount,
    interest: null,
    schedule: [],
    dayOfMonth,
    firstMonth,
    endMonth: null,
    documentIds: [],
    state: "active",
    actor: { kind: "person", id: DEMO_PERSON.userId },
    addedAt: `${firstMonth}-01T09:00:00.000Z`,
    endedAt: null,
    endedBy: null,
    requestKey: `demo:fixed-${seq}`,
    requestDigest: "0".repeat(64),
  });
  return [
    fixed(1, TEXT.rentContract, TEXT.landlord, "rent", 180_000, 25),
    fixed(2, TEXT.phoneLine, TEXT.telco, "communication", 6_600, 27),
  ];
}

function answer(body: object): DemoAnswer {
  return { status: 200, body };
}

/** The books of the demo: a company whose business year starts in April. */
function demoBooks(now: number, openingEntryId: string): SetUpBooks["books"] {
  return {
    booksId: BOOKS_ID,
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: monthOf(now, 3),
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    packVersion: 1,
    retainedEarningsAccountCode: "retained_earnings",
    openingEntryId,
    setUpAt: `${monthOf(now, 3)}-01T09:00:00.000Z`,
  };
}

type SetUpBooks = Extract<BooksView, { state: "set_up" }>;

const MONTH = /^\/books\/months\/([0-9]{4}-[0-9]{2})$/u;
const YEAR =
  /^\/books\/years\/([0-9]{4}-[0-9]{2})(?:\/(assets|facts)|\/returns\/(consumption|corporate|local|assets))?$/u;
const CLOSE = /^\/books\/months\/([0-9]{4}-[0-9]{2})\/close$/u;
const DOCUMENT = /^\/books\/documents\/(doc_[0-9a-f]{32})(\/file)?$/u;
const LEDGER =
  /^\/books\/accounts\/([a-z0-9_.-]+)\/ledger\/([0-9]{4}-[0-9]{2})$/u;
const STATEMENT = /^\/books\/statements\/([a-z0-9_.-]+)\/([0-9]{4}-[0-9]{2})$/u;

export const booksArea: DemoArea = (request) => {
  if (request.path !== "/books" && !request.path.startsWith("/books/"))
    return null;
  if (!isRead(request)) return NOT_SAVED;
  const now = Date.now();
  const { entries, bills } = withBills(demoEntries(now));
  const books = demoBooks(now, entries[0]!.entryId);
  if (request.path === "/books") {
    const months = [...new Set(entries.map((entry) => entry.period))]
      .sort()
      .reverse();
    const view: BooksView = {
      state: "set_up",
      books,
      accounts: [...ACCOUNTS],
      taxCategories: [...TAX_CATEGORIES],
      invoiceStates: [],
      timeZone: "Asia/Tokyo",
      officeRule: null,
      periods: months.map((month) => ({
        month,
        state: month < monthOf(now, 1) ? "closed" : "open",
        entryCount: entries.filter((entry) => entry.period === month).length,
        closedAt: month < monthOf(now, 1) ? `${month}-28T09:00:00.000Z` : null,
      })),
      receiptPostLimit: 10_000,
    };
    return answer(view);
  }
  if (request.path === "/books/fixed-entries")
    return answer({ fixedEntries: demoFixedEntries(now) });
  if (request.path === "/books/statement-accounts")
    return answer(demoStatementAccounts());
  const statement = STATEMENT.exec(request.path);
  if (statement !== null) {
    const view = demoStatement({
      entries,
      code: statement[1]!,
      month: statement[2]!,
      ended: monthOf(now, 1),
      atClose: closeFixedPosts(entries, statement[2]!, now),
    });
    return view === null ? null : answer(view);
  }
  const waiting = demoWaiting(now);
  const yearEnd: DemoYearBooks = {
    books,
    accounts: ACCOUNTS,
    taxCategories: TAX_CATEGORIES,
    entries,
    balances: (each) => trialBalance(entries, each).rows,
    firstOpenMonth: monthOf(now, 1),
    waitingDrafts: waiting.drafts.length,
    today: dayOf(now),
  };
  if (request.path === "/books/dates") return answer(demoTaxDates(yearEnd));
  const year = YEAR.exec(request.path);
  if (year !== null) {
    const [, id = "", part, taxReturn] = year;
    if (
      taxReturn === "consumption" ||
      taxReturn === "corporate" ||
      taxReturn === "local" ||
      taxReturn === "assets"
    )
      return answer(demoReturn(yearEnd, id, taxReturn));
    return answer(
      part === "assets"
        ? demoAssets(yearEnd, id)
        : part === "facts"
          ? demoYearFacts(id)
          : demoYear(yearEnd, id),
    );
  }
  const month = MONTH.exec(request.path);
  if (month !== null)
    return answer({
      month: month[1],
      trialBalance: trialBalance(entries, month[1]!),
      entries: entries.filter((entry) => entry.period === month[1]),
      entriesTruncated: false,
      drafts: monthDrafts(waiting.drafts, month[1]!, now),
    });
  const close = CLOSE.exec(request.path);
  if (close !== null) return answer(demoMonthClose(entries, close[1]!, now));
  const documents = [...waiting.documents, ...bills];
  if (request.path === "/books/documents")
    return answer({
      documents: searchDemoDocuments(entries, documents, request.query),
      truncated: false,
    });
  const document = DOCUMENT.exec(request.path);
  if (document !== null) {
    const found = documents.find(
      (each) => each.document.documentId === document[1],
    );
    if (found === undefined) return null;
    return document[2] === undefined
      ? answer(found.document)
      : { status: 200, body: found.file };
  }
  const ledger = LEDGER.exec(request.path);
  if (ledger !== null)
    return answer(accountLedger(entries, ledger[1]!, ledger[2]!));
  if (request.path === "/books/suppliers") return answer(billSuppliers());
  if (request.path === "/books/open-items")
    return answer(demoOpenBills(entries, now));
  return null;
};

/**
 * The bills to pay of the demo (Plan 110 phase 3): each 買掛金 line of a live
 * entry is open in full, as nothing pays it yet.
 */
function demoOpenBills(
  entries: readonly LedgerEntry[],
  now: number,
): LedgerOpenItemList {
  const date = new Date(now).toISOString().slice(0, 10);
  // A transfer names the bill that it paid by the id of its source.
  const paid = new Set(
    entries.flatMap((entry) =>
      entry.source.kind === "bill_pay" ? [entry.source.id] : [],
    ),
  );
  return {
    accountCode: "accounts_payable",
    subAccountCode: null,
    date,
    items: entries.flatMap((entry) =>
      entry.reversedByEntryId !== null ||
      entry.bookDate > date ||
      (entry.source.kind === "bill" && paid.has(entry.source.id))
        ? []
        : entry.lines
            .filter(
              (line) =>
                line.accountCode === "accounts_payable" &&
                line.side === "credit",
            )
            .map((line) => ({
              entryId: entry.entryId,
              lineNo: line.lineNo,
              bookDate: entry.bookDate,
              source: entry.source,
              subAccountCode: line.subAccountCode,
              side: line.side,
              amount: line.amount,
              openAmount: line.amount,
              counterparty: entry.counterparty,
              registrationNumber: entry.registrationNumber,
              memo: entry.memo,
              documentIds: entry.documentIds,
            })),
    ),
    truncated: false,
  };
}

/** The float that the demo shop leaves in the drawer at each close. */
const DEMO_FLOAT = 30_000;

/** The fixed entries that the close of `month` posts: those it lacks. */
function closeFixedPosts(
  entries: readonly LedgerEntry[],
  month: string,
  now: number,
): (BooksMonthClosePost & AtClose)[] {
  const inMonth = entries.filter((entry) => entry.period === month);
  return demoFixedEntries(now).flatMap((each) => {
    const plan = ledgerFixedEntryPlan(each, month);
    const posted = inMonth.some((entry) =>
      entry.lines.some((line) => line.accountCode === each.debit.accountCode),
    );
    return plan === undefined || posted
      ? []
      : [
          {
            kind: "fixed_entry" as const,
            bookDate: plan.bookDate,
            memo: each.memo,
            amount: each.amount ?? 0,
          },
        ];
  });
}

/**
 * The Close sheet of the demo (Plan 110 phase 7): the months before last
 * month are closed with their proof; last month has ended. Its bank and
 * card statements have lines with no entry, which wait in the journal, so
 * those three checks fail until the rows post; the person types the count
 * of the safe. The close posts the fixed entries that the month lacks and
 * the stock.
 */
function demoMonthClose(
  entries: readonly LedgerEntry[],
  month: string,
  now: number,
): BooksMonthCloseView {
  const lastMonth = monthOf(now, 1);
  const cash =
    trialBalance(entries, month).rows.find((row) => row.accountCode === "cash")
      ?.closing ?? 0;
  const safe = cash - DEMO_FLOAT;
  const lastDay = ledgerLastDay(month);
  const base = {
    month,
    closesFrom: `${ledgerNextMonth(month)}-01`,
    checks: [],
    posts: [],
    safeBalance: safe,
    closedAt: null,
    closedBy: null,
    proof: null,
  };
  if (month > lastMonth) return { ...base, state: "not_ended" };
  if (month < lastMonth)
    return {
      ...base,
      state: "closed",
      closedAt: `${ledgerNextMonth(month)}-03T09:00:00.000Z`,
      closedBy: { kind: "person", id: DEMO_PERSON.userId },
      proof: {
        balances: [
          {
            accountCode: "cash",
            subAccountCode: "drawer",
            balance: DEMO_FLOAT,
            basis: "next_float",
          },
          {
            accountCode: "cash",
            subAccountCode: "safe",
            balance: safe,
            basis: "counted",
          },
        ],
        checks: [],
      },
    };
  const check = (
    code: BooksMonthCloseCheck["code"],
    state: BooksMonthCloseCheck["state"],
    facts: Partial<BooksMonthCloseCheck> = {},
  ): BooksMonthCloseCheck => ({
    code,
    state,
    dates: [],
    month: null,
    count: null,
    books: null,
    expected: null,
    account: null,
    accountCode: null,
    ...facts,
  });
  const opening = entries[0]!;
  const fixed = closeFixedPosts(entries, month, now);
  const waiting = monthDrafts([], month, now).length;
  return {
    ...base,
    state: "open",
    checks: [
      check("earlier", "ok"),
      check("opening", "ok", {
        dates: [opening.bookDate],
        books: opening.lines
          .filter((line) => line.side === "debit")
          .reduce((sum, line) => sum + line.amount, 0),
      }),
      check("days", "ok", { count: demoOpenDays(month).length }),
      check("day_entries", "ok", { count: 0 }),
      check("nothing_waits", waiting === 0 ? "ok" : "fail", {
        count: waiting,
      }),
      check("sub_accounts", "ok"),
      check("drawer", "ok", {
        dates: [lastDay],
        books: DEMO_FLOAT,
        expected: DEMO_FLOAT,
      }),
      check("safe", "todo", { books: safe }),
      ...demoStatementChecks({ entries, month, atClose: fixed }),
    ],
    posts: [
      ...fixed,
      {
        kind: "stock",
        bookDate: lastDay,
        memo: `期末棚卸高 ${month}`,
        amount: null,
      },
    ],
  };
}

/**
 * The suppliers of the bill band. Every other supplier of the example shop
 * has a T-number; the demo keeps no lot without an invoice cost.
 */
function billSuppliers(): BooksSupplierList {
  return {
    suppliers: SUPPLIERS.map((supplier) => ({
      supplierId: supplier.id,
      displayName: supplierName(supplier.id),
      invoiceRegistrationNumber: registrationNumberOf(supplier.id),
      subAccountCode: `supplier-${supplier.id}`,
      lots: [],
    })),
  };
}

/** The T-number of every other supplier of the example shop, else null. */
function registrationNumberOf(supplierId: string): string | null {
  const index = SUPPLIERS.findIndex((supplier) => supplier.id === supplierId);
  return index % 2 === 0
    ? `T${String(7_010_001_000_000 + index * 1_111)}`
    : null;
}

/** The room of the Books page: the demo person alone, who changes nothing. */
export function booksRoom(
  path: string,
  participant: () => CollaborationParticipant<null>,
): Room | null {
  return path.endsWith("/books/socket")
    ? presenceRoom<BooksSelection, BooksRoomEvent>({
        protocol: createPresenceProtocol(BOOKS_ROOM_SPEC),
        participants: () => [participant()],
      })
    : null;
}
