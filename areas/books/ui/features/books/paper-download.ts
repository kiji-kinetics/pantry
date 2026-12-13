// The download of a filled form of the paper route (Plan 113, design 5,
// route 1): `<numberJa>-<year>.pdf`, such as `第一表-2026-04.pdf`.
import type { BooksPaperLayout } from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import type { BooksReturnForm } from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { downloadFile } from "@kiji-kinetics/ui/file-download";

import { fillBooksPaper, type BooksPaperFill } from "./paper-pdf";

/**
 * Fills a form on its blank and starts the download. The answer lists the
 * boxes that the person writes by hand.
 */
export async function downloadBooksPaper(
  blank: ArrayBuffer | Uint8Array,
  layout: BooksPaperLayout,
  form: BooksReturnForm,
  year: string,
): Promise<BooksPaperFill> {
  const fill = await fillBooksPaper(blank, layout, form);
  downloadFile(
    `${form.numberJa}-${year}.pdf`,
    new Blob([fill.bytes], { type: "application/pdf" }),
    "application/pdf",
  );
  return fill;
}
