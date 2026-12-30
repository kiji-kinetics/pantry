// Plan 110, phase 5: the one-time read of a receipt photo. After Add a
// receipt, Sous Chef reads the photo once, with no tools, and Books fills the
// row that waits; the rule of D4 posts it when each condition holds. A
// misread amount (its printed tax does not fit), a missing printed tax, an
// old date and a second receipt of the same shop, date and total wait, each
// with its reason; a known shop is found by its T-number when the receipt
// spells its name another way. A T-number that no earlier entry of the shop
// has waits: the first one of the Corner shop until the owner confirms it,
// another T-number of the same shop, and one that fails the check digit of a
// corporate number; another shop's receipt with the Corner shop's T-number
// waits and does not take the Corner shop's account. The owner clears a
// misread T-number on a confirm and corrects one on a live entry, and the
// invoice state follows. A duplicate behind 500 earlier entries of a shop is
// found, and a duplicate check that the engine does not answer makes the row
// wait; a date that the calendar lacks and a date before the books keep the
// rest of the read. An admin sets the limit of D4 on the Books page, and the
// chat agent proposes a new limit on a card that only an admin or the owner
// confirms.
import { http, type HttpResponseResolver } from "msw";
import { env } from "cloudflare:test";
import { expect, it, vi } from "vitest";
import { encodeBase64, isRecord } from "@kiji-kinetics/std";
import type { LedgerDraft } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { booksReason } from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  addReceipt,
  books,
  booksDate,
  draftOf,
  month,
  photo,
  view,
} from "./books-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  waitingOperations,
} from "./operation-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { openRouterText } from "./slack-journey-support";

const INSTRUCTIONS = "You read one photo of a receipt";
/** The T-number of the Corner shop: it holds the corporate check digit. */
const CORNER = "T9234567890123";
/** Another T-number with the check digit, for the Corner shop by mistake. */
const OTHER = "T2876543210987";
/** A T-number that fails the check digit (it should start with 9). */
const BAD_DIGIT = "T1234567890123";

