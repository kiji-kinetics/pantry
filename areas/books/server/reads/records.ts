import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_DAY,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { LEDGER_DOCUMENT_KINDS } from "@kiji-kinetics/ledger-contracts";
import { Type } from "typebox";

import { readBooksArchive } from "../archive";
import { readBillSupplierBalances } from "../bills";
import { readBooksDocument } from "../receipts";
import {
  BOOKS_CODE,
  BOOKS_MONTH,
  booksRefusal,
  booksScopeOf,
  YEN,
} from "./scope";

/** Ten years of months, as the law keeps books. */
const ARCHIVE_MONTHS = 120;
const ENTRIES = 20;
const SUPPLIERS = 60;
const LOTS = 8;

function isoOf(time: string): string {
  return isoTime(Date.parse(time));
}

/** The months of the archive of the books and the answer of the owner. */
export const booksArchiveRead = defineRead({
  id: "books_archive.read",
  title: { en: "Archive of the books", ja: "帳簿のアーカイブ" },
  description:
    "Read the archive of the books: each month that the books have, the newest first, with its state and the number of its entries, and what the owner answered about the records. release null means that the owner did not answer yet: only the owner of a closed shop answers, and until then Pantry keeps the books. It gives no file: the owner downloads the pack of each month on the archive page. Only an owner may read it.",
  words: {
    en: "archive of the books, download the books, keep the records, close the shop account, months in the archive, records for the tax office, legal records, released books, how many years of books are kept, who keeps the records",
    ja: "帳簿のアーカイブ、帳簿の保存、帳簿をダウンロードできますか、店を閉じた後の帳簿、保存されている月、記録の保管、法定保存、何年分の帳簿",
  },
  role: "owner",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "books_archive", id: null }),
  view: Type.Object({
    state: oneOf(["not_set_up", "set_up"]),
    ...boundedList(
      "months",
      Type.Object({
        month: BOOKS_MONTH,
        state: oneOf(["open", "closing", "closed"]),
        entries: Type.Integer(),
        closedAt: orNull(ISO_TIME),
      }),
      ARCHIVE_MONTHS,
    ),
    release: orNull(
      Type.Object({
        answer: oneOf(["downloaded", "kept_elsewhere"]),
        answeredAt: ISO_TIME,
      }),
    ),
  }),
  run: async (context: ReadContext<Env>) => {
    const archive = await readBooksArchive(booksScopeOf(context));
    if (!archive.ok) return booksRefusal(archive.error);
    const { value } = archive;
    const { periods, release } =
      value.state === "set_up" ? value : { periods: [], release: null };
    return {
      kind: "found",
      view: {
        state: value.state,
        months: periods
          .toSorted((a, b) => b.month.localeCompare(a.month))
          .map(({ month, state, entryCount, closedAt }) => ({
            month,
            state,
            entries: entryCount,
            closedAt: closedAt === null ? null : isoOf(closedAt),
          })),
        more: periods.length > ARCHIVE_MONTHS,
        release:
          release === null
            ? null
            : {
                answer: release.release,
                answeredAt: isoTime(release.releasedAt),
              },
      },
    };
  },
});

/** The facts of one document of the books, without its file. */
export const booksDocumentRead = defineRead({
  id: "books_document.read",
  title: { en: "One document of the books", ja: "帳簿の書類" },
  description:
    "Read the facts of one document of the books, such as a receipt, a bill or a bank file: its kind, its name, when it arrived, who added it, and the entries that it proves. mark copy means that the paper stays the original, and copyReasons says why: pixels is a photo with too few pixels, late is a photo that came after the time limit. It does not give the file or the picture: a person opens it on the Books page. Give the documentId of ledger_read view documents, which also has the date, the amount and the supplier.",
  words: {
    en: "one receipt, facts of the document, is the paper still needed, scanned bill, when did we add the receipt, which entry has this receipt, replaced document, photo quality of the receipt, throw away the paper, photo marked as a copy, who added the scan",
    ja: "領収書の情報、書類の詳細、紙の原本は必要ですか、スキャンした請求書、いつ追加しましたか、どの仕訳の領収書ですか、差し替えた書類、写真の画質、レシートの紙を捨てる、コピー扱いの写真",
  },
  role: "admin",
  readers: "page_roles",
  input: Type.Object(
    {
      documentId: Type.String({
        pattern: "^doc_[0-9a-f]{32}$",
        description: "The documentId of ledger_read view documents.",
      }),
    },
    { additionalProperties: false },
  ),
  subject: ({ documentId }) => ({ type: "books_document", id: documentId }),
  view: Type.Object({
    documentId: RECORD_ID,
    kind: oneOf(LEDGER_DOCUMENT_KINDS),
    fileName: writtenText("outside", 200),
    contentType: RECORD_ID,
    bytes: Type.Integer(),
    sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
    pixels: orNull(Type.Integer()),
    receivedAt: ISO_TIME,
    addedBy: oneOf(["person", "agent", "app"]),
    mark: oneOf(["original", "copy"]),
    copyReasons: Type.Array(oneOf(["pixels", "late"]), { maxItems: 2 }),
    ...boundedList("entryIds", RECORD_ID, ENTRIES),
    replacesDocumentId: orNull(RECORD_ID),
  }),
  run: async (context: ReadContext<Env>, { documentId }) => {
    const read = await readBooksDocument(booksScopeOf(context), documentId);
    if (!read.ok) return booksRefusal(read.error);
    const document = read.value;
    return {
      kind: "found",
      view: {
        documentId: document.documentId,
        kind: document.kind,
        fileName: document.fileName,
        contentType: document.contentType,
        bytes: document.byteSize,
        sha256: document.sha256,
        pixels: document.pixelCount,
        receivedAt: isoOf(document.receivedAt),
        addedBy: document.actor.kind,
        mark: document.mark,
        copyReasons: [...document.copyReasons],
        entryIds: [...document.entryIds],
        more: document.entryIds.length > ENTRIES,
        replacesDocumentId: document.replacesDocumentId,
      },
    };
  },
});

