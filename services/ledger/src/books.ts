// The domain of one set of books (Plan 110). One function posts an entry. It
// refuses an entry whose debits and credits differ, an entry in a closed
// period and a second first entry for one source. A correction is a reversal
// and a new entry that names the entry that it replaces.
import {
  type AddLedgerAccount,
  type AddLedgerSubAccount,
  type LedgerAccount,
  type LedgerActor,
  type LedgerBooks,
  type LedgerBooksState,
  type LedgerEntry,
  type LedgerEntryList,
  type LedgerEntryQuery,
  type LedgerErrorCode,
  type LedgerLine,
  type LedgerLineInput,
  type LedgerPack,
  type LedgerPeriodList,
  type LedgerRefusal,
  type PostLedgerEntry,
  type ProvisionLedgerBooks,
  type RenameLedgerAccount,
  type ReverseLedgerEntry,
  type SetUpLedgerBooks,
  ledgerEntryStatus,
} from "@kiji-kinetics/ledger-contracts";
import { machineTransition } from "@kiji-kinetics/std/state-machine";

import { ledgerPack, type LedgerPackData } from "./packs/index.ts";
import { LEDGER_PERIOD_MACHINE } from "./period.machine.ts";
import { createSchema, schemaExists } from "./schema.ts";
import {
  type SqlRow,
  sqlRows,
  sqlText,
  sqlNumber,
  sqlOptionalText,
} from "./sql.ts";

export type LedgerOutcome<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; refusal: LedgerRefusal }>;

export function refused(
  code: LedgerErrorCode,
  message: string,
): LedgerOutcome<never> {
  return { ok: false, refusal: { code, message } };
}

/** The refusal of a change, thrown only to roll its transaction back. */
class RolledBack extends Error {
  constructor(readonly refusal: LedgerRefusal) {
    super(refusal.code);
  }
}

function done<T>(value: T): LedgerOutcome<T> {
  return { ok: true, value };
}

export type LedgerClock = Readonly<{
  now(): string;
  newId(prefix: string): string;
}>;

export type LedgerInstallationRow = Readonly<{
  installationId: string;
  appId: string;
  externalReference: string;
  scopes: readonly string[];
}>;

/** The domain of the books in one object. Each change runs in one transaction. */
export class LedgerBooksStore {
  readonly #storage: DurableObjectStorage;
  readonly #sql: SqlStorage;
  readonly #booksId: string;
  readonly #clock: LedgerClock;

  constructor(
    storage: DurableObjectStorage,
    booksId: string,
    clock: LedgerClock,
  ) {
    this.#storage = storage;
    this.#sql = storage.sql;
    this.#booksId = booksId;
    this.#clock = clock;
  }

