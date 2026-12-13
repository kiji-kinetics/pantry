// The e-Tax files of a business year (Plan 113, design 5, route 2; phase 7):
// the financial statements and the account details of a company as the CSV
// files of the tax office, in Shift_JIS. The person loads them into
// e-Taxソフト and signs there. The files are built in the contract
// (`etax-csv.ts`); this module reads what they start from: the statements
// of the engine, and each entry from the first month of the books to the end
// of the year, whose sums are the balance of each sub-account. A read writes
// nothing and keeps no file.
import { ledgerLocalDateTime } from "@kiji-kinetics/ledger-contracts";
import { zipStream, type ZipFile } from "@kiji-kinetics/std/zip";
import {
  booksAccountDetailsCsv,
  booksEtaxShiftJis,
  booksStatementsCsv,
  booksTypedSheets,
  type BooksEtaxFile,
  type BooksEtaxFileKey,
  type BooksYearFilesView,
} from "@kiji-kinetics/area-books-contract/ui/etax-csv";

import { failure, type BooksResult, type BooksScope } from "./ledger-scope";
import { bindBooksYear, readYearEntries } from "./year-books";

type EncodedFile = BooksEtaxFile &
  Readonly<{ bytes: Uint8Array; replaced: string[] }>;

type YearFiles = Readonly<{
  view: BooksYearFilesView;
  files: readonly EncodedFile[];
  timeZone: string;
}>;

const FILE_NOT_FOUND = { code: "books_file_not_found", status: 404 } as const;

/** The files of a business year of the books, each in Shift_JIS. */
async function yearFiles(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<YearFiles>> {
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  const { ledger, booksId, state, year: read } = bound.value;
  const statements = await ledger.readStatements(booksId, year);
  if (!statements.ok) return { ok: false, error: failure(statements) };
  const { books, accounts, timeZone } = state;
  const head = { year: read.year, form: books.form, state: read.state };
  // A sole proprietor files the income tax return, which takes no file.
  if (books.form !== "company")
    return {
      ok: true,
      value: { view: { ...head, files: [], typed: [] }, files: [], timeZone },
    };
  const entries = await readYearEntries(
    ledger,
    booksId,
    { firstMonth: books.firstMonth, lastMonth: read.lastMonth },
    "posted",
  );
  if (!entries.ok) return entries;
  const facts = {
    accounts,
    entries: entries.value,
    firstYear: read.firstMonth === books.firstMonth,
  };
  const files = [
    booksStatementsCsv(statements.value, facts),
    ...booksAccountDetailsCsv(statements.value, facts),
  ].map((each) => ({ ...each, ...booksEtaxShiftJis(each.text) }));
  return {
    ok: true,
    value: {
      view: {
        ...head,
        files: files.map((each) => ({
          key: each.key,
          formId: each.formId,
          version: each.version,
          title: each.title,
          fileName: each.fileName,
          records: each.records,
          complete: [...each.complete],
          replaced: each.replaced,
        })),
        typed: booksTypedSheets(statements.value),
      },
      files,
      timeZone,
    },
  };
}

/** The list of the e-Tax files of a year and the sheets that the person types. */
export async function readBooksYearFiles(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksYearFilesView>> {
  const files = await yearFiles(scope, year);
  return files.ok ? { ok: true, value: files.value.view } : files;
}

/** One e-Tax file of a year: its name for e-Tax and its Shift_JIS bytes. */
export async function readBooksYearFile(
  scope: BooksScope,
  year: string,
  key: BooksEtaxFileKey,
): Promise<BooksResult<Readonly<{ fileName: string; bytes: Uint8Array }>>> {
  const files = await yearFiles(scope, year);
  if (!files.ok) return files;
  const found = files.value.files.find((each) => each.key === key);
  return found === undefined
    ? { ok: false, error: FILE_NOT_FOUND }
    : { ok: true, value: { fileName: found.fileName, bytes: found.bytes } };
}

async function* zipFiles(
  files: readonly EncodedFile[],
  modified: string,
): AsyncGenerator<ZipFile> {
  for (const each of files)
    yield { path: each.fileName, bytes: each.bytes, modified };
}

/** Each e-Tax file of a year in one ZIP file, with the time of the read. */
export async function readBooksYearFilesZip(
  scope: BooksScope,
  input: Readonly<{ year: string; now: number }>,
): Promise<
  BooksResult<Readonly<{ fileName: string; body: ReadableStream<Uint8Array> }>>
> {
  const files = await yearFiles(scope, input.year);
  if (!files.ok) return files;
  if (files.value.files.length === 0)
    return { ok: false, error: FILE_NOT_FOUND };
  const modified = ledgerLocalDateTime(
    new Date(input.now).toISOString(),
    files.value.timeZone,
  );
  return {
    ok: true,
    value: {
      fileName: `etax-${input.year}.zip`,
      body: zipStream(zipFiles(files.value.files, modified)),
    },
  };
}
