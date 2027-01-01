import type { DatabaseSync, StatementSync } from "node:sqlite";

import {
  invariantsOf,
  type HoldInvariant,
  type Simulation,
} from "@kiji-kinetics/std/simulation";

import type { Row } from "../support";

const INVARIANTS = {
  true_refusal: "a ledger refuses a request only for a reason that holds",
  true_acceptance: "a ledger accepts a request only if no reason refuses it",
  true_answer: "an answer says what the ledger holds",
  exact_effect: "a request changes its own entries as it says, and no others",
  honest_expiry: "time ends a reservation only after its lease",
  due_expiry: "an alarm ends each reservation whose lease is over",
  armed_alarm:
    "an alarm waits for the end of an open lease, and for nothing else",
  same_receipt: "the Platform settles only what the Organisation settled",
  platform_first:
    "the Organisation holds no execution that the Platform did not admit",
  nothing_held: "when the faults stop, no reservation stays open",
  released: "a released execution is open at neither ledger",
  no_surprise: "a ledger answers each request and throws no error",
} as const;

export const hold: HoldInvariant<keyof typeof INVARIANTS> =
  invariantsOf(INVARIANTS);

export type Entries = ReadonlyMap<string, Row>;
export type Changes = ReadonlyMap<string, Row | null>;
export type Ruling = Readonly<{
  refusals: Readonly<Record<string, boolean | Changes>>;
  changes?: Changes;
  always?: Changes;
  subject?: string;
  field?: string;
  isAnswer?: (value: unknown, after: Entries) => boolean;
}>;

export type Outcome = Readonly<
  | { ok: true; value?: unknown }
  | { ok: false; error: string | Readonly<{ code: string }> }
>;

const ALIASES: Readonly<Record<string, string>> = {
  kind: "state",
  reason: "terminal_reason",
  settledAt: "terminal_at",
  cancelledAt: "terminal_at",
  expiredAt: "terminal_at",
};

export const malformed = (code: string, field: string): Ruling => ({
  refusals: { [code]: true },
  field,
});

export const change = (...changes: (readonly [string, Row | null])[]) =>
  new Map<string, Row | null>(changes);