  /**
   * Runs one change in one transaction. A refusal rolls the whole change
   * back, so a setup that fails half way keeps no account and no row.
   */
  #transaction<T>(run: () => LedgerOutcome<T>): LedgerOutcome<T> {
    try {
      return this.#storage.transactionSync(() => {
        const outcome = run();
        if (!outcome.ok) throw new RolledBack(outcome.refusal);
        return outcome;
      });
    } catch (error) {
      if (error instanceof RolledBack)
        return { ok: false, refusal: error.refusal };
      throw error;
    }
  }

  exists(): boolean {
    return schemaExists(this.#sql);
  }

  /** Makes the books of an app, or answers the same books to the same app. */
  provision(
    input: ProvisionLedgerBooks,
    installationId: string,
    scopes: readonly string[],
  ): LedgerOutcome<LedgerBooksState> {
    return this.#transaction(() => {
      if (!this.exists()) {
        createSchema(this.#sql);
        this.#sql.exec(
          "INSERT INTO ledger_installation (installation_id, app_id, external_reference, scopes, installed_at) VALUES (?, ?, ?, ?, ?)",
          installationId,
          input.appId,
          input.externalReference,
          scopes.join(" "),
          this.#clock.now(),
        );
        return done(this.readState());
      }
      const installation = this.installation(installationId);
      if (
        installation === undefined ||
        installation.externalReference !== input.externalReference
      )
        return refused(
          "books_already_provisioned",
          "These books belong to another app",
        );
      return done(this.readState());
    });
  }

  installation(installationId: string): LedgerInstallationRow | undefined {
    if (!this.exists()) return undefined;
    const row = sqlRows(
      this.#sql,
      "SELECT installation_id, app_id, external_reference, scopes FROM ledger_installation WHERE installation_id = ?",
      installationId,
    )[0];
    return row === undefined
      ? undefined
      : {
          installationId: sqlText(row, "installation_id"),
          appId: sqlText(row, "app_id"),
          externalReference: sqlText(row, "external_reference"),
          scopes: sqlText(row, "scopes").split(" "),
        };
  }

  readState(): LedgerBooksState {
    const books = this.#books();
    if (books === undefined) return { state: "not_set_up" };
    const pack = ledgerPack(books.pack);
    return {
      state: "set_up",
      books,
      accounts: this.#accounts(),
      taxCategories: [...pack.taxCategories],
      invoiceStates: [...pack.invoiceStates],
    };
  }

  /** The setup: the form, the business year, the chart and the opening entry. */
  setUp(input: SetUpLedgerBooks): LedgerOutcome<LedgerBooksState> {
    return this.#transaction(() => {
      if (this.#books() !== undefined)
        return refused("books_already_set_up", "The books are set up");
      const pack = ledgerPack(input.pack);
      const chart = pack.chart(input.form);
      const accounts = chart?.accounts ?? input.accounts;
      if (accounts === undefined)
        return refused(
          "request_invalid",
          "A plain pack needs the accounts of the chart",
        );
      const retainedEarnings =
        chart?.retainedEarningsAccountCode ?? input.retainedEarningsAccountCode;
      if (
        retainedEarnings === undefined ||
        !accounts.some(
          (each) => each.code === retainedEarnings && each.kind === "equity",
        )
      )
        return refused(
          "request_invalid",
          "The books need an equity account for the profit of earlier years",
        );
      for (const [position, account] of accounts.entries()) {
        const added = this.#insertAccount(pack, account, position);
        if (!added.ok) return added;
      }
      for (const subAccount of [
        ...(chart?.subAccounts ?? []),
        ...(input.subAccounts ?? []),
      ]) {
        const added = this.#insertSubAccount(pack, subAccount);
        if (!added.ok) return added;
      }
      const openingEntryId = this.#clock.newId("ent");
      this.#sql.exec(
        "INSERT INTO ledger_books (books_id, form, business_year_start_month, first_month, currency, tax_method, pack, pack_version, retained_earnings_account_code, opening_entry_id, set_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        this.#booksId,
        input.form,
        input.businessYearStartMonth,
        input.firstMonth,
        input.currency,
        input.taxMethod,
        input.pack,
        pack.version,
        retainedEarnings,
        openingEntryId,
        this.#clock.now(),
      );
      const opening = this.#post(
        {
          bookDate: `${input.firstMonth}-01`,
          source: { kind: "opening", id: "opening" },
          memo: input.opening.memo,
          actor: input.actor,
          lines: input.opening.lines,
        },
        openingEntryId,
      );
      if (!opening.ok) return opening;
      return done(this.readState());
    });
  }

  addAccount(input: AddLedgerAccount): LedgerOutcome<LedgerBooksState> {
    return this.#transaction(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      const position = sqlNumber(
        sqlRows(this.#sql, "SELECT COUNT(*) AS count FROM ledger_account")[0]!,
        "count",
      );
      const added = this.#insertAccount(
        ledgerPack(books.pack),
        input,
        position,
      );
      return added.ok ? done(this.readState()) : added;
    });
  }

  renameAccount(
    accountCode: string,
    input: RenameLedgerAccount,
  ): LedgerOutcome<LedgerBooksState> {
    return this.#transaction(() => {
      if (this.#books() === undefined) return notSetUp();
      const changed = sqlRows(
        this.#sql,
        "UPDATE ledger_account SET name_ja = ?, name_en = ? WHERE code = ? RETURNING code",
        input.nameJa,
        input.nameEn,
        accountCode,
      );
      return changed.length === 0
        ? refused("account_unknown", `No account ${accountCode}`)
        : done(this.readState());
    });
  }

  addSubAccount(input: AddLedgerSubAccount): LedgerOutcome<LedgerBooksState> {
    return this.#transaction(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      const added = this.#insertSubAccount(ledgerPack(books.pack), input);
      return added.ok ? done(this.readState()) : added;
    });
  }

  post(input: PostLedgerEntry): LedgerOutcome<LedgerEntry> {
    return this.#transaction(() => {
      if (this.#books() === undefined) return notSetUp();
      return this.#post(input, this.#clock.newId("ent"));
    });
  }

  /**
   * A new entry with each line on the other side. It names the entry it
   * reverses. Only a live entry can be reversed (`ledgerEntryStatus`).
   */
  reverse(
    entryId: string,
    input: ReverseLedgerEntry,
  ): LedgerOutcome<LedgerEntry> {
    return this.#transaction(() => {
      if (this.#books() === undefined) return notSetUp();
      const entry = this.readEntry(entryId);
      if (entry === undefined)
        return refused("entry_not_found", `No entry ${entryId}`);
      const status = ledgerEntryStatus(entry);
      if (status === "reversal")
        return refused(
          "entry_is_reversal",
          `Entry ${entryId} reverses ${entry.reversesEntryId}; post a new entry instead`,
        );
      if (status !== "live")
        return refused(
          "entry_already_reversed",
          `Entry ${entryId} is reversed by ${entry.reversedByEntryId}`,
        );
      const bookDate =
        input.bookDate ??
        (this.#periodState(entry.period) === "open"
          ? entry.bookDate
          : this.#clock.now().slice(0, 10));
      return this.#post(
        {
          bookDate,
          source: entry.source,
          memo: input.memo ?? entry.memo,
          actor: input.actor,
          ...(input.confirmer === undefined
            ? {}
            : { confirmer: input.confirmer }),
          lines: entry.lines.map(reversedLine),
        },
        this.#clock.newId("ent"),
        entryId,
      );
    });
  }

  linkDocument(
    entryId: string,
    documentId: string,
    actor: LedgerActor,
  ): LedgerOutcome<LedgerEntry> {
    return this.#transaction(() => {
      if (this.readEntry(entryId) === undefined)
        return refused("entry_not_found", `No entry ${entryId}`);
      if (!this.#documentExists(documentId))
        return refused("document_not_found", `No document ${documentId}`);
      const linked = sqlRows(
        this.#sql,
        "SELECT 1 AS linked FROM ledger_entry_document WHERE entry_id = ? AND document_id = ?",
        entryId,
        documentId,
      );
      if (linked.length > 0)
        return refused("document_already_linked", "The document is linked");
      this.#insertLink(entryId, documentId, actor);
      return done(this.readEntry(entryId)!);
    });
  }

  readEntry(entryId: string): LedgerEntry | undefined {
    const row = sqlRows(
      this.#sql,
      `${ENTRY_SELECT} WHERE e.entry_id = ?`,
      entryId,
    )[0];
    return row === undefined ? undefined : this.#hydrate(row);
  }

  /** One page of entries in book order; `nextCursor` names the next page. */
  listEntries(query: LedgerEntryQuery): LedgerEntryList {
    const conditions: string[] = [];
    const bindings: (string | number)[] = [];
    if (query.month !== undefined) {
      conditions.push("e.period = ?");
      bindings.push(query.month);
    }
    if (query.sourceKind !== undefined) {
      conditions.push("e.source_kind = ?");
      bindings.push(query.sourceKind);
    }
    if (query.sourceId !== undefined) {
      conditions.push("e.source_id = ?");
      bindings.push(query.sourceId);
    }
    if (query.accountCode !== undefined) {
      conditions.push(
        "EXISTS (SELECT 1 FROM ledger_line l WHERE l.entry_id = e.entry_id AND l.account_code = ?)",
      );
      bindings.push(query.accountCode);
    }
    const after = parseEntryCursor(query.cursor);
    if (after !== undefined) {
      conditions.push("(e.book_date, e.seq) > (?, ?)");
      bindings.push(after.bookDate, after.seq);
    }
    const where =
      conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`;
    const rows = sqlRows(
      this.#sql,
      `${ENTRY_SELECT} ${where} ORDER BY e.book_date, e.seq LIMIT ?`,
      ...bindings,
      ENTRY_PAGE_SIZE + 1,
    );
    const page = rows.slice(0, ENTRY_PAGE_SIZE);
    const last = page.at(-1);
    return {
      entries: page.map((row) => this.#hydrate(row)),
      nextCursor:
        rows.length > ENTRY_PAGE_SIZE && last !== undefined
          ? `${sqlText(last, "book_date")}.${sqlNumber(last, "seq")}`
          : null,
    };
  }

  listPeriods(): LedgerOutcome<LedgerPeriodList> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    const counts = new Map(
      sqlRows(
        this.#sql,
        "SELECT period, COUNT(*) AS count FROM ledger_entry GROUP BY period",
      ).map((row) => [sqlText(row, "period"), sqlNumber(row, "count")]),
    );
    const stored = new Map(
      sqlRows(
        this.#sql,
        "SELECT month, state, closed_at FROM ledger_period",
      ).map((row) => [sqlText(row, "month"), row]),
    );
    const last = [...counts.keys(), ...stored.keys(), books.firstMonth]
      .sort()
      .at(-1)!;
    const periods = monthsBetween(books.firstMonth, last).map((month) => {
      const row = stored.get(month);
      return {
        month,
        state:
          row === undefined
            ? ("open" as const)
            : periodState(sqlText(row, "state")),
        entryCount: counts.get(month) ?? 0,
        closedAt: row === undefined ? null : sqlOptionalText(row, "closed_at"),
      };
    });
    return done({ periods: periods.reverse() });
  }

  /**
   * Closes a month that has ended, after the months before it
   * (LEDGER_PERIOD_MACHINE). This module is the only writer of the state.
   */
  closePeriod(
    month: string,
    actor: LedgerActor,
  ): LedgerOutcome<LedgerPeriodList> {
    return this.#transaction(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      if (month < books.firstMonth)
        return refused("period_before_books", `${month} is before the books`);
      const earlier = monthsBetween(books.firstMonth, month).slice(0, -1);
      const open = earlier.find((each) => this.#periodState(each) !== "closed");
      const move = machineTransition(
        LEDGER_PERIOD_MACHINE,
        this.#periodState(month),
        "close",
        {
          month_ended: () => month < this.#clock.now().slice(0, 7),
          earlier_months_closed: () => open === undefined,
        },
      );
      if (!move.allowed)
        return move.refusal.code === "invalid_transition"
          ? refused("period_not_open", `${month} is not open`)
          : move.refusal.guard === "month_ended"
            ? refused("period_not_ended", `${month} has not ended`)
            : refused("period_not_open", `Close ${open} first`);
      this.#sql.exec(
        "INSERT INTO ledger_period (month, state, closed_at, closed_by_kind, closed_by_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT (month) DO UPDATE SET state = excluded.state, closed_at = excluded.closed_at, closed_by_kind = excluded.closed_by_kind, closed_by_id = excluded.closed_by_id",
        month,
        move.to,
        this.#clock.now(),
        actor.kind,
        actor.id,
      );
      return this.listPeriods();
    });
  }

  books(): LedgerBooks | undefined {
    return this.#books();
  }

  accounts(): LedgerAccount[] {
    return this.#accounts();
  }

  /** The documents of the books with no posted reference: for the R2 key only. */
  documentKey(
    documentId: string,
  ): Readonly<{ r2Key: string; contentType: string }> | undefined {
    const row = sqlRows(
      this.#sql,
      "SELECT r2_key, content_type FROM ledger_document WHERE document_id = ?",
      documentId,
    )[0];
    return row === undefined
      ? undefined
      : {
          r2Key: sqlText(row, "r2_key"),
          contentType: sqlText(row, "content_type"),
        };
  }

  // The rows of a document live in documents.ts; this keeps the link rule here.
  #insertLink(entryId: string, documentId: string, actor: LedgerActor): void {
    this.#sql.exec(
      "INSERT INTO ledger_entry_document (entry_id, document_id, linked_at, actor_kind, actor_id) VALUES (?, ?, ?, ?, ?)",
      entryId,
      documentId,
      this.#clock.now(),
      actor.kind,
      actor.id,
    );
  }

  #documentExists(documentId: string): boolean {
    return (
      sqlRows(
        this.#sql,
        "SELECT 1 AS present FROM ledger_document WHERE document_id = ?",
        documentId,
      ).length > 0
    );
  }

  #post(
    input: PostLedgerEntry,
    entryId: string,
    reversesEntryId?: string,
  ): LedgerOutcome<LedgerEntry> {
    const books = this.#books()!;
    const period = input.bookDate.slice(0, 7);
    if (!validDate(input.bookDate))
      return refused("request_invalid", `${input.bookDate} is not a date`);
    if (period < books.firstMonth)
      return refused("period_before_books", `${period} is before the books`);
    if (this.#periodState(period) !== "open")
      return refused("period_closed", `${period} is closed`);
    const lines = this.#lines(ledgerPack(books.pack), input.lines);
    if (!lines.ok) return lines;
    const replaces = input.replacesEntryId;
    if (reversesEntryId === undefined && replaces === undefined) {
      const first = sqlRows(
        this.#sql,
        "SELECT entry_id FROM ledger_entry WHERE source_kind = ? AND source_id = ? AND reverses_entry_id IS NULL AND replaces_entry_id IS NULL",
        input.source.kind,
        input.source.id,
      )[0];
      if (first !== undefined)
        return refused(
          "source_already_posted",
          `The source has the entry ${sqlText(first, "entry_id")}`,
        );
    }
    if (replaces !== undefined) {
      // Only a reversed entry can be replaced, one time.
      const target = this.readEntry(replaces);
      if (target === undefined)
        return refused("entry_not_found", `No entry ${replaces}`);
      const status = ledgerEntryStatus(target);
      if (status === "reversal")
        return refused("entry_is_reversal", "A reversal cannot be replaced");
      if (status === "live")
        return refused("entry_not_reversed", `Reverse ${replaces} first`);
      if (status === "replaced")
        return refused(
          "entry_already_replaced",
          `Entry ${replaces} is replaced by ${target.replacedByEntryId}`,
        );
      if (
        target.source.kind !== input.source.kind ||
        target.source.id !== input.source.id
      )
        return refused(
          "replacement_source_mismatch",
          "A replacement has the source of the entry that it replaces",
        );
    }
    for (const documentId of input.documentIds ?? [])
      if (!this.#documentExists(documentId))
        return refused("document_not_found", `No document ${documentId}`);
    const seq =
      sqlNumber(
        sqlRows(
          this.#sql,
          "SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_entry",
        )[0]!,
        "seq",
      ) + 1;
    this.#sql.exec(
      "INSERT INTO ledger_entry (entry_id, seq, book_date, period, source_kind, source_id, memo, actor_kind, actor_id, confirmer_kind, confirmer_id, reverses_entry_id, replaces_entry_id, posted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      entryId,
      seq,
      input.bookDate,
      period,
      input.source.kind,
      input.source.id,
      input.memo,
      input.actor.kind,
      input.actor.id,
      input.confirmer?.kind ?? null,
      input.confirmer?.id ?? null,
      reversesEntryId ?? null,
      replaces ?? null,
      this.#clock.now(),
    );
    for (const line of lines.value)
      this.#sql.exec(
        "INSERT INTO ledger_line (entry_id, line_no, period, account_code, sub_account_code, side, amount, tax_category, tax_amount, invoice_state, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        entryId,
        line.lineNo,
        period,
        line.accountCode,
        line.subAccountCode,
        line.side,
        line.amount,
        line.taxCategory,
        line.taxAmount,
        line.invoiceState,
        line.memo,
      );
    for (const documentId of new Set(input.documentIds ?? []))
      this.#insertLink(entryId, documentId, input.actor);
    return done(this.readEntry(entryId)!);
  }

  #lines(
    pack: LedgerPackData,
    inputs: readonly LedgerLineInput[],
  ): LedgerOutcome<LedgerLine[]> {
    const lines: LedgerLine[] = [];
    let debit = 0;
    let credit = 0;
    for (const [index, input] of inputs.entries()) {
      const account = sqlRows(
        this.#sql,
        "SELECT default_tax_category FROM ledger_account WHERE code = ?",
        input.accountCode,
      )[0];
      if (account === undefined)
        return refused("account_unknown", `No account ${input.accountCode}`);
      let subDefault: string | null = null;
      if (input.subAccountCode !== undefined) {
        const sub = sqlRows(
          this.#sql,
          "SELECT default_tax_category FROM ledger_sub_account WHERE account_code = ? AND code = ?",
          input.accountCode,
          input.subAccountCode,
        )[0];
        if (sub === undefined)
          return refused(
            "sub_account_unknown",
            `No sub-account ${input.subAccountCode} of ${input.accountCode}`,
          );
        subDefault = sqlOptionalText(sub, "default_tax_category");
      }
      const taxCategory =
        input.taxCategory ??
        subDefault ??
        sqlText(account, "default_tax_category");
      const category = pack.taxCategories.find(
        (each) => each.code === taxCategory,
      );
      if (category === undefined)
        return refused(
          "tax_category_unknown",
          `No tax category ${taxCategory}`,
        );
      const taxAmount =
        input.taxAmount ??
        Math.floor(
          (input.amount * category.ratePercent) / (100 + category.ratePercent),
        );
      if (
        taxAmount > input.amount ||
        (category.ratePercent === 0 && taxAmount > 0)
      )
        return refused(
          "entry_line_invalid",
          `Line ${index + 1}: the tax amount does not fit the category`,
        );
      const invoiceState = input.invoiceState ?? null;
      if (invoiceState !== null) {
        const isPurchase =
          category.group === "purchase" || category.group === "purchase_return";
        if (
          !isPurchase ||
          !pack.invoiceStates.some((each) => each.code === invoiceState)
        )
          return refused(
            "invoice_state_invalid",
            `Line ${index + 1}: no invoice state ${invoiceState} for ${taxCategory}`,
          );
      }
      if (input.side === "debit") debit += input.amount;
      else credit += input.amount;
      lines.push({
        lineNo: index + 1,
        accountCode: input.accountCode,
        subAccountCode: input.subAccountCode ?? null,
        side: input.side,
        amount: input.amount,
        taxCategory,
        taxAmount,
        invoiceState,
        memo: input.memo ?? "",
      });
    }
    if (debit === 0 || credit === 0)
      return refused("entry_unbalanced", "An entry needs a debit and a credit");
    if (debit !== credit)
      return refused(
        "entry_unbalanced",
        `The debits (${debit}) and the credits (${credit}) differ`,
      );
    if (!Number.isSafeInteger(debit))
      return refused("entry_line_invalid", "The total is too large");
    return done(lines);
  }

  #insertAccount(
    pack: LedgerPackData,
    input: AddLedgerAccount,
    position: number,
  ): LedgerOutcome<true> {
    const defaultTaxCategory =
      input.defaultTaxCategory ??
      pack.taxCategories.find((each) => each.group === "outside")?.code;
    if (
      defaultTaxCategory === undefined ||
      !pack.taxCategories.some((each) => each.code === defaultTaxCategory)
    )
      return refused(
        "tax_category_unknown",
        `No tax category ${defaultTaxCategory ?? ""}`,
      );
    const exists = sqlRows(
      this.#sql,
      "SELECT 1 AS present FROM ledger_account WHERE code = ?",
      input.code,
    );
    if (exists.length > 0)
      return refused("account_exists", `The account ${input.code} exists`);
    this.#sql.exec(
      "INSERT INTO ledger_account (code, name_ja, name_en, kind, normal_side, default_tax_category, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
      input.code,
      input.nameJa,
      input.nameEn,
      input.kind,
      input.normalSide ?? normalSideOf(input.kind),
      defaultTaxCategory,
      position,
    );
    return done(true);
  }

  #insertSubAccount(
    pack: LedgerPackData,
    input: AddLedgerSubAccount,
  ): LedgerOutcome<true> {
    const account = sqlRows(
      this.#sql,
      "SELECT 1 AS present FROM ledger_account WHERE code = ?",
      input.accountCode,
    );
    if (account.length === 0)
      return refused("account_unknown", `No account ${input.accountCode}`);
    if (
      input.defaultTaxCategory !== undefined &&
      !pack.taxCategories.some((each) => each.code === input.defaultTaxCategory)
    )
      return refused(
        "tax_category_unknown",
        `No tax category ${input.defaultTaxCategory}`,
      );
    const exists = sqlRows(
      this.#sql,
      "SELECT COUNT(*) AS count, SUM(code = ?) AS same FROM ledger_sub_account WHERE account_code = ?",
      input.code,
      input.accountCode,
    )[0]!;
    if (sqlNumber(exists, "same") > 0)
      return refused(
        "sub_account_exists",
        `The sub-account ${input.code} of ${input.accountCode} exists`,
      );
    this.#sql.exec(
      "INSERT INTO ledger_sub_account (account_code, code, name_ja, name_en, role, default_tax_category, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
      input.accountCode,
      input.code,
      input.nameJa,
      input.nameEn,
      input.role,
      input.defaultTaxCategory ?? null,
      sqlNumber(exists, "count"),
    );
    return done(true);
  }

  #periodState(month: string): "open" | "closing" | "closed" {
    const row = sqlRows(
      this.#sql,
      "SELECT state FROM ledger_period WHERE month = ?",
      month,
    )[0];
    return row === undefined ? "open" : periodState(sqlText(row, "state"));
  }

  #books(): LedgerBooks | undefined {
    if (!this.exists()) return undefined;
    const row = sqlRows(this.#sql, "SELECT * FROM ledger_books")[0];
    if (row === undefined) return undefined;
    return {
      booksId: sqlText(row, "books_id"),
      form: sqlText(row, "form") === "company" ? "company" : "sole_proprietor",
      businessYearStartMonth: sqlNumber(row, "business_year_start_month"),
      firstMonth: sqlText(row, "first_month"),
      currency: sqlText(row, "currency") as LedgerBooks["currency"],
      taxMethod: sqlText(row, "tax_method") as LedgerBooks["taxMethod"],
      pack: sqlText(row, "pack") as LedgerPack,
      packVersion: sqlNumber(row, "pack_version"),
      retainedEarningsAccountCode: sqlText(
        row,
        "retained_earnings_account_code",
      ),
      openingEntryId: sqlText(row, "opening_entry_id"),
      setUpAt: sqlText(row, "set_up_at"),
    };
  }

  #accounts(): LedgerAccount[] {
    const subs = new Map<string, LedgerAccount["subAccounts"]>();
    for (const row of sqlRows(
      this.#sql,
      "SELECT * FROM ledger_sub_account ORDER BY account_code, position",
    )) {
      const accountCode = sqlText(row, "account_code");
      const list = subs.get(accountCode) ?? [];
      list.push({
        code: sqlText(row, "code"),
        nameJa: sqlText(row, "name_ja"),
        nameEn: sqlText(row, "name_en"),
        role: sqlText(
          row,
          "role",
        ) as LedgerAccount["subAccounts"][number]["role"],
        defaultTaxCategory: sqlOptionalText(row, "default_tax_category"),
      });
      subs.set(accountCode, list);
    }
    return sqlRows(
      this.#sql,
      "SELECT * FROM ledger_account ORDER BY position",
    ).map((row) => ({
      code: sqlText(row, "code"),
      nameJa: sqlText(row, "name_ja"),
      nameEn: sqlText(row, "name_en"),
      kind: sqlText(row, "kind") as LedgerAccount["kind"],
      normalSide: sqlText(row, "normal_side") === "credit" ? "credit" : "debit",
      defaultTaxCategory: sqlText(row, "default_tax_category"),
      subAccounts: subs.get(sqlText(row, "code")) ?? [],
    }));
  }

  #hydrate(row: SqlRow): LedgerEntry {
    const entryId = sqlText(row, "entry_id");
    const lines = sqlRows(
      this.#sql,
      "SELECT * FROM ledger_line WHERE entry_id = ? ORDER BY line_no",
      entryId,
    ).map((line) => ({
      lineNo: sqlNumber(line, "line_no"),
      accountCode: sqlText(line, "account_code"),
      subAccountCode: sqlOptionalText(line, "sub_account_code"),
      side:
        sqlText(line, "side") === "credit"
          ? ("credit" as const)
          : ("debit" as const),
      amount: sqlNumber(line, "amount"),
      taxCategory: sqlText(line, "tax_category"),
      taxAmount: sqlNumber(line, "tax_amount"),
      invoiceState: sqlOptionalText(line, "invoice_state"),
      memo: sqlText(line, "memo"),
    }));
    const documentIds = sqlRows(
      this.#sql,
      "SELECT document_id FROM ledger_entry_document WHERE entry_id = ? ORDER BY linked_at, document_id",
      entryId,
    ).map((link) => sqlText(link, "document_id"));
    const confirmerKind = sqlOptionalText(row, "confirmer_kind");
    return {
      entryId,
      bookDate: sqlText(row, "book_date"),
      period: sqlText(row, "period"),
      source: {
        kind: sqlText(row, "source_kind"),
        id: sqlText(row, "source_id"),
      },
      memo: sqlText(row, "memo"),
      actor: {
        kind: actorKind(sqlText(row, "actor_kind")),
        id: sqlText(row, "actor_id"),
      },
      confirmer:
        confirmerKind === null
          ? null
          : {
              kind: actorKind(confirmerKind),
              id: sqlText(row, "confirmer_id"),
            },
      reversesEntryId: sqlOptionalText(row, "reverses_entry_id"),
      replacesEntryId: sqlOptionalText(row, "replaces_entry_id"),
      reversedByEntryId: sqlOptionalText(row, "reversed_by_entry_id"),
      replacedByEntryId: sqlOptionalText(row, "replaced_by_entry_id"),
      postedAt: sqlText(row, "posted_at"),
      lines,
      documentIds,
    };
  }
}

/** The entries of one page of the entry list. */
const ENTRY_PAGE_SIZE = 500;

/** The book date and the sequence of the last entry of a page. */
function parseEntryCursor(
  cursor: string | undefined,
): Readonly<{ bookDate: string; seq: number }> | undefined {
  const match =
    cursor === undefined
      ? null
      : /^([0-9]{4}-[0-9]{2}-[0-9]{2})\.([0-9]{1,15})$/u.exec(cursor);
  return match === null
    ? undefined
    : { bookDate: match[1]!, seq: Number(match[2]) };
}

const ENTRY_SELECT = `SELECT e.*, (SELECT r.entry_id FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id) AS reversed_by_entry_id, (SELECT n.entry_id FROM ledger_entry n WHERE n.replaces_entry_id = e.entry_id) AS replaced_by_entry_id FROM ledger_entry e`;

function reversedLine(line: LedgerLine): LedgerLineInput {
  return {
    accountCode: line.accountCode,
    ...(line.subAccountCode === null
      ? {}
      : { subAccountCode: line.subAccountCode }),
    side: line.side === "debit" ? "credit" : "debit",
    amount: line.amount,
    taxCategory: line.taxCategory,
    taxAmount: line.taxAmount,
    ...(line.invoiceState === null ? {} : { invoiceState: line.invoiceState }),
    memo: line.memo,
  };
}

function notSetUp(): LedgerOutcome<never> {
  return refused("books_not_set_up", "Set up the books first");
}

function normalSideOf(kind: AddLedgerAccount["kind"]): "debit" | "credit" {
  return kind === "asset" || kind === "expense" ? "debit" : "credit";
}

function periodState(value: string): "open" | "closing" | "closed" {
  return value === "closed"
    ? "closed"
    : value === "closing"
      ? "closing"
      : "open";
}

function actorKind(value: string): LedgerActor["kind"] {
  return value === "agent" ? "agent" : value === "app" ? "app" : "person";
}

function validDate(value: string): boolean {
  const instant = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(instant) &&
    new Date(instant).toISOString().slice(0, 10) === value
  );
}

/** Each month from `first` to `last`, both included. */
function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  let [year, month] = first.split("-").map(Number) as [number, number];
  for (let guard = 0; guard < 1200; guard += 1) {
    const value = `${year}-${String(month).padStart(2, "0")}`;
    if (value > last) break;
    months.push(value);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}
