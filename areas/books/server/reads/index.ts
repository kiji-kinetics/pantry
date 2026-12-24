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

/** The reads of the Books (FND-12), in the order of the tool list. */
export const BOOKS_READS = [
  booksMonthChecksRead,
  billSuppliersRead,
  booksDocumentRead,
  booksYearFilesRead,
  booksYearFactsRead,
  booksArchiveRead,
] as const;
