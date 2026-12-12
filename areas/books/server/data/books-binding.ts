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

/**
 * The owner's answer after the archive (Plan 110 phase 4), when it counts:
 * the Organisation is archived and the answer came in this archive. An
 * answer of an earlier archive, before a restore, does not count.
 */
export type BooksArchiveAnswer = Readonly<{
  archived: boolean;
  release: Readonly<{
    release: "downloaded" | "kept_elsewhere";
    releasedAt: number;
  }> | null;
}>;

const ARCHIVE_ANSWER_SELECT = `SELECT o.lifecycle AS lifecycle,
     CASE WHEN b.archive_released_at >= o.archived_at THEN b.archive_release END AS release,
     CASE WHEN b.archive_released_at >= o.archived_at THEN b.archive_released_at END AS releasedAt
   FROM books_binding b
   LEFT JOIN organisation_onboarding o ON o.organisation_id = b.organisation_id
   WHERE b.organisation_id = ?`;

export async function readArchiveAnswer(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<BooksArchiveAnswer | null> {
  const row = await db
    .prepare(ARCHIVE_ANSWER_SELECT)
    .bind(organisationId)
    .first<{
      lifecycle: string | null;
      release: "downloaded" | "kept_elsewhere" | null;
      releasedAt: number | null;
    }>();
  if (row === null) return null;
  return {
    archived: row.lifecycle === "archived",
    release:
      row.release === null || row.releasedAt === null
        ? null
        : { release: row.release, releasedAt: row.releasedAt },
  };
}

/**
 * Stores the owner's answer in an archived Organisation. An answer that
 * already counts in this archive stays, so a repeat writes nothing.
 */
export async function writeArchiveAnswer(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    release: "downloaded" | "kept_elsewhere";
    userId: string;
    now: number;
  }>,
): Promise<BooksArchiveAnswer | null> {
  await db
    .prepare(
      `UPDATE books_binding
       SET archive_release = ?, archive_released_at = ?, archive_released_by_user_id = ?
       WHERE organisation_id = ? AND EXISTS (
         SELECT 1 FROM organisation_onboarding o
         WHERE o.organisation_id = books_binding.organisation_id
           AND o.lifecycle = 'archived'
           AND (books_binding.archive_released_at IS NULL
             OR books_binding.archive_released_at < o.archived_at))`,
    )
    .bind(input.release, input.now, input.userId, input.organisationId)
    .run();
  return readArchiveAnswer(db, input.organisationId);
}