const OPEN_BILLS = Type.Object({
  amount: YEN,
  bills: Type.Integer(),
  oldestOn: orNull(ISO_DAY),
});

/** The suppliers of the bills, and what the shop owes to each one. */
export const billSuppliersRead = defineRead({
  id: "bill_suppliers.read",
  title: { en: "What we owe to suppliers", ja: "仕入先への未払い" },
  description:
    "Read the suppliers of the shop with what is open for each one, the largest amount first: the bills that nobody paid yet (amount in yen, their number and the date of the oldest), and the deliveries that have no bill yet (lots). others are open bills of no listed supplier. invoiceNumber null means that the supplier has no invoice number (T-number) in Pantry. For the single bills of a supplier, call ledger_read view open_items with its accountCode accounts_payable and subAccountCode.",
  words: {
    en: "what do we owe the suppliers, unpaid bills, who must we pay, accounts payable, oldest unpaid invoice, deliveries without a bill, invoice number of the supplier, T-number, supplier not paid for a long time, delivery that arrived with no bill, still owe",
    ja: "仕入先への未払い、まだ払っていない請求書、誰に支払いますか、買掛金の残高、いちばん古い未払い、請求書がまだ来ていない納品、インボイス番号、登録番号、仕入先への支払いの残り、製粉会社、支払いの遅れ",
  },
  role: "admin",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "bill_suppliers", id: null }),
  view: Type.Object({
    ...boundedList(
      "suppliers",
      Type.Object({
        supplierId: RECORD_ID,
        name: writtenText("member", 200),
        invoiceNumber: orNull(RECORD_ID),
        subAccountCode: BOOKS_CODE,
        open: OPEN_BILLS,
        ...boundedList(
          "lots",
          Type.Object({
            lotId: RECORD_ID,
            lotCode: writtenText("member", 120),
            item: writtenText("member", 200),
            quantity: Type.Number(),
            unit: CODE_WORD,
            receivedAt: ISO_TIME,
          }),
          LOTS,
        ),
      }),
      SUPPLIERS,
    ),
    others: OPEN_BILLS,
    total: OPEN_BILLS,
  }),
  run: async (context: ReadContext<Env>) => {
    const balances = await readBillSupplierBalances(booksScopeOf(context));
    if (!balances.ok) return booksRefusal(balances.error);
    const { suppliers, others, total } = balances.value;
    return {
      kind: "found",
      view: {
        suppliers: suppliers
          .toSorted((a, b) => b.open.amount - a.open.amount)
          .map((supplier) => ({
            supplierId: supplier.supplierId,
            name: supplier.displayName,
            invoiceNumber: supplier.invoiceRegistrationNumber,
            subAccountCode: supplier.subAccountCode,
            open: supplier.open,
            lots: supplier.lots.map((lot) => ({
              lotId: lot.lotId,
              lotCode: lot.lotCode,
              item: lot.itemName,
              quantity: lot.receivedQuantity,
              unit: lot.baseUnit,
              receivedAt: isoOf(lot.receivedAt),
            })),
            more: supplier.lots.length > LOTS,
          })),
        more: suppliers.length > SUPPLIERS,
        others,
        total,
      },
    };
  },
});
