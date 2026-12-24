// What an agent reads of the books (FND-12). A shop has bills of a mill and
// of a dairy, a receipt that waits, and a month that ended. An administrator
// asks what the shop owes, why the month does not close, what a receipt
// says, and what the tax office gets. Each answer is the answer of the page,
// nothing posts, and the staff of the shop read none of it.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { readBooksYearFiles } from "@kiji-kinetics/area-books/server/year-files";
import { parseBooksSupplierList } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { parseBooksYearFilesView } from "@kiji-kinetics/area-books-contract/ui/etax-csv";
import { parseBooksMonthCloseView } from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { LedgerDocument } from "@kiji-kinetics/ledger-contracts";
import { isRecord } from "@kiji-kinetics/std";

import { books, month } from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { organisationDatabase } from "./organisation-database";
import {
  openReadShop,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";
import {
  booksMonths,
  DAIRY,
  MILL,
  openBooks,
  T_NUMBER,
} from "./read-shops/books";

it(
  "answers what the shop owes, why a month does not close and what the tax office gets, to administrators only",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "reads-books", "operator");
    await openReadShop(owner);

    const { ended, year } = booksMonths();
    // Before the setup there are no books, and the read says so.
    const agent = new ReadAgent();
    agent.listen();
    const none = await agent.ask(fixture, admin, {
      question: "Which checks of last month fail in the books?",
      tool: "books_month_checks_read",
      input: { month: ended },
    });
    expect(none.text).toContain("The shop has no books yet.");
    const { ingredient, documentId } = await openBooks(fixture);
    const before = await booksState(fixture, admin, [year, ended]);

    // 1. What the shop owes, with the deliveries that wait for a bill.
    const owed = await agent.ask(fixture, admin, {
      question: "仕入先にまだ払っていないお金はいくらありますか？",
      tool: "bill_suppliers_read",
    });
    expect(owed.found.slice(0, 3)).toContain("bill_suppliers_read");
    const page = parseBooksSupplierList(
      (await books(fixture, admin, "GET", "/suppliers")).body,
    );
    if (!page.ok) throw new Error("No suppliers on the page");
    const waiting = page.value.suppliers.find(
      ({ supplierId }) => supplierId === MILL,
    )?.lots;
    expect(waiting?.length).toBeGreaterThan(0);
    expect(owed.answer).toMatchObject({
      suppliers: [
        {
          supplierId: MILL,
          name: "Takanashi Mill",
          invoiceNumber: T_NUMBER,
          open: { amount: 43_200, bills: 1, oldestOn: `${ended}-05` },
          lots: waiting
            ?.slice(0, 8)
            .map(({ lotId }) => ({ lotId, item: ingredient })),
        },
        {
          supplierId: DAIRY,
          invoiceNumber: null,
          open: { amount: 8_640, bills: 1, oldestOn: `${ended}-12` },
          lots: [],
        },
      ],
      others: { amount: 0, bills: 0, oldestOn: null },
      total: { amount: 51_840, bills: 2, oldestOn: `${ended}-05` },
    });

    // 2. Why the month does not close: the checks of the Close sheet.
    const checks = await agent.ask(fixture, admin, {
      question: "Can I close last month, or is something still missing?",
      tool: "books_month_checks_read",
      input: { month: ended },
    });
    expect(checks.found.slice(0, 3)).toContain("books_month_checks_read");
    const sheet = parseBooksMonthCloseView(
      (await books(fixture, admin, "GET", `/months/${ended}/close`)).body,
    );
    if (!sheet.ok) throw new Error("No Close sheet");
    expect(checks.answer).toMatchObject({
      month: ended,
      state: "open",
      closesFrom: sheet.value.closesFrom,
      closedAt: null,
      checks: {
        items: sheet.value.checks.map(({ code, state, count, dates }) => ({
          check: code,
          state,
          count,
          dates: dates.slice(0, 31),
        })),
        more: false,
      },
    });
    const stops = rowsOf(
      isRecord(checks.answer) ? checks.answer.checks : null,
      "items",
    ).filter((check) => isRecord(check) && check.state === "fail");
    expect(stops).toContainEqual(
      expect.objectContaining({
        check: "nothing_waits",
        asks: "No entry of the month waits for a person.",
        count: 1,
      }),
    );
    expect(stops).toContainEqual(
      expect.objectContaining({ check: "earlier", month: year }),
    );

    // 3. The receipt: its paper is still the original, and no picture and no
    //    link to one is in the answer.
    const receipt = await agent.ask(fixture, admin, {
      question: "この領収書は紙の原本を捨ててもいいですか？",
      tool: "books_document_read",
      input: { documentId },
    });
    expect(receipt.found.slice(0, 3)).toContain("books_document_read");
    const document = (
      await books(fixture, admin, "GET", `/documents/${documentId}`)
    ).body as LedgerDocument;
    expect(receipt.answer).toMatchObject({
      documentId,
      kind: "receipt_photo",
      fileName: "receipt.png",
      pixels: 630_000,
      bytes: document.byteSize,
      sha256: document.sha256,
      addedBy: "person",
      mark: "copy",
      copyReasons: document.copyReasons,
      entryIds: document.entryIds,
    });
    expect(receipt.text).not.toMatch(/https?:|base64|\/file/u);

    // 4. The files for the tax office are the files of the page. A sum over
    //    too many entries is refused, not cut.
    const files = await agent.ask(fixture, admin, {
      question: "税務署に出すe-Taxのファイルはどれがありますか？",
      tool: "books_year_files_read",
      input: { year },
    });
    expect(files.found.slice(0, 3)).toContain("books_year_files_read");
    const listed = parseBooksYearFilesView(
      (await books(fixture, admin, "GET", `/years/${year}/files`)).body,
    );
    if (!listed.ok) throw new Error("No files on the page");
    expect(listed.value.files.length).toBeGreaterThan(1);
    expect(files.answer).toMatchObject({
      year,
      form: "company",
      state: "open",
      files: {
        items: listed.value.files.map((file) => ({
          key: file.key,
          form: file.formId,
          version: file.version,
          fileName: file.fileName,
          records: file.records,
          complete: file.complete,
        })),
        more: false,
      },
      typed: { items: listed.value.typed.map(({ title }) => ({ title })) },
    });
    expect(
      await readBooksYearFiles(
        { env, db: organisationDatabase(organisationId), organisationId },
        year,
        2,
      ),
    ).toMatchObject({ ok: false, error: { code: "books_read_too_large" } });

    // 5. The facts for the returns: defaults that nobody saved, then the
    //    facts that the owner types on the page.
    const defaults = await readOnPage(admin, "books_year_facts.read", { year });
    expect(defaults.body).toMatchObject({
      view: {
        savedAt: null,
        consumptionTax: { interimNational: 0, smallIssuer: "unknown" },
      },
    });
    expect(await factRows(organisationId)).toBe(0);
    const typed = await books(fixture, owner, "POST", `/years/${year}/facts`, {
      consumption: { interimNational: 120_000, baseSales: 18_400_000 },
      corporate: { staffCount: 7 },
    });
    expect(typed.status, JSON.stringify(typed.body)).toBe(200);
    const facts = await agent.ask(fixture, admin, {
      question: "What did we enter for the interim tax and the staff count?",
      tool: "books_year_facts_read",
      input: { year },
    });
    expect(facts.found.slice(0, 3)).toContain("books_year_facts_read");
    expect(facts.answer).toMatchObject({
      form: "company",
      savedAt: new Date(
        isRecord(typed.body) ? Number(typed.body.updatedAt) : 0,
      ).toISOString(),
      consumptionTax: { interimNational: 120_000, baseSales: 18_400_000 },
      company: { staffCount: 7, interimCorporate: 0 },
      soleProprietor: null,
    });

    // 6. The archive is for the owner.
    const archive = await agent.ask(fixture, owner, {
      question: "店を閉めたら、帳簿は何か月分保存されていますか？",
      tool: "books_archive_read",
    });
    expect(archive.found.slice(0, 3)).toContain("books_archive_read");
    const months = rowsOf(archive.answer, "months");
    expect(months).toContainEqual({
      month: ended,
      state: "open",
      entries: (await month(fixture, admin, ended)).entries.length,
      closedAt: null,
    });
    expect(archive.answer).toMatchObject({ state: "set_up", release: null });
    expect((await readOnPage(admin, "books_archive.read", {})).status).toBe(
      403,
    );

    // 7. The staff and a viewer read none of the books, and a record that the
    //    books do not have is missing.
    const inputs = {
      "books_month_checks.read": { month: ended },
      "bill_suppliers.read": {},
      "books_document.read": { documentId },
      "books_year_files.read": { year },
      "books_year_facts.read": { year },
      "books_archive.read": {},
    } as const;
    const refused = [];
    for (const [id, input] of Object.entries(inputs))
      for (const person of [staff, viewer]) {
        const closed = await readOnPage(person, id, input);
        expect(closed.status, id).toBe(403);
        expect(JSON.stringify(closed.body)).not.toMatch(/Mill|receipt\.png/u);
        refused.push({ id, answer: closed.body });
      }
    for (const [id, input] of [
      ["books_document.read", { documentId: `doc_${"0".repeat(32)}` }],
      ["books_year_files.read", { year: "2019-04" }],
      ["books_year_facts.read", { year: "2019-04" }],
    ] as const)
      expect((await readOnPage(admin, id, input)).status, id).toBe(404);

    // The questions posted nothing, and the receipt still waits.
    expect(await booksState(fixture, admin, [year, ended])).toEqual(before);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-books.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          owed: owed.answer,
          checks: checks.answer,
          receipt: receipt.answer,
          files: files.answer,
          facts: { defaults: defaults.body, typed: facts.answer },
          archive: archive.answer,
          refused,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

/** The entries and the rows that wait in some months, as the page has them. */
async function booksState(
  shop: Pick<Member, "organisationId">,
  person: Member,
  months: readonly string[],
): Promise<unknown> {
  return Promise.all(
    months.map(async (each) => {
      const { entries, drafts, trialBalance } = await month(shop, person, each);
      return {
        entries: entries.map((entry) => entry.entryId),
        drafts: drafts.map(({ draftId, state }) => [draftId, state]),
        trialBalance,
      };
    }),
  );
}

async function factRows(organisationId: Member["organisationId"]) {
  const row = await organisationDatabase(organisationId)
    .prepare(
      "SELECT COUNT(*) AS rows FROM books_year_facts WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ rows: number }>();
  return row?.rows;
}
