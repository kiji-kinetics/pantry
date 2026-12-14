// The paper route of a return in the browser (Plan 113, design 5, route 1):
// the blank form of the tax office with the marks of `booksPaperMarks` drawn
// on it, in Helvetica. pdf-lib loads only when a person asks for a form, so
// it is not in the first bundle of the Portal. `paper-download.ts` saves the
// filled form; this file has no part of the browser page, so a journey runs
// it in the Worker runtime.
import {
  booksPaperMarks,
  type BooksPaperLayout,
  type BooksPaperMark,
} from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import type {
  BooksReturnBox,
  BooksReturnForm,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { PDFPage, RGB } from "pdf-lib";

import { openBlank } from "./paper-pdf-crypt";

/** A filled form, and the boxes that the person writes by hand. */
export type BooksPaperFill = Readonly<{
  bytes: Uint8Array<ArrayBuffer>;
  hand: readonly BooksReturnBox[];
  /** Boxes of the return with no place on the form: none, once the layout is whole. */
  missing: readonly string[];
}>;

/** The blank PDF of a layout with the values of a form of the return. */
export async function fillBooksPaper(
  blank: ArrayBuffer | Uint8Array,
  layout: BooksPaperLayout,
  form: BooksReturnForm,
): Promise<BooksPaperFill> {
  const lib = await import("pdf-lib");
  const { StandardFonts, rgb } = lib;
  // The forms of the tax office open with no password but are encrypted:
  // each object of the blank stays as it is, and the seal encrypts what the
  // fill adds with the key of the file (paper-pdf-crypt.ts).
  const { pdf, seal } = await openBlank(new Uint8Array(blank), lib);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const black = rgb(0, 0, 0);
  const { marks, hand, missing } = booksPaperMarks(layout, form);
  const pages = pdf.getPages();
  for (const mark of marks) {
    const page = pages[mark.page];
    // A mark off its page is a fault of the layout, not of the return.
    if (page === undefined || !onPage(page, mark))
      throw new Error(
        `The layout ${layout.code} puts a mark off page ${mark.page}`,
      );
    if (mark.kind === "triangle") {
      triangle(page, mark, black);
      continue;
    }
    const width = mark.centred
      ? font.widthOfTextAtSize(mark.text, mark.size)
      : 0;
    page.drawText(mark.text, {
      x: mark.x - width / 2,
      y: mark.y,
      size: mark.size,
      font,
      color: black,
    });
  }
  await seal();
  // An object stream would hold the fill's objects with no encryption.
  const bytes = new Uint8Array(await pdf.save({ useObjectStreams: false }));
  // The person gets no form that a reader cannot open.
  const again = await reopenBooksPaper(bytes);
  if (again.pages !== pages.length)
    throw new Error(`The filled ${layout.code} lost a page`);
  return { bytes, hand, missing };
}

/**
 * Reads a filled form again as a reader opens it: each object parses, and
 * the key of an encrypted form still opens a stream that the handler
 * encrypted. It throws for a file that does not open.
 */
export async function reopenBooksPaper(
  bytes: Uint8Array,
): Promise<Readonly<{ pages: number; encrypted: boolean }>> {
  const lib = await import("pdf-lib");
  const read = await lib.PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  if (read.isEncrypted) await openBlank(bytes, lib);
  return { pages: read.getPageCount(), encrypted: read.isEncrypted };
}

function onPage(page: PDFPage, mark: BooksPaperMark): boolean {
  const { width, height } = page.getSize();
  return mark.x > 0 && mark.x < width && mark.y > 0 && mark.y < height;
}

/**
 * The triangle (△) of a negative amount: three lines, as tall as a digit,
 * with the width of one, centred on the mark.
 */
function triangle(
  page: PDFPage,
  mark: Variant<BooksPaperMark, "triangle">,
  color: RGB,
): void {
  const half = mark.size * 0.28;
  const top = mark.y + mark.size * 0.7;
  const thickness = mark.size * 0.07;
  const left = { x: mark.x - half, y: mark.y };
  const right = { x: mark.x + half, y: mark.y };
  const apex = { x: mark.x, y: top };
  for (const [start, end] of [
    [left, right],
    [right, apex],
    [apex, left],
  ] as const)
    page.drawLine({ start, end, thickness, color });
}
