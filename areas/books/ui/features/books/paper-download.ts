import type { BooksPaperLayout } from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import type { BooksReturnForm } from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { downloadFile } from "@kiji-kinetics/ui/file-download";

import { fillBooksPaper, type BooksPaperFill } from "./paper-pdf";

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
