import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import { decodeBase64, encodeBase64, isRecord } from "@kiji-kinetics/std";
import type { LedgerDraft, LedgerEntry } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { addReceipt, books, booksDate, draftOf, month } from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import { network } from "./network";
import { openRouterText } from "./slack-journey-support";

type Truth = Readonly<{
  file: string;
  bookDate: string;
  counterparty: string;
  registrationNumber: string | null;
  lines: readonly Readonly<{
    ratePercent: number;
    amount: number;
    tax: number | null;
  }>[];
  total: number;
  duplicateOf: string | null;
}>;
type Bundle = Readonly<{
  model: string;
  today: string;
  knownShops: readonly Readonly<{ name: string; accountCode: string }>[];
  receipts: readonly Readonly<{
    truth: Truth;
    photo: string;
    answer: string;
  }>[];
}>;

const bundles = import.meta.glob<Bundle>(
  "../../../../output/plan-110/receipt-read-real/bundle.json",
  { eager: true, import: "default" },
);
const bundle = Object.values(bundles)[0];

it.skipIf(bundle === undefined)(
  "fills and posts receipt photos from the answers of a real model, and lists each wrong field and each post",
  { timeout: 600_000 },
  async (): Promise<void> => {
    if (bundle === undefined) return;
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const operator = await joinMember(
      fixture.organisationId,
      "real-read-register",
      "operator",
    );
    const today = booksDate();
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: `${String(Number(today.slice(0, 4)) - 1)}${today.slice(4, 7)}`,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "debit",
          amount: 500_000,
        },
        { accountCode: "capital_stock", side: "credit", amount: 500_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    for (const [index, shop] of bundle.knownShops.entries()) {
      const earlier = await books(fixture, owner, "POST", "/no-receipt", {
        bookDate: `${today.slice(0, 7)}-01`,
        payee: shop.name,
        purpose: "An earlier purchase",
        amount: 101 + index,
        accountCode: shop.accountCode,
        paidBy: "drawer",
      });
      expect(earlier.status, JSON.stringify(earlier.body)).toBe(200);
    }
    const answers = new Map(
      bundle.receipts.map((each) => [each.photo, each.answer]),
    );
    const reply = async ({
      request,
    }: Parameters<HttpResponseResolver>[0]): Promise<Response> => {
      const body: unknown = await request.json();
      if (!isRecord(body)) throw new Error("Invalid model request");
      const text = JSON.stringify(body);
      const photo = [...answers.keys()].find((each) => text.includes(each));
      if (photo === undefined) return openRouterText("Noted.", "real_other");
      return openRouterText(answers.get(photo)!, "real_read");
    };
    network.use(
      http.post("https://openrouter.ai/api/v1/chat/completions", reply),
    );

    const results = [];
    for (const receipt of bundle.receipts) {
      const bytes = decodeBase64(receipt.photo);
      if (bytes === null) throw new Error("Not a photo");
      expect(encodeBase64(bytes)).toBe(receipt.photo);
      const added = draftOf(
        (
          await addReceipt(
            fixture,
            operator,
            bytes,
            today,
            "drawer",
            "image/jpeg",
          )
        ).body,
      );
      const outcome = await settled(added, [
        today,
        receipt.truth.bookDate,
        readDate(receipt.answer) ?? today,
      ]);
      results.push({
        file: receipt.truth.file,
        truth: receipt.truth,
        answer: receipt.answer,
        wrongFields: wrongFields(receipt.truth, receipt.answer),
        ...outcome,
      });
    }

    async function settled(added: LedgerDraft, dates: readonly string[]) {
      const documentId = added.documentIds[0]!;
      const find = async () => {
        for (const value of new Set(dates.map((each) => each.slice(0, 7)))) {
          const read = await month(fixture, owner, value);
          const entry = read.entries.find(
            (each: LedgerEntry) =>
              each.source.kind === "receipt" && each.source.id === documentId,
          );
          if (entry !== undefined) return { outcome: "posted" as const, entry };
          const row = read.drafts.find(
            (each) => each.draftId === added.draftId && each.version > 1,
          );
          if (row !== undefined) return { outcome: "waits" as const, row };
        }
        return undefined;
      };
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const found = await find();
        if (found !== undefined) return found;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return { outcome: "unread" as const };
    }

    const posted = results.filter((each) => each.outcome === "posted");
    const postedWrong = posted.filter((each) => each.wrongFields.length > 0);
    await writeArtifact("plan-110/books-receipt-read-real.json", {
      model: bundle.model,
      today,
      receipts: results.length,
      posted: posted.length,
      postedWithAWrongField: postedWrong.map((each) => ({
        file: each.file,
        wrongFields: each.wrongFields,
      })),
      results,
    });
    expect(results.length).toBeGreaterThanOrEqual(20);
  },
);

function wrongFields(truth: Truth, answer: string): string[] {
  let read: unknown;
  try {
    read = JSON.parse(answer);
  } catch {
    return ["answer"];
  }
  if (!isRecord(read)) return ["answer"];
  const wrong: string[] = [];
  if (read.bookDate !== truth.bookDate) wrong.push("bookDate");
  const name = typeof read.counterparty === "string" ? read.counterparty : "";
  if (squeeze(name) !== squeeze(truth.counterparty)) wrong.push("counterparty");
  if ((read.registrationNumber ?? null) !== truth.registrationNumber)
    wrong.push("registrationNumber");
  if (read.total !== truth.total) wrong.push("total");
  const lines = Array.isArray(read.lines) ? read.lines.filter(isRecord) : [];
  for (const line of truth.lines) {
    const same = lines.find((each) => each.ratePercent === line.ratePercent);
    if (same === undefined) {
      wrong.push(`lines.${String(line.ratePercent)}`);
      continue;
    }
    if (same.amount !== line.amount)
      wrong.push(`lines.${String(line.ratePercent)}.amount`);
    if ((same.tax ?? null) !== line.tax)
      wrong.push(`lines.${String(line.ratePercent)}.tax`);
  }
  if (lines.length !== truth.lines.length) wrong.push("lines.count");
  return wrong;
}

function readDate(answer: string): string | null {
  try {
    const read: unknown = JSON.parse(answer);
    return isRecord(read) && typeof read.bookDate === "string"
      ? read.bookDate
      : null;
  } catch {
    return null;
  }
}

function squeeze(value: string): string {
  return value.normalize("NFKC").replaceAll(/\s/gu, "");
}
