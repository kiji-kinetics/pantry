// The drafts of the books (Plan 110): entries that wait for a person. A draft
// can lack an account or an amount, and it changes no balance. This module is
// the only writer of `ledger_draft.state` (LEDGER_DRAFT_MACHINE); the store
// posts the entry of a confirm in the same transaction.
import type {
  CreateLedgerDraft,
  ReviseLedgerDraft,
  LedgerActor,
  LedgerDraft,
  LedgerDraftLine,
  LedgerDraftQuery,
  LedgerRefusal,
  LedgerTaxCategory,
  PostedLedgerDraft,
  WaitingLedgerDraft,
} from "@kiji-kinetics/ledger-contracts";
import { machineTransition } from "@kiji-kinetics/std/state-machine";

import { LEDGER_DRAFT_MACHINE } from "./draft.machine.ts";
import {
  type SqlRow,
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

/** The table of the drafts: migration step 2 (migrations.ts). */
export const LEDGER_DRAFT_TABLE = `
CREATE TABLE ledger_draft (
  draft_id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('waiting', 'posted', 'dismissed')),
  version INTEGER NOT NULL CHECK (version >= 1),
  book_date TEXT NOT NULL,
  period TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  memo TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  reason TEXT NOT NULL,
  lines TEXT NOT NULL,
  document_ids TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  entry_id TEXT,
  decided_kind TEXT,
  decided_id TEXT,
  decided_at TEXT,
  dismiss_reason TEXT
);
CREATE UNIQUE INDEX ledger_draft_source ON ledger_draft (source_kind, source_id);
CREATE INDEX ledger_draft_waiting ON ledger_draft (state, period, book_date);
`;

/** A waiting list has at most this many drafts. */
const DRAFT_LIST_LIMIT = 500;

export function readDraft(
  sql: SqlStorage,
  draftId: string,
): LedgerDraft | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_draft WHERE draft_id = ?",
    draftId,
  )[0];
  return row === undefined ? undefined : draftOf(row);
}

/** The draft of a source with the digest of the request that made it. */
export function draftOfSource(
  sql: SqlStorage,
  source: LedgerDraft["source"],
): Readonly<{ draft: LedgerDraft; digest: string }> | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_draft WHERE source_kind = ? AND source_id = ?",
    source.kind,
    source.id,
  )[0];
  return row === undefined
    ? undefined
    : { draft: draftOf(row), digest: sqlText(row, "request_digest") };
}

/** The waiting drafts in the order of their dates. */
export function listWaitingDrafts(
  sql: SqlStorage,
  query: LedgerDraftQuery,
): LedgerDraft[] {
  return (
    query.month === undefined
      ? sqlRows(
          sql,
          "SELECT * FROM ledger_draft WHERE state = 'waiting' ORDER BY book_date, created_at, draft_id LIMIT ?",
          DRAFT_LIST_LIMIT,
        )
      : sqlRows(
          sql,
          "SELECT * FROM ledger_draft WHERE state = 'waiting' AND period = ? ORDER BY book_date, created_at, draft_id LIMIT ?",
          query.month,
          DRAFT_LIST_LIMIT,
        )
  ).map(draftOf);
}

/**
 * The refusal of a draft line whose code the chart or the pack lacks. A
 * draft may leave out an account or an amount; it names no unknown code.
 */
