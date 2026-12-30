import {
  billSuppliersRead,
  booksArchiveRead,
  booksDocumentRead,
} from "./records";
import {
  booksMonthChecksRead,
  booksYearFactsRead,
  booksYearFilesRead,
} from "./year";

export const BOOKS_READS = [
  booksMonthChecksRead,
  billSuppliersRead,
  booksDocumentRead,
  booksYearFilesRead,
  booksYearFactsRead,
  booksArchiveRead,
] as const;
