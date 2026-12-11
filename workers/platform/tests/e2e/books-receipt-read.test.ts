// Plan 110, phase 5: the one-time read of a receipt photo. After Add a
// receipt, Sous Chef reads the photo once, with no tools, and Books fills the
// row that waits; the rule of D4 posts it when each condition holds.
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import { encodeBase64, isRecord } from "@kiji-kinetics/std";
import type { LedgerDraft } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { addReceipt, books, draftOf, month, photo } from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import { openRouterText } from "./slack-journey-support";

const INSTRUCTIONS = "You read one photo of a receipt";

it(
  "reads receipt photos once with no tools, posts a known small receipt with who paid, and leaves each other row filled or as it was for a person",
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
    const today = now.toISOString().slice(0, 10);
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
    };
    const model = readingModel([
      [
        photos.posted,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: "T1234567890123",
          lines: [{ ratePercent: 8, amount: 1_080 }],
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
          lines: [{ ratePercent: 10, amount: 4_400 }],
          total: 4_400,
          accountCode: "supplies",
        },
      ],
      [
        photos.overLimit,
        {
          bookDate: today,
          counterparty: "Corner shop",
          registrationNumber: "T1234567890123",
          lines: [
            { ratePercent: 8, amount: 10_800 },
            { ratePercent: 10, amount: 1_100 },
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
          registrationNumber: null,
          lines: [{ ratePercent: 8, amount: 540 }],
          total: 540,
          accountCode: null,
        },
      ],
      [photos.unread, "The photo is too dark to read."],
    ]);
    network.use(model.handler);

    // 1. An operator adds a receipt at the Register, paid from the drawer.
    //    The Corner shop is known, the sums agree and the total is under
    //    ¥10,000: the read posts it as Sous Chef, under the rule of D4, with
    //    the account of the shop's earlier entry and not the model's choice.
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

    // 2. A shop with no earlier entry: the row fills with the model's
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

    // 3. A known shop over the limit, at two rates: filled, waits.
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

    // 4. Nobody said who paid: filled, waits for a person to say it.
    const noPayerRow = await readRow(fixture, owner, photos.noPayer, today);
    expect(noPayerRow).toMatchObject({
      state: "waiting",
      lines: [
        { accountCode: "supplies", amount: 540 },
        { side: "credit", accountCode: null, amount: 540 },
      ],
    });

    // 5. An answer that is no read leaves the row as it was.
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

    // Each read was one model call with the photo and no tools.
    expect(model.reads).toHaveLength(5);
    for (const read of model.reads) {
      expect(read.tools).toBe(0);
      expect(read.sawPhoto).toBe(true);
      expect(read.sawAccounts).toBe(true);
    }

    await writeArtifact("plan-110/books-receipt-read.json", {
      posted: postedEntry,
      filled: { newShop: newShopRow, overLimit: overRow, noPayer: noPayerRow },
      unread: unreadRow,
      modelCalls: model.reads,
    });
  },
);

/** Adds a receipt and waits until the read filled its row. */
async function readRow(
  fixture: MemoryFixture,
  person: Member,
  bytes: Uint8Array,
  bookDate: string,
  paidBy?: "drawer" | "card" | "me",
): Promise<LedgerDraft | undefined> {
  const added = draftOf(
    (await addReceipt(fixture, person, bytes, bookDate, paidBy)).body,
  );
  const filled = async () =>
    (await month(fixture, person, bookDate.slice(0, 7))).drafts.find(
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
