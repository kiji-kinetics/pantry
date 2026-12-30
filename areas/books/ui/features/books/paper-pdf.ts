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

export type BooksPaperFill = Readonly<{
  bytes: Uint8Array<ArrayBuffer>;
  hand: readonly BooksReturnBox[];
  missing: readonly string[];
}>;

export async function fillBooksPaper(
  blank: ArrayBuffer | Uint8Array,
  layout: BooksPaperLayout,
  form: BooksReturnForm,
): Promise<BooksPaperFill> {
  const lib = await import("pdf-lib");
  const { StandardFonts, rgb } = lib;
  const { pdf, seal } = await openBlank(new Uint8Array(blank), lib);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const black = rgb(0, 0, 0);
  const { marks, hand, missing } = booksPaperMarks(layout, form);
  const pages = pdf.getPages();
  for (const mark of marks) {
    const page = pages[mark.page];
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
  const bytes = new Uint8Array(await pdf.save({ useObjectStreams: false }));
  const again = await reopenBooksPaper(bytes);
  if (again.pages !== pages.length)
    throw new Error(`The filled ${layout.code} lost a page`);
  return { bytes, hand, missing };
}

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