export function columnOf(field: string): string {
  return field.replace(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`);
}

export function describes(
  answer: unknown,
  row: Row | undefined,
  aliases: Readonly<Record<string, string>> = ALIASES,
): boolean {
  return (
    row !== undefined &&
    Object.entries(answer as Record<string, unknown>).every(
      ([field, value]) => {
        const column = aliases[field] ?? columnOf(field);
        return value !== null && typeof value === "object"
          ? row[`${column}_json`] === canonical(value)
          : row[column] === value;
      },
    )
  );
}

export function applied(entries: Entries, changes: Changes): Entries {
  const next = new Map(entries);
  for (const [key, row] of changes)
    if (row === null) next.delete(key);
    else next.set(key, { ...next.get(key), ...row });
  return next;
}

export type LedgerTables = Readonly<Record<string, readonly string[]>>;

const JSON_TEXT = /^[{[]/u;

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, part: unknown) =>
    part !== null && typeof part === "object" && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([left], [right]) =>
            left < right ? -1 : 1,
          ),
        )
      : part,
  );
}

type StoredRow = Readonly<{ stored: Row; canonical: Row }>;

const canonicalRow = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      typeof value === "string" && JSON_TEXT.test(value)
        ? canonical(JSON.parse(value))
        : value,
    ]),
  );

const rowsByTable = new WeakMap<Entries, Map<string, readonly Row[]>>();

export function rowsIn(entries: Entries, table: string): readonly Row[] {
  const tables = rowsByTable.get(entries) ?? new Map<string, readonly Row[]>();
  rowsByTable.set(entries, tables);
  const known = tables.get(table);
  if (known !== undefined) return known;
  const rows = [...entries]
    .filter(([key]) => key.startsWith(`${table}/`))
    .map(([, row]) => row);
  tables.set(table, rows);
  return rows;
}

export const entryKey = (table: string, ...ids: (string | number)[]) =>
  [table, ...ids].join("/");

export class LedgerJudge {
  readonly name: string;
  readonly refused = new Map<string, number>();
  readonly #simulation: Simulation;
  readonly #writes: StatementSync;
  readonly #tables: LedgerTables;
  readonly #readers = new Map<string, StatementSync>();
  readonly #database: DatabaseSync;
  readonly #crashes: () => number;
  readonly #rows = new Map<string, StoredRow>();
  #version = "";
  #entries: Entries = new Map();
  #settled: Entries = new Map();
  #wasJudged = false;

  constructor(
    options: Readonly<{
      simulation: Simulation;
      name: string;
      database: DatabaseSync;
      tables: LedgerTables;
      crashes: () => number;
    }>,
  ) {
    this.name = options.name;
    this.#simulation = options.simulation;
    this.#writes = options.database.prepare("SELECT total_changes() AS writes");
    this.#database = options.database;
    this.#tables = options.tables;
    this.#crashes = options.crashes;
  }

  get entries(): Entries {
    const version = `${this.#writes.get()?.writes}/${this.#crashes()}`;
    if (version === this.#version) return this.#entries;
    this.#version = version;
    this.#entries = new Map(
      Object.entries(this.#tables).flatMap(([table, ids]) =>
        this.#rowsOf(table).map((stored): [string, Row] => {
          const key = entryKey(table, ...ids.map((id) => String(stored[id])));
          return [key, this.#canonical(key, stored)];
        }),
      ),
    );
    return this.#entries;
  }

  async judge<Answer extends Outcome>(
    what: string,
    rule: (before: Entries) => Ruling,
    act: () => Promise<Answer>,
  ): Promise<Answer> {
    try {
      const before = this.entries;
      const ruling = rule(before);
      const answer = await act().catch((error: unknown) =>
        hold(false, "no_surprise", () => `${what} threw ${String(error)}`),
      );
      this.#wasJudged = true;
      this.#check(what, before, ruling, answer as Answer);
      return answer as Answer;
    } catch (error) {
      this.#simulation.fail(error);
      throw error;
    }
  }

  afterStep(mayExpire: (row: Row, now: Row | undefined) => boolean): void {
    const now = this.entries;
    if (now === this.#settled) return;
    if (!this.#wasJudged)
      for (const [key, row] of this.#settled)
        hold(
          sameRow(row, now.get(key)) || mayExpire(row, now.get(key)),
          "honest_expiry",
          () => ({ ledger: this.name, key, row, now: now.get(key) }),
        );
    this.#settled = now;
    this.#wasJudged = false;
  }

  #check(
    what: string,
    before: Entries,
    { refusals, changes, always, subject, field, isAnswer }: Ruling,
    answer: Outcome,
  ): void {
    const after = this.entries;
    const where = `${this.name}: ${what}`;
    const first = applied(before, always ?? new Map());
    if (answer.ok) {
      this.#simulation.record(`${where} done`);
      const reasons = Object.keys(refusals).filter(
        (code) => refusals[code] !== false,
      );
      hold(
        reasons.length === 0,
        "true_acceptance",
        () => `${where} was accepted in spite of ${reasons.join(", ")}`,
      );
      this.#sameEntries(where, applied(first, changes ?? new Map()), after);
      hold(
        isAnswer?.(answer.value, after) ?? true,
        "true_answer",
        () => `${where} was answered with ${JSON.stringify(answer.value)}`,
      );
      return;
    }
    const error =
      typeof answer.error === "string" ? { code: answer.error } : answer.error;
    const { code, ...details } = error;
    this.#simulation.record(`${where} refused: ${code}`);
    this.refused.set(code, (this.refused.get(code) ?? 0) + 1);
    const reason = refusals[code] ?? false;
    hold(
      reason !== false,
      "true_refusal",
      () => `${where} was refused with ${JSON.stringify(error)}`,
    );
    this.#sameEntries(
      where,
      reason === true ? first : applied(first, reason),
      after,
    );
    if (field !== undefined)
      hold(
        String(Object.values(details)[0]).split(".")[0] === field,
        "true_answer",
        () => `${where} blamed ${JSON.stringify(error)} and not ${field}`,
      );
    if (
      subject !== undefined &&
      code.startsWith("code_mode_") &&
      Object.keys(details).length > 0
    )
      hold(
        describes(details, after.get(subject), {
          leaseExpiresAt: "terminal_at",
        }),
        "true_answer",
        () => `${where} was refused with ${JSON.stringify(error)}`,
      );
  }

  #sameEntries(where: string, expected: Entries, after: Entries): void {
    for (const key of new Set([...expected.keys(), ...after.keys()]))
      hold(
        sameRow(expected.get(key), after.get(key)),
        "exact_effect",
        () =>
          `${where} left ${key} as ${JSON.stringify(after.get(key))} and not as ${JSON.stringify(expected.get(key))}`,
      );
  }

  #canonical(key: string, stored: Row): Row {
    const known = this.#rows.get(key);
    if (known !== undefined && sameRow(known.stored, stored))
      return known.canonical;
    const canonical = canonicalRow(stored);
    this.#rows.set(key, { stored, canonical });
    return canonical;
  }

  #rowsOf(table: string): Row[] {
    try {
      const reader =
        this.#readers.get(table) ??
        this.#database.prepare(`SELECT * FROM ${table}`);
      this.#readers.set(table, reader);
      return reader.all() as Row[];
    } catch (error) {
      if (/no such table/u.test(String(error))) return [];
      throw error;
    }
  }
}

function sameRow(expected: Row | undefined, actual: Row | undefined): boolean {
  if (expected === actual) return true;
  if (expected === undefined || actual === undefined) return false;
  return Object.keys(actual).every(
    (column) => (expected[column] ?? null) === actual[column],
  );
}
