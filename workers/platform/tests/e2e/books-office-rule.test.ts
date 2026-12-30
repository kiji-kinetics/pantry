// Plan 110: the office rule of the receipt photos (事務処理規程). With no
// rule, a receipt photo stays the original only within about 7 business days
// of its date: the photo of a receipt of three weeks ago is a copy, and the
// photo of today's receipt is the original. The owner asks the chat agent for
// the rule; the card names the business and the two people, nothing changes
// until a person confirms it, and an operator cannot confirm it or adopt the
// rule on the page. After the owner confirms, the rule is a document of the
// books whose text names them, and its first day is today in Tokyo. The rule
// does not reach back: the photo of three weeks ago stays a copy. A new
// version from the Documents sheet keeps the first day, and the same names
// again keep no new version. The engine journey proves the business cycle
// with a fixed clock (ledger-engine.test.ts).
import { expect, it } from "vitest";
import { parseLedgerDocumentList } from "@kiji-kinetics/ledger-contracts";
import { parseBooksDocumentView } from "@kiji-kinetics/area-books-contract/ui/books-view";

import { writeArtifact } from "./bake-support";
import {
  addReceipt,
  books,
  booksDate,
  confirm,
  confirmOlderCard,
  documentFile,
  draftOf,
  month,
  photo,
  postedEntry,
  setUpBooks,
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
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const NAMES = {
  business: "Boulangerie Kiji",
  manager: "Aiko Tanaka",
  operator: "Ren Sato",
};

it(
  "gives a receipt photo about 7 business days with no office rule, adopts the rule on the agent's card that only an admin or the owner confirms, keeps it as a document of the books from today, and keeps its first day for a new version",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const operator = await joinMember(
      fixture.organisationId,
      "rule-register",
      "operator",
    );
    const now = new Date();
    const today = booksDate(now);
    const [year, month, day] = today.split("-").map(Number) as [
      number,
      number,
      number,
    ];
    const threeWeeksAgo = new Date(Date.UTC(year, month - 1, day - 21))
      .toISOString()
      .slice(0, 10);
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: new Date(Date.UTC(year, month - 13, 1))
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
    const before = await view(fixture, owner);
    expect(before.state === "set_up" && before.officeRule).toBeNull();

    // 1. With no rule, the photo of a receipt of three weeks ago (more than
    //    7 business days) is a copy; the photo of today's receipt is the
    //    original. Both photos are large enough.
    const photoOf = async (bookDate: string, salt: number, memo: string) => {
      const row = draftOf(
        (
          await addReceipt(
            fixture,
            owner,
            photo(2_480, 3_508, salt),
            bookDate,
            "drawer",
          )
        ).body,
      );
      await confirm(fixture, owner, row.draftId, {
        bookDate,
        memo,
        counterparty: "Tsubame Paper",
        amount: 1_320,
        credit: { accountCode: "suspense_payments" },
      });
      return row.documentIds[0] ?? "";
    };
    const oldPhoto = await photoOf(threeWeeksAgo, 31, "Baking paper");
    const todayPhoto = await photoOf(today, 32, "Cake boxes");
    const marksWithoutRule = {
      threeWeeksAgo: await markOf(fixture, owner, oldPhoto),
      today: await markOf(fixture, owner, todayPhoto),
    };
    expect(marksWithoutRule).toEqual({
      threeWeeksAgo: "copy late",
      today: "original",
    });

    // 2. An operator cannot adopt the rule on the page.
    const byOperator = await books(
      fixture,
      operator,
      "POST",
      "/office-rule",
      NAMES,
    );
    expect(byOperator.status).not.toBe(200);

    // 3. The owner asks the agent for the rule. The card names the business
    //    and the two people; nothing changes until a person confirms it, and
    //    the operator cannot confirm it.
    const journey = installScriptedModel({
      ADOPTRULE: {
        tool: "ledger_office_rule_adopt",
        args: NAMES,
        ask: ["books.settings.change"],
      },
    });
    const chat = await scriptedChat(fixture, owner, "ADOPTRULE");
    expect(lastScriptedOutput(journey, "ADOPTRULE")).toContain(
      "operation_staged",
    );
    const [card, ...otherCards] = await waitingOperations(fixture, owner);
    if (card === undefined) throw new Error("No card waits for the owner");
    expect(otherCards).toEqual([]);
    expect(card).toMatchObject({
      operation: "ledger_office_rule.adopt",
      level: 2,
      title: { en: "Adopt the office rule of the receipt photos" },
      facts: [
        { label: { en: "Office rule" }, after: { en: "The first version" } },
        { label: { en: "Business" }, after: NAMES.business, written: true },
        { label: { en: "Manager" }, after: NAMES.manager, written: true },
        {
          label: { en: "Takes the photos" },
          after: NAMES.operator,
          written: true,
        },
      ],
    });
    expect(await ruleOf(fixture, owner)).toBeNull();
    const cardByOperator = await decideOperation(
      fixture,
      operator,
      card,
      "allow",
    );
    expect(cardByOperator.status).toBe(404);
    expect(await ruleOf(fixture, owner)).toBeNull();
    const cardConfirmed = await decideOperation(fixture, owner, card, "allow");
    expect(cardConfirmed.status, JSON.stringify(cardConfirmed.body)).toBe(200);
    expect(cardConfirmed.body).toMatchObject({ outcome: { changed: true } });
    await agentKnowsTheEnd(owner, chat);

    // 4. The rule is a document of the books from today in Tokyo. Its text
    //    names the business and the two people, and the input period of
    //    the business cycle. The rule does not reach back.
    const adopted = await ruleOf(fixture, owner);
    expect(adopted?.fromDate).toBe(today);
    const sameNames = await books(
      fixture,
      owner,
      "POST",
      "/office-rule",
      NAMES,
    );
    expect(sameNames.body).toMatchObject({
      documentId: adopted?.documentId,
      changed: false,
    });
    const firstText = await ruleText(fixture, owner, adopted?.documentId);
    const startLine = `この規程は、${year}年${month}月${day}日から施行する。`;
    for (const line of [
      "スキャナによる電子化保存規程",
      "事業者名　Boulangerie Kiji",
      "一　管理責任者　Aiko Tanaka",
      "二　作業担当者　Ren Sato",
      "業務の処理に係る通常の期間（2か月以内）を経過した後、速やか（おおむね7営業日以内）",
      startLine,
    ])
      expect(firstText).toContain(line);
    expect(firstText).not.toContain("に改定した。");
    expect(await markOf(fixture, owner, oldPhoto)).toBe("copy late");
    expect(await markOf(fixture, owner, todayPhoto)).toBe("original");

    // 5. A new version from the Documents sheet, with a new person for the
    //    photos, keeps the first day. The same names again keep no third
    //    version. Both versions are documents of the books.
    const newNames = { ...NAMES, operator: "Mio Kato" };
    const revised = await books(
      fixture,
      owner,
      "POST",
      "/office-rule",
      newNames,
    );
    expect(revised.status, JSON.stringify(revised.body)).toBe(200);
    expect(revised.body).toMatchObject({
      fromDate: today,
      changed: true,
      replacedDocumentId: adopted?.documentId,
    });
    const revisedRule = await ruleOf(fixture, owner);
    expect(revisedRule?.fromDate).toBe(today);
    expect(revisedRule?.documentId).not.toBe(adopted?.documentId);
    const secondText = await ruleText(fixture, owner, revisedRule?.documentId);
    expect(secondText).toContain("二　作業担当者　Mio Kato");
    expect(secondText).toContain(startLine);
    expect(secondText).toContain(
      `この規程は、${year}年${month}月${day}日に改定した。`,
    );
    const again = await books(fixture, owner, "POST", "/office-rule", newNames);
    expect(again.body).toMatchObject({
      documentId: revisedRule?.documentId,
      changed: false,
    });
    const listed = await books(fixture, owner, "GET", "/documents");
    const documents = parseLedgerDocumentList(listed.body);
    if (!documents.ok) throw new Error(JSON.stringify(listed.body));
    const versions = documents.value.documents
      .filter((each) => each.document.kind === "office_rule")
      .map((each) => each.document.documentId);
    expect(versions.sort()).toEqual(
      [adopted?.documentId, revisedRule?.documentId].sort(),
    );

    await writeArtifact("plan-110/books-office-rule.json", {
      today,
      marksWithoutRule,
      operatorAdopt: byOperator.status,
      card: { title: card.title, facts: card.facts },
      cardByOperator: cardByOperator.status,
      officeRule: adopted,
      marksAfterRule: {
        threeWeeksAgo: await markOf(fixture, owner, oldPhoto),
        today: await markOf(fixture, owner, todayPhoto),
      },
      newVersion: revisedRule,
      versions: versions.length,
      firstText,
      secondText,
    });
  },
);