it(
  "reads receipt photos once with no tools, posts a known small receipt with who paid, finds a known shop by its T-number, holds a new, changed, badly checked or missing T-number, a misread amount, a missing tax, an old date and a duplicate with their reasons, leaves each other row filled or as it was, and changes the limit on the page or on the agent's card",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "read-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "read-register",
      "operator",
    );
    const now = new Date();
    // The books read today on the clock of Tokyo, which is never behind UTC.
    const today = booksDate(now);
    const longAgo = new Date(now.getTime() - 75 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const thisMonth = today.slice(0, 7);
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1),
      )
        .toISOString()
        .slice(0, 7),
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "debit",
          amount: 50_000,
        },
        { accountCode: "capital_stock", side: "credit", amount: 50_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    // The Corner shop is known: an earlier expense of supplies names it.
    const earlier = await books(fixture, owner, "POST", "/no-receipt", {
      bookDate: today,
      payee: "Corner shop",
      purpose: "Milk",
      amount: 800,
      accountCode: "supplies",
      paidBy: "drawer",
    });
    expect(earlier.status, JSON.stringify(earlier.body)).toBe(200);

    const photos = {
      posted: photo(2_480, 3_508, 11),
      newShop: photo(2_480, 3_508, 12),
      overLimit: photo(2_480, 3_508, 13),
      noPayer: photo(2_480, 3_508, 14),
      unread: photo(2_480, 3_508, 15),
      held: photo(2_480, 3_508, 16),
      misread: photo(2_480, 3_508, 17),
      noTax: photo(2_480, 3_508, 18),
      old: photo(2_480, 3_508, 19),
      duplicate: photo(2_480, 3_508, 20),
      byNumber: photo(2_480, 3_508, 21),
      firstNumber: photo(2_480, 3_508, 22),
      otherNumber: photo(2_480, 3_508, 23),
      badDigit: photo(2_480, 3_508, 24),
      noNumber: photo(2_480, 3_508, 25),
      otherShop: photo(2_480, 3_508, 26),
      bulk: photo(2_480, 3_508, 27),
      noSuchDay: photo(2_480, 3_508, 28),
      beforeBooks: photo(2_480, 3_508, 29),
      engineDown: photo(2_480, 3_508, 30),
    };
    const year = Number(today.slice(0, 4));
    const model = readingModel([
      [
        photos.firstNumber,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 756, tax: 56 }],
          total: 756,
          accountCode: null,
        },
      ],
      [
        photos.otherNumber,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: OTHER,
          lines: [{ ratePercent: 8, amount: 432, tax: 32 }],
          total: 432,
          accountCode: null,
        },
      ],
      [
        photos.badDigit,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: BAD_DIGIT,
          lines: [{ ratePercent: 8, amount: 216, tax: 16 }],
          total: 216,
          accountCode: null,
        },
      ],
      // A blurry T-number that the model could not read.
      [
        photos.noNumber,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: null,
          lines: [{ ratePercent: 8, amount: 324, tax: 24 }],
          total: 324,
          accountCode: null,
        },
      ],
      [
        photos.posted,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 1_080, tax: 80 }],
          total: 1_080,
          accountCode: "advertising",
        },
      ],
      [
        photos.newShop,
        {
          bookDate: today,
          counterparty: "Kappabashi Tools",
          registrationNumber: null,
          lines: [{ ratePercent: 10, amount: 4_400, tax: 400 }],
          total: 4_400,
          accountCode: "supplies",
        },
      ],
      [
        photos.overLimit,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [
            { ratePercent: 8, amount: 10_800, tax: 800 },
            { ratePercent: 10, amount: 1_100, tax: 100 },
          ],
          total: 11_900,
          accountCode: null,
        },
      ],
      [
        photos.noPayer,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 540, tax: 40 }],
          total: 540,
          accountCode: null,
        },
      ],
      [photos.unread, "The photo is too dark to read."],
      // A receipt of ¥2,160 at 8% that prints ¥160 of tax, read as ¥2,760:
      // one rate, so the lines agree with the total, but ¥160 is not the
      // tax of ¥2,760 (¥204).
      [
        photos.misread,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 2_760, tax: 160 }],
          total: 2_760,
          accountCode: null,
        },
      ],
      [
        photos.noTax,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 10, amount: 330, tax: null }],
          total: 330,
          accountCode: null,
        },
      ],
      [
        photos.old,
        {
          bookDate: longAgo,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 864, tax: 64 }],
          total: 864,
          accountCode: null,
        },
      ],
      // The milk of the "No receipt" expense: the same shop, date and total.
      [
        photos.duplicate,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 800, tax: 59 }],
          total: 800,
          accountCode: null,
        },
      ],
      // Another shop whose receipt the model read with the Corner shop's
      // T-number.
      [
        photos.otherShop,
        {
          bookDate: today,
          counterparty: "Asakusa Paper",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 10, amount: 1_650, tax: 150 }],
          total: 1_650,
          accountCode: "advertising",
        },
      ],
      // The receipt of the 501st "No receipt" expense of the Bulk Flour shop.
      [
        photos.bulk,
        {
          bookDate: today,
          counterparty: "Bulk Flour",
          registrationNumber: null,
          lines: [{ ratePercent: 8, amount: 777, tax: 58 }],
          total: 777,
          accountCode: null,
        },
      ],
      // A day that the calendar lacks, and a date two years before the books.
      [
        photos.noSuchDay,
        {
          bookDate: `${String(year)}-02-30`,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 594, tax: 44 }],
          total: 594,
          accountCode: null,
        },
      ],
      [
        photos.beforeBooks,
        {
          bookDate: `${String(year - 2)}-01-15`,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 270, tax: 20 }],
          total: 270,
          accountCode: null,
        },
      ],
      // A known small receipt of the Corner shop that would post, read while
      // the engine does not answer the list of the duplicate check.
      [
        photos.engineDown,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 1_188, tax: 88 }],
          total: 1_188,
          accountCode: null,
        },
      ],
      // The Corner shop under another spelling of its name, a branch, with
      // its T-number.
      [
        photos.byNumber,
        {
          bookDate: today,
          counterparty: "CORNER SHOP 駅前店",
          registrationNumber: CORNER,
          lines: [
            { ratePercent: 8, amount: 1_620, tax: 120 },
            { ratePercent: 10, amount: 220, tax: 20 },
          ],
          total: 1_840,
          accountCode: "advertising",
        },
      ],
      [
        photos.held,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: CORNER,
          lines: [{ ratePercent: 8, amount: 648, tax: 48 }],
          total: 648,
          accountCode: null,
        },
      ],
    ]);
    network.use(model.handler);

    // 1. The first receipt with the Corner shop's T-number: the shop is
    //    known by its name, but no earlier entry has the T-number, so the
    //    filled row waits and names it. The owner compares it with the
    //    receipt and confirms the row, which makes the T-number known.
    const firstRow = await readRow(
      fixture,
      operator,
      photos.firstNumber,
      today,
      "drawer",
      owner,
    );
    expect(firstRow).toMatchObject({
      state: "waiting",
      reason: booksReason("receipt", ["registration_new"]),
      registrationNumber: CORNER,
      lines: [
        { accountCode: "supplies", amount: 756 },
        { side: "credit", accountCode: "suspense_payments", amount: 756 },
      ],
    });
    const firstConfirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${firstRow!.draftId}/confirm`,
      {
        version: firstRow!.version,
        bookDate: today,
        memo: firstRow!.memo,
        lines: [
          {
            accountCode: "supplies",
            side: "debit",
            amount: 756,
            taxCategory: "purchase_8_reduced",
          },
          { accountCode: "suspense_payments", side: "credit", amount: 756 },
        ],
      },
    );
    expect(firstConfirmed.status, JSON.stringify(firstConfirmed.body)).toBe(
      200,
    );
    const firstEntry = await entryOfSource(
      fixture,
      owner,
      thisMonth,
      firstRow!,
    );
    expect(firstEntry).toMatchObject({
      counterparty: "Corner shop",
      registrationNumber: CORNER,
      confirmer: { kind: "person", id: owner.userId },
    });

    // 2. An operator adds a receipt at the Register, paid from the drawer.
    //    The Corner shop and its T-number are known, the sums agree and the
    //    total is under ¥10,000: the read posts it as Sous Chef, under the
    //    rule of D4, with the account of the shop's earlier entry and not
    //    the model's choice.
    const postedRow = draftOf(
      (await addReceipt(fixture, operator, photos.posted, today, "drawer"))
        .body,
    );
    await expect
      .poll(() => entryOfSource(fixture, owner, thisMonth, postedRow), {
        timeout: 60_000,
      })
      .toBeDefined();
    const postedEntry = await entryOfSource(
      fixture,
      owner,
      thisMonth,
      postedRow,
    );
    expect(postedEntry).toMatchObject({
      bookDate: today,
      counterparty: "Corner shop",
      registrationNumber: CORNER,
      actor: { kind: "person", id: operator.userId },
      lines: [
        {
          accountCode: "supplies",
          side: "debit",
          amount: 1_080,
          taxCategory: "purchase_8_reduced",
          invoiceState: "qualified",
        },
        { accountCode: "suspense_payments", side: "credit", amount: 1_080 },
      ],
    });

    // 3. A shop with no earlier entry: the row fills with the model's
    //    account and waits for a person.
    const newShopRow = await readRow(
      fixture,
      admin,
      photos.newShop,
      today,
      "card",
    );
    expect(newShopRow).toMatchObject({
      state: "waiting",
      counterparty: "Kappabashi Tools",
      reason: "Sous Chef read the receipt.",
      lines: [
        {
          side: "debit",
          accountCode: "supplies",
          amount: 4_400,
          taxCategory: "purchase_10",
        },
        { side: "credit", accountCode: "other_payables", amount: 4_400 },
      ],
    });

    // 4. A known shop over the limit, at two rates: filled, waits.
    const overRow = await readRow(
      fixture,
      owner,
      photos.overLimit,
      today,
      "drawer",
    );
    expect(overRow).toMatchObject({
      state: "waiting",
      lines: [
        {
          accountCode: "supplies",
          amount: 10_800,
          taxCategory: "purchase_8_reduced",
        },
        { accountCode: "supplies", amount: 1_100, taxCategory: "purchase_10" },
        { side: "credit", accountCode: "suspense_payments", amount: 11_900 },
      ],
    });

    // 5. Nobody said who paid: filled, waits for a person to say it.
    const noPayerRow = await readRow(fixture, owner, photos.noPayer, today);
    expect(noPayerRow).toMatchObject({
      state: "waiting",
      lines: [
        { accountCode: "supplies", amount: 540 },
        { side: "credit", accountCode: null, amount: 540 },
      ],
    });

    // 6. An answer that is no read leaves the row as it was.
    const unreadAdded = draftOf(
      (await addReceipt(fixture, owner, photos.unread, today, "drawer")).body,
    );
    await expect
      .poll(() => model.answered(photos.unread), { timeout: 60_000 })
      .toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const unreadRow = (await month(fixture, owner, thisMonth)).drafts.find(
      (each) => each.draftId === unreadAdded.draftId,
    );
    expect(unreadRow).toMatchObject({
      state: "waiting",
      version: unreadAdded.version,
      reason: unreadAdded.reason,
    });

    // 7. The checks of the read. Each row fills, waits for a person and
    //    names the checks that failed; nothing posts.
    const misreadRow = await readRow(
      fixture,
      operator,
      photos.misread,
      today,
      "drawer",
      owner,
    );
    expect(misreadRow).toMatchObject({
      state: "waiting",
      reason: booksReason("receipt", ["amounts"]),
      registrationNumber: CORNER,
      lines: [
        { accountCode: "supplies", amount: 2_760 },
        { side: "credit", accountCode: "suspense_payments", amount: 2_760 },
      ],
    });
    const noTaxRow = await readRow(
      fixture,
      owner,
      photos.noTax,
      today,
      "drawer",
    );
    expect(noTaxRow).toMatchObject({
      state: "waiting",
      reason: booksReason("receipt", ["tax"]),
    });
    const oldRow = await readRow(fixture, owner, photos.old, longAgo, "drawer");
    expect(oldRow).toMatchObject({
      state: "waiting",
      bookDate: longAgo,
      reason: booksReason("receipt", ["date"]),
    });
    const duplicateRow = await readRow(
      fixture,
      owner,
      photos.duplicate,
      today,
      "drawer",
    );
    expect(duplicateRow).toMatchObject({
      state: "waiting",
      reason: booksReason("receipt", ["duplicate"]),
    });
    // Another T-number for the Corner shop, whose earlier entries have
    // CORNER, a T-number that fails the check digit, and no T-number for
    // the shop whose entries have one: each waits.
    const otherRow = await readRow(
      fixture,
      owner,
      photos.otherNumber,
      today,
      "drawer",
    );
    expect(otherRow).toMatchObject({
      state: "waiting",
      registrationNumber: OTHER,
      reason: booksReason("receipt", ["registration_changed"]),
    });
    const badDigitRow = await readRow(
      fixture,
      owner,
      photos.badDigit,
      today,
      "drawer",
    );
    expect(badDigitRow).toMatchObject({
      state: "waiting",
      registrationNumber: BAD_DIGIT,
      reason: booksReason("receipt", ["registration_digit"]),
    });
    const noNumberRow = await readRow(
      fixture,
      owner,
      photos.noNumber,
      today,
      "drawer",
    );
    expect(noNumberRow).toMatchObject({
      state: "waiting",
      counterparty: "Corner shop",
      registrationNumber: null,
      reason: booksReason("receipt", ["registration_missing"]),
      lines: [
        { accountCode: "supplies", amount: 324 },
        { side: "credit", accountCode: "suspense_payments", amount: 324 },
      ],
    });

    // 7b. The owner corrects the T-numbers. The receipt with another
    //     T-number of the Corner shop was a misread: the owner clears it on
    //     the confirm, and the entry has no T-number, so its purchase is
    //     少額特例 (under ¥10,000), not 適格.
    const otherConfirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${otherRow!.draftId}/confirm`,
      {
        version: otherRow!.version,
        bookDate: today,
        memo: otherRow!.memo,
        registrationNumber: null,
        lines: [
          {
            accountCode: "supplies",
            side: "debit",
            amount: 432,
            taxCategory: "purchase_8_reduced",
          },
          { accountCode: "suspense_payments", side: "credit", amount: 432 },
        ],
      },
    );
    expect(otherConfirmed.status, JSON.stringify(otherConfirmed.body)).toBe(
      200,
    );
    const clearedEntry = await entryOfSource(
      fixture,
      owner,
      thisMonth,
      otherRow!,
    );
    expect(clearedEntry).toMatchObject({
      registrationNumber: null,
      lines: [
        { amount: 432, invoiceState: "small_amount" },
        { side: "credit", amount: 432 },
      ],
    });
    // The owner confirms the receipt with the T-number that fails the check
    // digit as it was read, then sees the mistake and corrects the live
    // entry: the replacement has the Corner shop's T-number.
    const digitConfirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${badDigitRow!.draftId}/confirm`,
      {
        version: badDigitRow!.version,
        bookDate: today,
        memo: badDigitRow!.memo,
        lines: [
          {
            accountCode: "supplies",
            side: "debit",
            amount: 216,
            taxCategory: "purchase_8_reduced",
          },
          { accountCode: "suspense_payments", side: "credit", amount: 216 },
        ],
      },
    );
    expect(digitConfirmed.status, JSON.stringify(digitConfirmed.body)).toBe(
      200,
    );
    const misreadEntry = await entryOfSource(
      fixture,
      owner,
      thisMonth,
      badDigitRow!,
    );
    expect(misreadEntry).toMatchObject({
      registrationNumber: BAD_DIGIT,
      lines: [{ amount: 216, invoiceState: "qualified" }, { amount: 216 }],
    });
    const corrected = await books(
      fixture,
      owner,
      "POST",
      `/entries/${misreadEntry!.entryId}/correct`,
      {
        reason: "The T-number was misread",
        bookDate: today,
        memo: misreadEntry!.memo,
        registrationNumber: CORNER,
        lines: [
          {
            accountCode: "supplies",
            side: "debit",
            amount: 216,
            taxCategory: "purchase_8_reduced",
          },
          { accountCode: "suspense_payments", side: "credit", amount: 216 },
        ],
      },
      "correct-misread-t-number",
    );
    expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
    const correctedEntry = (
      await month(fixture, owner, thisMonth)
    ).entries.find((entry) => entry.replacesEntryId === misreadEntry!.entryId);
    expect(correctedEntry).toMatchObject({
      counterparty: "Corner shop",
      registrationNumber: CORNER,
      lines: [{ amount: 216, invoiceState: "qualified" }, { amount: 216 }],
    });

    // 8. The Corner shop with another spelling of its name (a branch): its
    //    T-number finds the shop, so the receipt of two rates posts with the
    //    account of the shop's earlier entry, not the model's choice.
    const byNumberAdded = draftOf(
      (await addReceipt(fixture, operator, photos.byNumber, today, "drawer"))
        .body,
    );
    await expect
      .poll(() => entryOfSource(fixture, owner, thisMonth, byNumberAdded), {
        timeout: 60_000,
      })
      .toBeDefined();
    const byNumberEntry = await entryOfSource(
      fixture,
      owner,
      thisMonth,
      byNumberAdded,
    );
    expect(byNumberEntry).toMatchObject({
      counterparty: "CORNER SHOP 駅前店",
      registrationNumber: CORNER,
      confirmer: { kind: "app", id: "books.receipt_rule" },
      lines: [
        {
          accountCode: "supplies",
          amount: 1_620,
          taxCategory: "purchase_8_reduced",
          invoiceState: "qualified",
        },
        {
          accountCode: "supplies",
          amount: 220,
          taxCategory: "purchase_10",
          invoiceState: "qualified",
        },
        { accountCode: "suspense_payments", side: "credit", amount: 1_840 },
      ],
    });

    // 8b. Another shop's receipt with the Corner shop's T-number: the
    //     earlier entries of the T-number name another shop, so the row
    //     waits and keeps the model's account, not the Corner shop's.
    const otherShopRow = await readRow(
      fixture,
      operator,
      photos.otherShop,
      today,
      "drawer",
      owner,
    );
    expect(otherShopRow).toMatchObject({
      state: "waiting",
      counterparty: "Asakusa Paper",
      registrationNumber: CORNER,
      reason: booksReason("receipt", ["registration_shop"]),
      lines: [
        { accountCode: "advertising", amount: 1_650 },
        { side: "credit", accountCode: "suspense_payments", amount: 1_650 },
      ],
    });

    // 8c. The Bulk Flour shop has 500 "No receipt" expenses today and one of
    //     ¥777. The receipt of that ¥777 is the 501st entry of the shop: the
    //     duplicate check reads each page and finds it, so the row waits.
    for (let batch = 0; batch < 20; batch += 1)
      await Promise.all(
        Array.from({ length: 25 }, async () => {
          const bulk = await books(fixture, owner, "POST", "/no-receipt", {
            bookDate: today,
            payee: "Bulk Flour",
            purpose: "Flour",
            amount: 100,
            accountCode: "supplies",
            paidBy: "drawer",
          });
          expect(bulk.status, JSON.stringify(bulk.body)).toBe(200);
        }),
      );
    const lastBulk = await books(fixture, owner, "POST", "/no-receipt", {
      bookDate: today,
      payee: "Bulk Flour",
      purpose: "Flour, the big sack",
      amount: 777,
      accountCode: "supplies",
      paidBy: "drawer",
    });
    expect(lastBulk.status, JSON.stringify(lastBulk.body)).toBe(200);
    const bulkRow = await readRow(
      fixture,
      operator,
      photos.bulk,
      today,
      "drawer",
      owner,
    );
    expect(bulkRow).toMatchObject({
      state: "waiting",
      counterparty: "Bulk Flour",
      reason: booksReason("receipt", ["duplicate"]),
    });

    // 8d. A date that the calendar lacks reads as no date, and a date
    //     before the books drops: each row keeps its own date and the rest
    //     of the read, and waits.
    const noSuchDayRow = await readRow(
      fixture,
      owner,
      photos.noSuchDay,
      today,
      "drawer",
    );
    expect(noSuchDayRow).toMatchObject({
      state: "waiting",
      bookDate: today,
      counterparty: "Corner shop",
      registrationNumber: CORNER,
      reason: booksReason("receipt", []),
      lines: [
        { accountCode: "supplies", amount: 594 },
        { side: "credit", accountCode: "suspense_payments", amount: 594 },
      ],
    });
    const beforeBooksRow = await readRow(
      fixture,
      owner,
      photos.beforeBooks,
      today,
      "drawer",
    );
    expect(beforeBooksRow).toMatchObject({
      state: "waiting",
      bookDate: today,
      counterparty: "Corner shop",
      reason: booksReason("receipt", ["before_books"]),
      lines: [
        { accountCode: "supplies", amount: 270 },
        { side: "credit", accountCode: "suspense_payments", amount: 270 },
      ],
    });

    // 8e. The engine does not answer the duplicate check (a list of a month
    //     by T-number or name): the known small receipt that would post
    //     waits, and its reason says that the earlier entries were not read.
    //     The fake engine answers only that list with 503; each other call
    //     reaches the real engine.
    const ledger = env.LEDGER;
    const realFetch = ledger.fetch.bind(ledger);
    const refusedLists: string[] = [];
    const engineDown = vi
      .spyOn(ledger, "fetch")
      .mockImplementation(async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (
          request.method === "GET" &&
          url.pathname.endsWith("/entries") &&
          url.searchParams.has("month") &&
          (url.searchParams.has("registrationNumber") ||
            url.searchParams.has("counterparty"))
        ) {
          refusedLists.push(url.search);
          return Response.json(
            { error: { code: "unavailable", message: "Down" } },
            { status: 503 },
          );
        }
        return realFetch(request);
      });
    let engineDownRow: LedgerDraft | undefined;
    try {
      engineDownRow = await readRow(
        fixture,
        operator,
        photos.engineDown,
        today,
        "drawer",
        owner,
      );
    } finally {
      engineDown.mockRestore();
    }
    expect(refusedLists.length).toBeGreaterThan(0);
    expect(engineDownRow).toMatchObject({
      state: "waiting",
      counterparty: "Corner shop",
      reason: booksReason("receipt", ["lookup"]),
      lines: [
        { accountCode: "supplies", amount: 1_188 },
        { side: "credit", accountCode: "suspense_payments", amount: 1_188 },
      ],
    });

    // 9. The limit of D4 on the Books page: an operator cannot change it.
    //    An admin sets "Never", and the same known small receipt with who
    //    paid then fills and waits for a person.
    const limitPath = "/receipt-post-limit";
    expect(await limitOf(fixture, owner)).toBe(10_000);
    const byOperator = await books(fixture, operator, "POST", limitPath, {
      receiptPostLimit: 0,
    });
    expect(byOperator.status).not.toBe(200);
    expect(await limitOf(fixture, owner)).toBe(10_000);
    const tooHigh = await books(fixture, admin, "POST", limitPath, {
      receiptPostLimit: 50_000,
    });
    expect(tooHigh.status).toBe(422);
    const never = await books(fixture, admin, "POST", limitPath, {
      receiptPostLimit: 0,
    });
    expect(never.status, JSON.stringify(never.body)).toBe(200);
    expect(never.body).toMatchObject({ receiptPostLimit: 0 });
    const heldRow = await readRow(fixture, admin, photos.held, today, "drawer");
    expect(heldRow).toMatchObject({
      state: "waiting",
      counterparty: "Corner shop",
      lines: [
        { accountCode: "supplies", amount: 648 },
        { side: "credit", accountCode: "suspense_payments", amount: 648 },
      ],
    });

    // Each read was one model call with the photo and no tools.
    expect(model.reads).toHaveLength(20);
    for (const read of model.reads) {
      expect(read.tools).toBe(0);
      expect(read.sawPhoto).toBe(true);
      expect(read.sawAccounts).toBe(true);
    }

    // 10. The owner asks the agent for a limit of ¥5,000 and allows the
    //    capability that the agent asks for. The card says the change;
    //    nothing changes until a person confirms it, and an operator cannot
    //    confirm it. The owner confirms, and the books keep ¥5,000.
    const journey = installScriptedModel({
      LIMITFIVE: {
        tool: "ledger_receipt_limit_set",
        args: { receiptPostLimit: 5_000 },
        ask: ["books.settings.change"],
      },
    });
    const chat = await scriptedChat(fixture, owner, "LIMITFIVE");
    expect(lastScriptedOutput(journey, "LIMITFIVE")).toContain(
      "operation_staged",
    );
    const [card, ...otherCards] = await waitingOperations(fixture, owner);
    if (card === undefined) throw new Error("No card waits for the owner");
    expect(otherCards).toEqual([]);
    expect(card).toMatchObject({
      operation: "ledger_receipt_limit.set",
      level: 2,
      facts: [
        {
          label: { en: "A receipt posts by itself under" },
          before: "¥0",
          after: "¥5,000",
        },
      ],
    });
    expect(await limitOf(fixture, owner)).toBe(0);
    const cardByOperator = await decideOperation(
      fixture,
      operator,
      card,
      "allow",
    );
    expect(cardByOperator.status).toBe(404);
    expect(await limitOf(fixture, owner)).toBe(0);
    const cardConfirmed = await decideOperation(fixture, owner, card, "allow");
    expect(cardConfirmed.status, JSON.stringify(cardConfirmed.body)).toBe(200);
    expect(cardConfirmed.body).toMatchObject({
      outcome: { receiptPostLimit: 5_000, previousLimit: 0 },
    });
    await agentKnowsTheEnd(owner, chat);
    const limitAfterCard = await limitOf(fixture, owner);
    expect(limitAfterCard).toBe(5_000);

    await writeArtifact("plan-110/books-receipt-read.json", {
      posted: postedEntry,
      filled: { newShop: newShopRow, overLimit: overRow, noPayer: noPayerRow },
      checks: {
        misreadAmount: misreadRow,
        noPrintedTax: noTaxRow,
        oldDate: oldRow,
        duplicate: duplicateRow,
      },
      postedByRegistrationNumber: byNumberEntry,
      registrationChecks: {
        firstTime: firstRow,
        firstConfirmed: firstEntry,
        changed: otherRow,
        badDigit: badDigitRow,
        missing: noNumberRow,
        otherShop: otherShopRow,
      },
      registrationCorrections: {
        clearedOnConfirm: clearedEntry,
        misreadEntry,
        correctedEntry,
      },
      duplicateAfter500Entries: bulkRow,
      duplicateCheckWithEngineDown: engineDownRow,
      keptReads: { noSuchDay: noSuchDayRow, beforeBooks: beforeBooksRow },
      unread: unreadRow,
      heldUnderNever: heldRow,
      limitCard: { title: card.title, facts: card.facts },
      limitAfterCard,
      modelCalls: model.reads,
    });
  },
);

/** The limit of D4 that the Books page shows. */
async function limitOf(fixture: MemoryFixture, person: Member) {
  const books = await view(fixture, person);
  if (books.state !== "set_up") throw new Error("The books are not set up.");
  return books.receiptPostLimit;
}

/** Adds a receipt and waits until the read filled its row. */
async function readRow(
  fixture: MemoryFixture,
  person: Member,
  bytes: Uint8Array,
  bookDate: string,
  paidBy?: "drawer" | "card" | "me",
  reader: Member = person,
): Promise<LedgerDraft | undefined> {
  const added = draftOf(
    (await addReceipt(fixture, person, bytes, bookDate, paidBy)).body,
  );
  const filled = async () =>
    (await month(fixture, reader, bookDate.slice(0, 7))).drafts.find(
      (each) => each.draftId === added.draftId && each.version > added.version,
    );
  await expect.poll(filled, { timeout: 60_000 }).toBeDefined();
  return filled();
}

async function entryOfSource(
  fixture: MemoryFixture,
  person: Member,
  value: string,
  row: LedgerDraft,
) {
  return (await month(fixture, person, value)).entries.find(
    (entry) =>
      entry.source.kind === "receipt" && entry.source.id === row.documentIds[0],
  );
}

/**
 * A model that answers each receipt read by its photo, and records what each
 * read sent: the tools, the photo and the list of accounts.
 */
function readingModel(answers: readonly [Uint8Array, unknown][]) {
  const keyed = answers.map(([bytes, answer]) => ({
    photo: encodeBase64(bytes),
    text: typeof answer === "string" ? answer : JSON.stringify(answer),
  }));
  const answeredPhotos = new Set<string>();
  const reads: {
    tools: number;
    sawPhoto: boolean;
    sawAccounts: boolean;
  }[] = [];
  const reply = async ({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> => {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    const text = JSON.stringify(body);
    if (!text.includes(INSTRUCTIONS))
      return openRouterText("Noted.", "receipt_read_other");
    const match = keyed.find((each) => text.includes(each.photo));
    if (match === undefined) throw new Error("A read without a known photo");
    reads.push({
      tools: Array.isArray(body.tools) ? body.tools.length : 0,
      sawPhoto: text.includes(`data:image/png;base64,${match.photo}`),
      sawAccounts: text.includes("expenseAccounts"),
    });
    answeredPhotos.add(match.photo);
    return openRouterText(match.text, `receipt_read_${String(reads.length)}`);
  };
  return {
    reads,
    answered: (bytes: Uint8Array) => answeredPhotos.has(encodeBase64(bytes)),
    handler: http.post("https://openrouter.ai/api/v1/chat/completions", reply),
  };
}
