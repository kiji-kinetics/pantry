// The reversal or the correction of a ledger entry that the chat agent
// proposed (Plan 110). The draft carries what the card shows; the Worker
// wires the port to Books, and the confirmation of the draft calls it.
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationPlacementBindings } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { Type, type Static } from "typebox";
import {
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  ledgerDateSchema,
  ledgerLineInputSchema,
} from "@kiji-kinetics/ledger-contracts";

import type { LedgerEnv } from "./ledger-access";

/**
 * The corrected entry of a correction: after the reversal of the entry, it
 * replaces the entry, as "Save changes" on the Books page does.
 */
const ledgerEntryCorrectionSchema = StrictObject({
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  lines: Type.Array(ledgerLineInputSchema, { minItems: 2, maxItems: 40 }),
  /** The lines in words, for the card. */
  linesText: textLimit(Type.String({ minLength: 1, maxLength: 2000 })),
});
type LedgerEntryCorrection = Static<typeof ledgerEntryCorrectionSchema>;
const parseLedgerEntryCorrection = recordParser(
  ledgerEntryCorrectionSchema,
  "books.entry_correction",
);

/**
 * A reversal that the agent staged for an admin or the owner to confirm. With
 * a correction, the confirmation also posts the corrected entry.
 */
export type LedgerEntryReverseDraft = Readonly<{
  entryId: string;
  /** The book date, the memo and the total of the entry, for the card. */
  entryBookDate: string;
  entryMemo: string;
  entryTotalText: string;
  /** Why the entry is reversed, from the person's message. */
  reason: string;
  correction?: LedgerEntryCorrection;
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
  const correction =
    record.correction === undefined
      ? undefined
      : parseLedgerEntryCorrection(record.correction);
  if (correction !== undefined && !correction.ok) return null;
  if (
    entryId === null ||
    !ENTRY_ID.test(entryId) ||
    entryBookDate === null ||
    !DATE.test(entryBookDate) ||
    entryMemo === null ||
    entryTotalText === null ||
    reason === null ||
    Object.keys(record).length !== (correction === undefined ? 5 : 6)
  )
    return null;
  return {
    entryId,
    entryBookDate,
    entryMemo,
    entryTotalText,
    reason,
    ...(correction === undefined ? {} : { correction: correction.value }),
  };
}

/**
 * The bindings that tell the open Books pages of a change (Plan 111): the
 * placement of the Organisation and its actor.
 */
export type BooksRoomEnv = OrganisationPlacementBindings &
  Pick<Env, "ORGANISATION">;

export type BooksEntriesPort = Readonly<{
  /**
   * Reverses one entry for a person and, with a correction, posts the
   * corrected entry that replaces it. The key is the card: a repeat of the
   * confirmation answers the same entries, and a reversal under another key
   * in the meantime gives `entry_already_reversed`. The error is the code of
   * the refusal.
   */
  reverseEntry: (
    input: Readonly<{
      env: LedgerEnv & BooksRoomEnv;
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      userId: string;
      entryId: string;
      memo: string;
      requestKey: string;
      correction?: LedgerEntryCorrection;
    }>,
  ) => Promise<Result<true, string>>;
}>;

export const booksEntries = definePort<BooksEntriesPort>("books_entries");
