// The reversal of a ledger entry that the chat agent proposed (Plan 110). The
// draft carries what the card shows; the Worker wires the port to Books, and
// the confirmation of the draft calls it.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";

import type { LedgerEnv } from "./ledger-access";

/** A reversal that the agent staged for an admin or the owner to confirm. */
export type LedgerEntryReverseDraft = Readonly<{
  entryId: string;
  /** The book date, the memo and the total of the entry, for the card. */
  entryBookDate: string;
  entryMemo: string;
  entryTotalText: string;
  /** Why the entry is reversed, from the person's message. */
  reason: string;
}>;

const ENTRY_ID = /^ent_[0-9a-f]{32}$/u;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u;

/** The draft of a stored or a sent body, or null. */
export function parseLedgerEntryReverseDraft(
  value: unknown,
): LedgerEntryReverseDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const text = (name: string, limit: number) => {
    const field = record[name];
    return typeof field === "string" && field.length <= limit ? field : null;
  };
  const entryId = text("entryId", 64);
  const entryBookDate = text("entryBookDate", 10);
  const entryMemo = text("entryMemo", 200);
  const entryTotalText = text("entryTotalText", 40);
  const reason = text("reason", 200);
  if (
    entryId === null ||
    !ENTRY_ID.test(entryId) ||
    entryBookDate === null ||
    !DATE.test(entryBookDate) ||
    entryMemo === null ||
    entryTotalText === null ||
    reason === null ||
    Object.keys(record).length !== 5
  )
    return null;
  return { entryId, entryBookDate, entryMemo, entryTotalText, reason };
}

export type BooksEntriesPort = Readonly<{
  /**
   * Reverses one entry for a person. The key is the card: a repeat of the
   * confirmation answers the same reversal, and a reversal under another
   * key in the meantime gives `entry_already_reversed`. The error is the
   * code of the refusal.
   */
  reverseEntry: (
    input: Readonly<{
      env: LedgerEnv;
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      userId: string;
      entryId: string;
      memo: string;
      requestKey: string;
    }>,
  ) => Promise<Result<true, string>>;
}>;

export const booksEntries = definePort<BooksEntriesPort>("books_entries");
