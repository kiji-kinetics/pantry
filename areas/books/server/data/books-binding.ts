// The binding of an Organisation to its books in the ledger engine (Plan 110).
// Books owns `books_binding`; the books themselves live in the engine.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

export type BooksBinding = Readonly<{
  booksId: string;
  /** D4: a receipt that a member adds posts by itself under this total. */
  receiptPostLimit: number;
}>;

export async function readBooksBinding(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<BooksBinding | null> {
  return db
    .prepare(
      "SELECT books_id AS booksId, receipt_post_limit AS receiptPostLimit FROM books_binding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<BooksBinding>();
}

/**
 * Sets the limit of D4. The same limit again writes nothing. Null when the
 * Organisation has no books; `changed` is false for the same limit.
 */
export async function writeReceiptPostLimit(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  limit: number,
): Promise<Readonly<{ binding: BooksBinding; changed: boolean }> | null> {
  const written = await db
    .prepare(
      "UPDATE books_binding SET receipt_post_limit = ? WHERE organisation_id = ? AND receipt_post_limit != ?",
    )
    .bind(limit, organisationId, limit)
    .run();
  const binding = await readBooksBinding(db, organisationId);
  return binding === null
    ? null
    : { binding, changed: (written.meta.changes ?? 0) > 0 };
}

/**
 * Names the books of an Organisation, one time. A second call keeps the
 * first books id and answers it, so two setups at once share one set of books.
 */
export async function bindBooks(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    booksId: string;
    userId: string;
    now: number;
  }>,
): Promise<BooksBinding> {
  await db
    .prepare(
      "INSERT INTO books_binding (organisation_id, books_id, created_at, created_by_user_id) VALUES (?, ?, ?, ?) ON CONFLICT (organisation_id) DO NOTHING",
    )
    .bind(input.organisationId, input.booksId, input.now, input.userId)
    .run();
  const binding = await readBooksBinding(db, input.organisationId);
  if (binding === null) throw new Error("books_binding_missing_after_insert");
  return binding;
}
