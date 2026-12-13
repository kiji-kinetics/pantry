// The facts of a business year that the books do not hold (Plan 113 phase
// 4): the interim tax that the shop declared, a bad debt, the business class
// of the simplified method. A person types them for the tax returns. Books
// owns `books_year_facts`; a year with no row has the defaults.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { canonicalJson } from "@kiji-kinetics/std";
import {
  BOOKS_YEAR_FACTS_DEFAULT,
  parseBooksYearFacts,
  type BooksYearFacts,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";

type StoredFacts = Readonly<{
  facts: BooksYearFacts;
  /** Null for a year with no stored facts. */
  updatedAt: number | null;
}>;

export async function readYearFacts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  year: string,
): Promise<StoredFacts> {
  const row = await db
    .prepare(
      "SELECT facts, updated_at AS updatedAt FROM books_year_facts WHERE organisation_id = ? AND year = ?",
    )
    .bind(organisationId, year)
    .first<{ facts: string; updatedAt: number }>();
  if (row === null) return { facts: BOOKS_YEAR_FACTS_DEFAULT, updatedAt: null };
  const parsed = parseBooksYearFacts(JSON.parse(row.facts) as unknown);
  // Facts of an older shape read as the defaults; the next save replaces them.
  return parsed.ok
    ? { facts: parsed.value, updatedAt: row.updatedAt }
    : { facts: BOOKS_YEAR_FACTS_DEFAULT, updatedAt: null };
}

/** Stores the facts of a year. The same facts again write nothing. */
export async function writeYearFacts(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    year: string;
    facts: BooksYearFacts;
    userId: string;
    now: number;
  }>,
): Promise<StoredFacts> {
  const before = await readYearFacts(db, input.organisationId, input.year);
  const same = canonicalJson(before.facts) === canonicalJson(input.facts);
  if (same && before.updatedAt !== null) return before;
  // The defaults of a year with no row need no row either.
  if (same) return before;
  await db
    .prepare(
      "INSERT INTO books_year_facts (organisation_id, year, facts, updated_at, updated_by_user_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT (organisation_id, year) DO UPDATE SET facts = excluded.facts, updated_at = excluded.updated_at, updated_by_user_id = excluded.updated_by_user_id",
    )
    .bind(
      input.organisationId,
      input.year,
      JSON.stringify(input.facts),
      input.now,
      input.userId,
    )
    .run();
  return { facts: input.facts, updatedAt: input.now };
}