/** The mark of a document and its reasons, as one string. */
async function markOf(
  fixture: MemoryFixture,
  person: Member,
  documentId: string,
): Promise<string> {
  const read = await books(fixture, person, "GET", `/documents/${documentId}`);
  const parsed = parseBooksDocumentView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return [parsed.value.mark, ...parsed.value.copyReasons].join(" ");
}

/** The office rule that the Books page shows. */
async function ruleOf(fixture: MemoryFixture, person: Member) {
  const books = await view(fixture, person);
  if (books.state !== "set_up") throw new Error("The books are not set up.");
  return books.officeRule;
}

/** The text of a version of the rule, as the page downloads it. */
async function ruleText(
  fixture: MemoryFixture,
  person: Member,
  documentId: string | undefined,
): Promise<string> {
  if (documentId === undefined) throw new Error("No office rule");
  const file = await documentFile(fixture, person, documentId);
  expect(file.status).toBe(200);
  expect(file.headers.get("content-type")).toMatch(
    /^text\/plain;\s?charset=utf-8$/u,
  );
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(
    await file.arrayBuffer(),
  );
}

it(
  "finishes a card from before the operations one time when the first answer of the books is lost",
  { timeout: 120_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    await setUpBooks({ ...fixture, owner });
    const today = booksDate();
    const posted = await books(fixture, owner, "POST", "/entries", {
      bookDate: today,
      memo: "Rent",
      counterparty: "Tsubame Estate",
      lines: [
        { accountCode: "rent", side: "debit", amount: 150_000 },
        { accountCode: "ordinary_deposits", side: "credit", amount: 150_000 },
      ],
    });
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    const entry = await postedEntry(fixture, owner, posted.body);

    const settled = {
      ok: true,
      value: { draft: { state: "settled", receiptCode: "accepted" } },
    };
    const entries = async () =>
      (await month(fixture, owner, today.slice(0, 7))).entries.length;
    const before = await entries();
    const reverseAgain = await confirmOlderCard(
      fixture,
      owner,
      {
        family: "ledger_entry_reverse",
        reversal: {
          entryId: entry.entryId,
          entryBookDate: today,
          entryMemo: "Rent",
          entryTotalText: "¥150,000",
          reason: "Paid twice by mistake",
        },
      },
      "/reverse",
    );
    expect(await entries()).toBe(before + 1);
    expect(await reverseAgain()).toMatchObject(settled);
    expect(await entries()).toBe(before + 1);

    const adoptAgain = await confirmOlderCard(
      fixture,
      owner,
      { family: "books_office_rule", change: { ...NAMES, revision: false } },
      "/documents",
    );
    const adopted = await ruleOf(fixture, owner);
    expect(adopted?.fromDate).toBe(today);
    expect(await adoptAgain()).toMatchObject(settled);
    expect(await ruleOf(fixture, owner)).toEqual(adopted);
  },
);