export function draftLineRefusal(
  sql: SqlStorage,
  taxCategories: readonly LedgerTaxCategory[],
  lines: CreateLedgerDraft["lines"],
): LedgerRefusal | undefined {
  for (const [index, line] of lines.entries()) {
    const at = `Line ${index + 1}`;
    if (line.accountCode !== undefined) {
      const account = sqlRows(
        sql,
        "SELECT 1 AS present FROM ledger_account WHERE code = ?",
        line.accountCode,
      );
      if (account.length === 0)
        return {
          code: "account_unknown",
          message: `${at}: no account ${line.accountCode}`,
        };
    }
    if (line.subAccountCode !== undefined) {
      const sub = sqlRows(
        sql,
        "SELECT 1 AS present FROM ledger_sub_account WHERE account_code = ? AND code = ?",
        line.accountCode ?? "",
        line.subAccountCode,
      );
      if (sub.length === 0)
        return {
          code: "sub_account_unknown",
          message: `${at}: no sub-account ${line.subAccountCode} of ${line.accountCode ?? "no account"}`,
        };
    }
    if (
      line.taxCategory !== undefined &&
      !taxCategories.some((each) => each.code === line.taxCategory)
    )
      return {
        code: "tax_category_unknown",
        message: `${at}: no tax category ${line.taxCategory}`,
      };
    if (
      line.taxAmount !== undefined &&
      (line.amount === undefined ||
        line.taxCategory === undefined ||
        line.taxAmount > line.amount)
    )
      return {
        code: "entry_line_invalid",
        message: `${at}: a tax amount needs an amount and a tax category, and fits in the amount`,
      };
  }
  return undefined;
}

export function insertDraft(
  sql: SqlStorage,
  row: Readonly<{
    draftId: string;
    input: CreateLedgerDraft;
    digest: string;
    createdAt: string;
  }>,
): void {
  const { input } = row;
  sql.exec(
    "INSERT INTO ledger_draft (draft_id, state, version, book_date, period, source_kind, source_id, memo, counterparty, registration_number, reason, lines, document_ids, actor_kind, actor_id, request_digest, created_at) VALUES (?, 'waiting', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    row.draftId,
    input.bookDate,
    input.bookDate.slice(0, 7),
    input.source.kind,
    input.source.id,
    input.memo,
    input.counterparty ?? "",
    input.registrationNumber ?? null,
    input.reason ?? "",
    storedLines(input.lines),
    JSON.stringify([...new Set(input.documentIds ?? [])]),
    input.actor.kind,
    input.actor.id,
    row.digest,
    row.createdAt,
  );
}

/** The lines of a draft as the table keeps them: each field, null when absent. */
function storedLines(lines: CreateLedgerDraft["lines"]): string {
  return JSON.stringify(
    lines.map((line): LedgerDraftLine => ({
      accountCode: line.accountCode ?? null,
      subAccountCode: line.subAccountCode ?? null,
      side: line.side,
      amount: line.amount ?? null,
      taxCategory: line.taxCategory ?? null,
      taxAmount: line.taxAmount ?? null,
      memo: line.memo ?? "",
    })),
  );
}

/**
 * The move of a waiting draft by a decision or a revision, or the refusal:
 * a draft that is not waiting, or a version that the draft no longer has.
 */
export function draftMove(
  draft: LedgerDraft,
  event: "revise" | "confirm" | "dismiss",
  versionSeen: number,
):
  | Readonly<{ ok: true; draft: WaitingLedgerDraft }>
  | Readonly<{ ok: false; refusal: LedgerRefusal }> {
  const move = machineTransition(LEDGER_DRAFT_MACHINE, draft.state, event, {
    version_seen: () => versionSeen === draft.version,
  });
  if (move.allowed) {
    if (draft.state !== "waiting")
      throw new Error(`ledger_draft allows ${event} from ${draft.state}`);
    return { ok: true, draft };
  }
  return move.refusal.code === "invalid_transition"
    ? {
        ok: false,
        refusal: {
          code: "draft_not_waiting",
          message: `The draft ${draft.draftId} is ${draft.state}`,
        },
      }
    : {
        ok: false,
        refusal: {
          code: "decision_stale",
          message: `The draft ${draft.draftId} has version ${draft.version}, not ${versionSeen}`,
        },
      };
}

/** Writes the new values of a waiting draft with the next version. */
export function writeDraftRevision(
  sql: SqlStorage,
  draft: WaitingLedgerDraft,
  input: ReviseLedgerDraft,
): LedgerDraft {
  sql.exec(
    "UPDATE ledger_draft SET version = version + 1, book_date = ?, period = ?, memo = ?, counterparty = ?, registration_number = ?, reason = ?, lines = ?, document_ids = ? WHERE draft_id = ? AND state = 'waiting' AND version = ?",
    input.bookDate,
    input.bookDate.slice(0, 7),
    input.memo,
    input.counterparty,
    input.registrationNumber ?? null,
    input.reason,
    storedLines(input.lines),
    JSON.stringify([
      ...new Set([...draft.documentIds, ...(input.documentIds ?? [])]),
    ]),
    draft.draftId,
    draft.version,
  );
  return readDraft(sql, draft.draftId)!;
}

