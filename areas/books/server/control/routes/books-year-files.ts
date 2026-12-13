import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { BOOKS_ETAX_FILE_KEYS } from "@kiji-kinetics/area-books-contract/ui/etax-csv";
import type { Result } from "@kiji-kinetics/kernel/result";

import type { BooksFailure, BooksScope } from "../../ledger-scope";
import {
  readBooksYearFile,
  readBooksYearFiles,
  readBooksYearFilesZip,
} from "../../year-files";

const YEAR = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const FILE = /^([a-z]+)\.csv$/u;

/**
 * The e-Tax files of a business year (Plan 113 phase 7), a part of the Books
 * routes; only an admin and the owner reach it:
 *
 *   GET …/books/years/<year>/files             the files of the year and the sheets that the person types
 *   GET …/books/years/<year>/files/<key>.csv   one file in Shift_JIS, named as e-Tax needs it
 *                                              (statements, deposits, receivables, payables, rent, personnel)
 *   GET …/books/years/<year>/files/etax.zip    each file of the year in one ZIP file
 *
 * Null means that the path is not of the e-Tax files.
 */
export async function readBooksYearFilesRoute(
  scope: BooksScope,
  rest: readonly string[],
): Promise<Response | null> {
  const [first, year, third, name] = rest;
  if (first !== "years" || !YEAR.test(year ?? "") || third !== "files")
    return null;
  if (rest.length === 3) {
    const view = await readBooksYearFiles(scope, year!);
    return view.ok
      ? controlJson(view.value)
      : controlError(view.error.code, view.error.status);
  }
  if (rest.length !== 4) return null;
  if (name === "etax.zip")
    return download(
      await readBooksYearFilesZip(scope, { year: year!, now: Date.now() }),
      "application/zip",
    );
  const key = BOOKS_ETAX_FILE_KEYS.find(
    (each) => each === FILE.exec(name ?? "")?.[1],
  );
  if (key === undefined) return controlError("not_found", 404);
  const file = await readBooksYearFile(scope, year!, key);
  return download(
    file.ok
      ? {
          ok: true,
          value: { fileName: file.value.fileName, body: file.value.bytes },
        }
      : file,
    "text/csv; charset=Shift_JIS",
  );
}

/** A file as a download that the browser saves and never renders. */
function download(
  result: Result<Readonly<{ fileName: string; body: BodyInit }>, BooksFailure>,
  contentType: string,
): Response {
  if (!result.ok) return controlError(result.error.code, result.error.status);
  return new Response(result.value.body, {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${result.value.fileName}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
