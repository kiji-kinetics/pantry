// The binding of an Organisation to its books in the ledger engine (Plan 110).
// Books owns `books_binding`; the books themselves live in the engine.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

export type BooksBinding = Readonly<{ booksId: string }>;

export async function readBooksBinding(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<BooksBinding | null> {
  return db
    .prepare(
      "SELECT books_id AS booksId FROM books_binding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<BooksBinding>();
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
