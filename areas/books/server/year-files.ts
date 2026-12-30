import {
  ledgerLocalDateTime,
  ledgerPreviousMonth,
} from "@kiji-kinetics/ledger-contracts";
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

async function yearFiles(
  scope: BooksScope,
  year: string,
  limit?: number,
): Promise<BooksResult<YearFiles>> {
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  const { ledger, booksId, state, year: read } = bound.value;
  const statements = await ledger.readStatements(booksId, year);
  if (!statements.ok) return { ok: false, error: failure(statements) };
  const { books, accounts, timeZone } = state;
  const head = { year: read.year, form: books.form, state: read.state };
  if (books.form !== "company")
    return {
      ok: true,
      value: { view: { ...head, files: [], typed: [] }, files: [], timeZone },
    };
  const [before, during] = await Promise.all([
    readYearEntries(
      ledger,
      booksId,
      {
        firstMonth: books.firstMonth,
        lastMonth: ledgerPreviousMonth(read.firstMonth),
      },
      "posted",
      limit,
    ),
    readYearEntries(
      ledger,
      booksId,
      { firstMonth: read.firstMonth, lastMonth: read.lastMonth },
      "posted",
      limit,
    ),
  ]);
  if (!before.ok) return before;
  if (!during.ok) return during;
  const facts = {
    accounts,
    entries: [...before.value, ...during.value],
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
        typed: booksTypedSheets(statements.value, facts),
      },
      files,
      timeZone,
    },
  };
}

export async function readBooksYearFiles(
  scope: BooksScope,
  year: string,
  limit?: number,
): Promise<BooksResult<BooksYearFilesView>> {
  const files = await yearFiles(scope, year, limit);
  return files.ok ? { ok: true, value: files.value.view } : files;
}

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