/** Writes the decision of a person on a waiting draft. */
export function writeDraftPosted(
  sql: SqlStorage,
  draft: WaitingLedgerDraft,
  decision: Readonly<{ entryId: string; actor: LedgerActor; at: string }>,
): PostedLedgerDraft {
  const { entryId, actor: decidedBy, at: decidedAt } = decision;
  writeDecision(sql, {
    ...draft,
    state: "posted",
    entryId,
    decidedBy,
    decidedAt,
  });
  const posted = readDraft(sql, draft.draftId);
  if (posted?.state !== "posted")
    throw new Error(`The draft ${draft.draftId} did not post`);
  return posted;
}

export function writeDraftDismissed(
  sql: SqlStorage,
  draft: WaitingLedgerDraft,
  decision: Readonly<{ reason: string; actor: LedgerActor; at: string }>,
): LedgerDraft {
  writeDecision(sql, {
    ...draft,
    state: "dismissed",
    dismissReason: decision.reason,
    decidedBy: decision.actor,
    decidedAt: decision.at,
  });
  return readDraft(sql, draft.draftId)!;
}

function writeDecision(
  sql: SqlStorage,
  draft: Exclude<LedgerDraft, WaitingLedgerDraft>,
): void {
  sql.exec(
    "UPDATE ledger_draft SET state = ?, entry_id = ?, decided_kind = ?, decided_id = ?, decided_at = ?, dismiss_reason = ? WHERE draft_id = ? AND state = 'waiting'",
    draft.state,
    draft.entryId,
    draft.decidedBy.kind,
    draft.decidedBy.id,
    draft.decidedAt,
    draft.dismissReason,
    draft.draftId,
  );
}

function draftOf(row: SqlRow): LedgerDraft {
  const facts = {
    draftId: sqlText(row, "draft_id"),
    version: sqlNumber(row, "version"),
    bookDate: sqlText(row, "book_date"),
    source: {
      kind: sqlText(row, "source_kind"),
      id: sqlText(row, "source_id"),
    },
    memo: sqlText(row, "memo"),
    counterparty: sqlText(row, "counterparty"),
    registrationNumber: sqlOptionalText(row, "registration_number"),
    reason: sqlText(row, "reason"),
    // A line that was stored before the tax amount has none.
    lines: (
      JSON.parse(sqlText(row, "lines")) as (Omit<LedgerDraftLine, "taxAmount"> &
        Partial<Pick<LedgerDraftLine, "taxAmount">>)[]
    ).map((line) => ({ ...line, taxAmount: line.taxAmount ?? null })),
    documentIds: JSON.parse(sqlText(row, "document_ids")) as string[],
    actor: sqlActor(row, "actor")!,
    createdAt: sqlText(row, "created_at"),
  };
  const state = sqlText(row, "state");
  if (state === "waiting")
    return {
      ...facts,
      state,
      entryId: null,
      decidedBy: null,
      decidedAt: null,
      dismissReason: null,
    };
  const decidedBy = sqlActor(row, "decided");
  if (decidedBy === null)
    throw new Error(`The draft ${facts.draftId} is ${state} by nobody`);
  const decidedAt = sqlText(row, "decided_at");
  switch (state) {
    case "posted":
      return {
        ...facts,
        state,
        entryId: sqlText(row, "entry_id"),
        decidedBy,
        decidedAt,
        dismissReason: null,
      };
    case "dismissed":
      return {
        ...facts,
        state,
        entryId: null,
        decidedBy,
        decidedAt,
        dismissReason: sqlText(row, "dismiss_reason"),
      };
    default:
      throw new Error(`The draft ${facts.draftId} has the state ${state}`);
  }
}
