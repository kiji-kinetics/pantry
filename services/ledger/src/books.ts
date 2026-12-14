// The domain of one set of books (Plan 110). One function posts an entry. It
// refuses an entry whose debits and credits differ, an entry in a closed
// period and a second first entry for one source. A correction is a reversal
// and a new entry that names the entry that it replaces.
import {
  type AddLedgerAccount,
  type AddLedgerFixedEntry,
  type EndLedgerFixedEntry,
  type LedgerFixedEntry,
  type LedgerFixedEntryPost,
  type ConfirmLedgerDraft,
  type CreateLedgerDraft,
  type DismissLedgerDraft,
  type LedgerDraft,
  type AddLedgerSubAccount,
  type LedgerAccount,
  type LedgerActor,
  type LedgerBooks,
  type LedgerBooksState,
  type LedgerEntry,
  type LedgerEntryList,
  type LedgerEntryQuery,
  type LedgerErrorCode,
  type LedgerClearingResult,
  type LedgerOpenItemList,
  type LedgerOpenItemQuery,
  type LinkLedgerClearing,
  type LedgerLine,
  type LedgerLineInput,
  type LedgerPack,
  type BeginLedgerClose,
  type FinishLedgerClose,
  type StopLedgerClose,
  type LedgerCloseProof,
  type LedgerPeriodDetail,
  type LedgerPeriodList,
  type LedgerPeriodRead,
  type LedgerRefusal,
  type PostLedgerEntry,
  type ProvisionLedgerBooks,
  type RenameLedgerAccount,
  type ReverseLedgerEntry,
  type CorrectLedgerEntry,
  type ReviseLedgerDraft,
  type SetUpLedgerBooks,
  type AddLedgerStatementLines,
  type LedgerStatementAccount,
  type LedgerStatementAccountList,
  type LedgerStatementAddResult,
  type LedgerStatementLineQuery,
  type LedgerStatementList,
  type LedgerStatementMatchResult,
  type LinkLedgerStatementMatch,
  type SetLedgerStatementAccount,
  ledgerEntryStatus,
  ledgerFixedEntryLines,
  ledgerFixedEntryPlan,
  ledgerFixedEntrySource,
  ledgerLastDay,
  ledgerLocalDate,
  ledgerScheduleFault,
  ledgerNextMonth,
  type AddLedgerFixedAsset,
  type CloseLedgerYear,
  type LedgerBusinessYear,
  type LedgerDepreciationPost,
  type LedgerDepreciationRead,
  type LedgerFixedAsset,
  type LedgerStatementLayout,
  type LedgerStatements,
  type LedgerYearList,
  type LedgerYearRead,
  type PostLedgerDepreciation,
  type RetireLedgerFixedAsset,
  LEDGER_FIXED_ASSET_RETIRE_SOURCE,
  LEDGER_FIXED_ASSET_SOURCE,
  LEDGER_FIXED_ASSET_TRANSFER_SOURCE,
  ledgerBusinessYear,
  ledgerBusinessYears,
  ledgerDepreciationLines,
  ledgerDepreciationSource,
  ledgerDepreciationTermsFault,
  ledgerDepreciationTermsOf,
} from "@kiji-kinetics/ledger-contracts";
import { machineTransition } from "@kiji-kinetics/std/state-machine";

import { LEDGER_BOOKS_LIFE_MACHINE } from "./books-life.machine.ts";
import { linkClearings, openItems } from "./clearing.ts";
import {
  draftLineRefusal,
  draftMove,
  draftOfSource,
  insertDraft,
  readDraft,
  writeDraftDecision,
  writeDraftRevision,
} from "./drafts.ts";
import {
  endFixedEntry,
  fixedEntryOfKey,
  insertFixedEntry,
  listFixedEntries,
  readFixedEntry,
} from "./fixed-entries.ts";
import { ledgerPack, type LedgerPackData } from "./packs/index.ts";
import {
  addStatementLines,
  linkStatementMatches,
  listStatementAccounts,
  setStatementAccount,
  statementLines,
} from "./statements.ts";
import type { LocalScannerRule } from "./packs/pack.ts";
import { LEDGER_FIXED_ASSET_MACHINE } from "./fixed-asset.machine.ts";
import {
  assetWriteOffRows,
  fixedAssetOfKey,
  insertFixedAsset,
  listFixedAssets,
  markFixedAssetRetired,
  postedWriteOffs,
  readFixedAsset,
} from "./fixed-assets.ts";
import { beginOnClosing, closeEndRefusal } from "./close-owner.ts";
import { LEDGER_PERIOD_MACHINE } from "./period.machine.ts";
import { yearStatements } from "./year-statements.ts";
import { LEDGER_YEAR_MACHINE } from "./year.machine.ts";
import { insertYearClose, readYear, yearOf } from "./years.ts";
import {
  createSchema,
  dropBooksTables,
  installationExists,
  lifeState,
  schemaExists,
} from "./schema.ts";
import {
  type SqlRow,
  sqlActor,
  sqlRows,
  sqlText,
  sqlNumber,
  sqlOptionalText,
  sourceTurns,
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

/** What a call of the erase finds: the erase goes on, or it ended before. */
export type LedgerEraseStep =
  | Readonly<{ state: "erasing" }>
  | Readonly<{ state: "erased"; erasedFiles: number; erasedAt: string }>;

/**
 * The domain of the books in one object. Each change runs in one transaction
 * with its state check inside it, so no await comes between the check and
 * the write.
 */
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

  /**
   * A change of live books: the life check is the first step of its
   * transaction, and a change that passes counts in the revision. With
   * `changed`, an answer that wrote nothing (a repeat) does not count, so
   * the call writes no row.
   */
  #change<T>(
    run: () => LedgerOutcome<T>,
    changed: (value: T) => boolean = () => true,
  ): LedgerOutcome<T> {
    return this.#transaction(() => {
      const closed = this.lifeRefusal();
      if (closed !== undefined) return { ok: false, refusal: closed };
      const outcome = run();
      if (outcome.ok && changed(outcome.value)) countChange(this.#sql);
      return outcome;
    });
  }

  exists(): boolean {
    return schemaExists(this.#sql);
  }

  /** The refusal of each route but the erase when the books are not live. */
  lifeRefusal(): LedgerRefusal | undefined {
    switch (lifeState(this.#sql)) {
      case "none":
        return { code: "books_not_found", message: "No such books" };
      case "erasing":
        return { code: "books_erasing", message: "The books are being erased" };
      case "erased":
        return { code: "books_erased", message: "The books were erased" };
      default:
        return undefined;
    }
  }

  /** Makes the books of an app, or answers the same books to the same app. */
  provision(
    input: ProvisionLedgerBooks,
    installationId: string,
    scopes: readonly string[],
  ): LedgerOutcome<LedgerBooksState> {
    return this.#transaction(() => {
      const life = lifeState(this.#sql);
      if (life === "erased" || life === "erasing") return this.#closed();
      if (life === "none") {
        createSchema(this.#sql);
        this.#sql.exec(
          "INSERT INTO ledger_life (state, changed_at) VALUES ('provisioned', ?)",
          this.#clock.now(),
        );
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
    if (!installationExists(this.#sql)) return undefined;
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
      timeZone: pack.timeZone,
      officeRule: this.#officeRule(pack.timeZone),
    };
  }

  /**
   * The setup: the form, the business year, the chart and the opening entry.
   * A repeat of the same request answers the books.
   */
  setUp(
    input: SetUpLedgerBooks,
    digest: string,
  ): LedgerOutcome<LedgerBooksState> {
    return this.#change(() => {
      if (this.#books() !== undefined)
        return sqlText(
          sqlRows(this.#sql, "SELECT setup_digest FROM ledger_books")[0]!,
          "setup_digest",
        ) === digest
          ? done(this.readState())
          : refused("books_already_set_up", "The books are set up");
      if (
        input.businessStartMonth !== undefined &&
        input.businessStartMonth > input.firstMonth
      )
        return refused(
          "request_invalid",
          "The business began after the first month of the books",
        );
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
      this.#sql.exec(
        "INSERT INTO ledger_books (books_id, form, business_year_start_month, first_month, business_start_month, currency, tax_method, pack, pack_version, retained_earnings_account_code, setup_digest, set_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        this.#booksId,
        input.form,
        input.businessYearStartMonth,
        input.firstMonth,
        // A month at or after the books says nothing: the business began
        // with them.
        input.businessStartMonth !== undefined &&
          input.businessStartMonth < input.firstMonth
          ? input.businessStartMonth
          : null,
        input.currency,
        input.taxMethod,
        input.pack,
        pack.version,
        retainedEarnings,
        digest,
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
        this.#clock.newId("ent"),
        { digest },
      );
      const move = machineTransition(
        LEDGER_BOOKS_LIFE_MACHINE,
        "provisioned",
        "set_up",
        { opening_balanced: () => opening.ok },
      );
      if (!opening.ok) return opening;
      if (!move.allowed)
        return refused("books_already_set_up", "The books are set up");
      this.#sql.exec(
        "UPDATE ledger_life SET state = ?, changed_at = ?",
        move.to,
        this.#clock.now(),
      );
      return done(this.readState());
    });
  }

  /**
   * The first step of the erase: the books move to `erasing`, so each other
   * route refuses from now. A repeat finds the erase as it stands.
   */
  beginErase(): LedgerOutcome<LedgerEraseStep> {
    return this.#transaction(() => {
      const life = lifeState(this.#sql);
      if (life === "none") return refused("books_not_found", "No such books");
      if (life === "erased") return done(this.#erasure());
      if (life === "erasing") return done({ state: "erasing" });
      const move = machineTransition(
        LEDGER_BOOKS_LIFE_MACHINE,
        life,
        "begin_erase",
      );
      if (!move.allowed) return refused("books_not_found", "No such books");
      this.#sql.exec(
        "UPDATE ledger_life SET state = ?, changed_at = ?",
        move.to,
        this.#clock.now(),
      );
      return done({ state: "erasing" });
    });
  }

  /**
   * Adds the files that one pass of the erase deleted to the count of the
   * erase, so a repeat after a stop keeps the files of the first pass.
   */
  countErasedFiles(files: number): void {
    if (files === 0) return;
    this.#sql.exec(
      "UPDATE ledger_life SET erased_files = COALESCE(erased_files, 0) + ? WHERE state = 'erasing'",
      files,
    );
  }

  /**
   * The last step of the erase, after the files: one transaction drops each
   * table of the books and keeps the life row as the tombstone, with the
   * count of the files of each pass.
   */
  finishErase(noFileLeft: boolean): LedgerOutcome<LedgerEraseStep> {
    return this.#transaction(() => {
      const life = lifeState(this.#sql);
      if (life === "erased") return done(this.#erasure());
      if (life !== "erasing")
        return refused("books_not_found", "No such books");
      const move = machineTransition(
        LEDGER_BOOKS_LIFE_MACHINE,
        life,
        "finish_erase",
        { no_file_left: () => noFileLeft },
      );
      if (!move.allowed)
        return refused("books_erasing", "Files of the books remain");
      dropBooksTables(this.#sql);
      this.#sql.exec(
        "UPDATE ledger_life SET state = ?, changed_at = ?, erased_files = COALESCE(erased_files, 0)",
        move.to,
        this.#clock.now(),
      );
      return done(this.#erasure());
    });
  }

  #erasure(): LedgerEraseStep {
    const row = sqlRows(
      this.#sql,
      "SELECT changed_at, erased_files FROM ledger_life",
    )[0]!;
    return {
      state: "erased",
      erasedFiles: sqlNumber(row, "erased_files"),
      erasedAt: sqlText(row, "changed_at"),
    };
  }

  #closed(): LedgerOutcome<never> {
    const refusal = this.lifeRefusal()!;
    return refused(refusal.code, refusal.message);
  }

  addAccount(input: AddLedgerAccount): LedgerOutcome<LedgerBooksState> {
    return this.#change(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      // A repeat of the same account answers the books.
      const same = sqlRows(
        this.#sql,
        "SELECT 1 AS same FROM ledger_account WHERE code = ? AND name_ja = ? AND name_en = ? AND kind = ?",
        input.code,
        input.nameJa,
        input.nameEn,
        input.kind,
      );
      if (same.length > 0) return done(this.readState());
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
    return this.#change(() => {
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
    return this.#change(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      const same = sqlRows(
        this.#sql,
        "SELECT 1 AS same FROM ledger_sub_account WHERE account_code = ? AND code = ? AND name_ja = ? AND name_en = ? AND role = ?",
        input.accountCode,
        input.code,
        input.nameJa,
        input.nameEn,
        input.role,
      );
      if (same.length > 0) return done(this.readState());
      const added = this.#insertSubAccount(ledgerPack(books.pack), input);
      return added.ok ? done(this.readState()) : added;
    });
  }

  /**
   * Posts an entry. A repeat of the same request answers the first entry. A
   * source with a draft posts only through that draft, so a late delivery
   * does not post a row that waits for a person or that a person dismissed.
   */
  post(input: PostLedgerEntry, digest: string): LedgerOutcome<LedgerEntry> {
    return this.#change(() => {
      if (this.#books() === undefined) return notSetUp();
      const draft = draftOfSource(this.#sql, input.source);
      if (draft !== undefined)
        return refused(
          "draft_exists",
          `The source has the draft ${draft.draft.draftId}, which posts it`,
        );
      return this.#post(input, this.#clock.newId("ent"), { digest });
    });
  }

  /**
   * A new entry with each line on the other side. It names the entry it
   * reverses. Only a live entry can be reversed (`ledgerEntryStatus`).
   */
  reverse(
    entryId: string,
    input: ReverseLedgerEntry,
    digest: string,
  ): LedgerOutcome<LedgerEntry> {
    return this.#change(() => {
      if (this.#books() === undefined) return notSetUp();
      return this.#reverseEntry(entryId, input, digest);
    });
  }

  /**
   * Corrects an entry in one transaction: its reversal, then the entry that
   * replaces it, with the source, the counterparty (unless given) and the
   * documents of the first. A refusal of either step changes nothing, so an
   * entry is never left reversed with no replacement. A repeat of the same
   * request answers the replacement.
   */
  correct(
    entryId: string,
    input: CorrectLedgerEntry,
    digest: string,
  ): LedgerOutcome<LedgerEntry> {
    return this.#change(() => {
      if (this.#books() === undefined) return notSetUp();
      const entry = this.readEntry(entryId);
      if (entry === undefined)
        return refused("entry_not_found", `No entry ${entryId}`);
      const confirmer =
        input.confirmer === undefined ? {} : { confirmer: input.confirmer };
      const reversal = this.#reverseEntry(
        entryId,
        {
          requestKey: input.requestKey,
          memo: input.reason,
          actor: input.actor,
          ...confirmer,
        },
        digest,
      );
      if (!reversal.ok) return reversal;
      return this.#post(
        {
          bookDate: input.bookDate,
          source: entry.source,
          memo: input.memo,
          counterparty: input.counterparty ?? entry.counterparty,
          ...registration(
            input.registrationNumber === undefined
              ? entry.registrationNumber
              : input.registrationNumber,
          ),
          actor: input.actor,
          ...confirmer,
          replacesEntryId: entryId,
          lines: input.lines,
          documentIds: [
            ...new Set([...entry.documentIds, ...(input.documentIds ?? [])]),
          ],
        },
        this.#clock.newId("ent"),
        { digest, key: input.requestKey },
      );
    });
  }

  /** The reversal of an entry, inside the transaction of its caller. */
  #reverseEntry(
    entryId: string,
    input: ReverseLedgerEntry,
    digest: string,
  ): LedgerOutcome<LedgerEntry> {
    const entry = this.readEntry(entryId);
    if (entry === undefined)
      return refused("entry_not_found", `No entry ${entryId}`);
    const status = ledgerEntryStatus(entry);
    if (status === "reversal")
      return refused(
        "entry_is_reversal",
        `Entry ${entryId} reverses ${entry.reversesEntryId}; post a new entry instead`,
      );
    if (status !== "live") {
      // A repeat of the request that reversed it answers that reversal.
      const first = sqlRows(
        this.#sql,
        "SELECT request_key, request_digest FROM ledger_entry WHERE entry_id = ?",
        entry.reversedByEntryId!,
      )[0];
      return first !== undefined &&
        sqlOptionalText(first, "request_key") === input.requestKey &&
        sqlText(first, "request_digest") === digest
        ? done(this.readEntry(entry.reversedByEntryId!)!)
        : refused(
            "entry_already_reversed",
            `Entry ${entryId} is reversed by ${entry.reversedByEntryId}`,
          );
    }
    // The write-off of a closed business year stays: the later years count
    // from it.
    if (
      entry.source.kind === LEDGER_FIXED_ASSET_SOURCE &&
      yearOf(this.#sql, ledgerBusinessYear(this.#books()!, entry.period))
        .state === "closed"
    )
      return refused(
        "year_closed",
        `Entry ${entryId} is the write-off of a closed business year`,
      );
    // The reversal keeps the date of the entry while its month takes it: an
    // open month, or a closing month whose close posts the entry's source
    // (a correction of the close itself). Else it is dated today.
    const state = this.#periodState(entry.period);
    const bookDate =
      input.bookDate ??
      (state === "open" ||
      (state === "closing" && this.#closeTakes(entry.period, entry.source.kind))
        ? entry.bookDate
        : this.#today(this.#books()!));
    return this.#post(
      {
        bookDate,
        source: entry.source,
        memo: input.memo ?? entry.memo,
        counterparty: entry.counterparty,
        ...registration(entry.registrationNumber),
        actor: input.actor,
        ...(input.confirmer === undefined
          ? {}
          : { confirmer: input.confirmer }),
        lines: entry.lines.map(reversedLine),
      },
      this.#clock.newId("ent"),
      { digest, key: input.requestKey, reverses: entryId },
    );
  }

  /**
   * Makes a draft that waits for a person. A repeat of the same request
   * answers the first draft; a different request for its source is refused.
   */
  createDraft(
    input: CreateLedgerDraft,
    digest: string,
  ): LedgerOutcome<LedgerDraft> {
    return this.#change(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      const existing = draftOfSource(this.#sql, input.source);
      if (existing !== undefined)
        return existing.digest === digest
          ? done(existing.draft)
          : refused(
              "draft_exists",
              `The source has the draft ${existing.draft.draftId}`,
            );
      const valuesRefusal = this.#draftValuesRefusal(books, input);
      if (valuesRefusal !== undefined) return valuesRefusal;
      for (const documentId of input.documentIds ?? [])
        if (!this.#documentExists(documentId))
          return refused("document_not_found", `No document ${documentId}`);
      const draftId = this.#clock.newId("drf");
      insertDraft(this.#sql, {
        draftId,
        input,
        digest,
        createdAt: this.#clock.now(),
      });
      return done(readDraft(this.#sql, draftId)!);
    });
  }

  /**
   * Posts a waiting draft as the person confirms it, in one transaction: the
   * entry keeps the draft's source, actor and documents, with the person as
   * its confirmer. A repeat of the same confirm answers the draft.
   */
  confirmDraft(
    draftId: string,
    input: ConfirmLedgerDraft,
    digest: string,
  ): LedgerOutcome<LedgerDraft> {
    return this.#change(() => {
      if (this.#books() === undefined) return notSetUp();
      const draft = readDraft(this.#sql, draftId);
      if (draft === undefined)
        return refused("draft_not_found", `No draft ${draftId}`);
      if (draft.state === "posted" && draft.entryId !== null) {
        const posted = sqlRows(
          this.#sql,
          "SELECT request_digest FROM ledger_entry WHERE entry_id = ?",
          draft.entryId,
        )[0];
        if (
          posted !== undefined &&
          sqlText(posted, "request_digest") === digest
        )
          return done(draft);
      }
      const move = draftMove(draft, "confirm", input.version);
      if (!move.ok) return move;
      const entry = this.#post(
        {
          bookDate: input.bookDate,
          source: draft.source,
          memo: input.memo,
          counterparty: input.counterparty ?? draft.counterparty,
          ...registration(
            input.registrationNumber === undefined
              ? draft.registrationNumber
              : input.registrationNumber,
          ),
          actor: draft.actor,
          confirmer: input.actor,
          lines: input.lines,
          documentIds: draft.documentIds,
        },
        this.#clock.newId("ent"),
        { digest },
      );
      if (!entry.ok) return entry;
      return done(
        writeDraftDecision(this.#sql, draft, {
          to: move.to,
          actor: input.actor,
          at: this.#clock.now(),
          entryId: entry.value.entryId,
        }),
      );
    });
  }

  /**
   * Gives a waiting draft new values and the next version, such as the
   * fields that a model read from its receipt. A person who saw the version
   * before gets `decision_stale` and sees the new values.
   */
  reviseDraft(
    draftId: string,
    input: ReviseLedgerDraft,
  ): LedgerOutcome<LedgerDraft> {
    return this.#change(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      const draft = readDraft(this.#sql, draftId);
      if (draft === undefined)
        return refused("draft_not_found", `No draft ${draftId}`);
      const move = draftMove(draft, "revise", input.version);
      if (!move.ok) return move;
      const valuesRefusal = this.#draftValuesRefusal(books, input);
      if (valuesRefusal !== undefined) return valuesRefusal;
      for (const documentId of input.documentIds ?? [])
        if (!this.#documentExists(documentId))
          return refused("document_not_found", `No document ${documentId}`);
      return done(writeDraftRevision(this.#sql, draft, input));
    });
  }

  /**
   * The refusal of the values of a draft, or undefined: a date that is not
   * one or is before the books, or a line with a code that the chart or the
   * pack lacks.
   */
  #draftValuesRefusal(
    books: LedgerBooks,
    input: Readonly<{
      bookDate: string;
      lines: CreateLedgerDraft["lines"];
    }>,
  ): LedgerOutcome<never> | undefined {
    if (!validDate(input.bookDate))
      return refused("request_invalid", `${input.bookDate} is not a date`);
    if (input.bookDate.slice(0, 7) < books.firstMonth)
      return refused(
        "period_before_books",
        `${input.bookDate} is before the books`,
      );
    const lineRefusal = draftLineRefusal(
      this.#sql,
      ledgerPack(books.pack).taxCategories,
      input.lines,
    );
    return lineRefusal === undefined
      ? undefined
      : { ok: false, refusal: lineRefusal };
  }

  /** Sets a waiting draft aside. Its documents stay in the books. */
  dismissDraft(
    draftId: string,
    input: DismissLedgerDraft,
  ): LedgerOutcome<LedgerDraft> {
    return this.#change(() => {
      if (this.#books() === undefined) return notSetUp();
      const draft = readDraft(this.#sql, draftId);
      if (draft === undefined)
        return refused("draft_not_found", `No draft ${draftId}`);
      // A repeat of the same decision answers the draft.
      if (draft.state === "dismissed" && draft.dismissReason === input.reason)
        return done(draft);
      const move = draftMove(draft, "dismiss", input.version);
      if (!move.ok) return move;
      return done(
        writeDraftDecision(this.#sql, draft, {
          to: move.to,
          actor: input.actor,
          at: this.#clock.now(),
          dismissReason: input.reason,
        }),
      );
    });
  }

  linkDocument(
    entryId: string,
    documentId: string,
    actor: LedgerActor,
  ): LedgerOutcome<LedgerEntry> {
    return this.#change(() => {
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
      // A repeat of the link answers the entry; a link changes nothing else.
      if (linked.length > 0) return done(this.readEntry(entryId)!);
      this.#insertLink(entryId, documentId, actor);
      return done(this.readEntry(entryId)!);
    });
  }

  /**
   * Links clearing lines to the lines that they clear (clearing.ts), in one
   * transaction: a refusal of one link adds none.
   */
  linkClearing(
    input: LinkLedgerClearing,
    digest: string,
  ): LedgerOutcome<LedgerClearingResult> {
    return this.#change(() => {
      if (this.#books() === undefined) return notSetUp();
      const linked = linkClearings(this.#sql, input, digest, this.#clock);
      return linked.ok ? done({ links: [...linked.value] }) : linked;
    });
  }

  /** The open lines of an account at a date; the default is today. */
  openItems(query: LedgerOpenItemQuery): LedgerOutcome<LedgerOpenItemList> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    if (query.date !== undefined && !validDate(query.date))
      return refused("request_invalid", `${query.date} is not a date`);
    if (!this.#accounts().some((each) => each.code === query.accountCode))
      return refused("account_unknown", `No account ${query.accountCode}`);
    return done(
      openItems(this.#sql, {
        ...query,
        date: query.date ?? this.#today(books),
      }),
    );
  }

  /**
   * Adds a fixed entry (fixed-entries.ts) after the checks of its terms: an
   * amount or a schedule with its interest account, a schedule that adds
   * up, a first month of the books, its documents, and the lines of one
   * payment as the post function checks them. A repeat of the key answers
   * the first fixed entry and writes nothing.
   */
  addFixedEntry(
    input: AddLedgerFixedEntry,
    digest: string,
  ): LedgerOutcome<LedgerFixedEntry> {
    let added = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        const earlier = fixedEntryOfKey(this.#sql, input.requestKey);
        if (earlier !== undefined)
          return earlier.requestDigest === digest
            ? done(earlier)
            : refused(
                "fixed_entry_key_conflict",
                `The key ${input.requestKey} has the fixed entry ${earlier.fixedEntryId}`,
              );
        const schedule = input.schedule;
        if (
          (input.amount === undefined) === (schedule === undefined) ||
          (schedule === undefined) !== (input.interest === undefined)
        )
          return refused(
            "request_invalid",
            "A fixed entry has an amount, or a schedule with an interest account",
          );
        if (schedule !== undefined) {
          const fault = ledgerScheduleFault(schedule);
          if (fault !== undefined)
            return refused("fixed_entry_schedule_invalid", fault);
          if (schedule[0]!.date.slice(0, 7) < input.firstMonth)
            return refused(
              "fixed_entry_schedule_invalid",
              `The schedule starts before ${input.firstMonth}`,
            );
        }
        if (input.firstMonth < books.firstMonth)
          return refused(
            "period_before_books",
            `${input.firstMonth} is before the books`,
          );
        if (input.endMonth !== undefined && input.endMonth < input.firstMonth)
          return refused(
            "request_invalid",
            "The end month comes before the first month",
          );
        for (const documentId of input.documentIds ?? [])
          if (!this.#documentExists(documentId))
            return refused("document_not_found", `No document ${documentId}`);
        const terms = {
          debit: {
            accountCode: input.debit.accountCode,
            subAccountCode: input.debit.subAccountCode ?? null,
            taxCategory: input.debit.taxCategory ?? null,
            invoiceState: input.debit.invoiceState ?? null,
          },
          credit: {
            accountCode: input.credit.accountCode,
            subAccountCode: input.credit.subAccountCode ?? null,
          },
          interest:
            input.interest === undefined
              ? null
              : {
                  accountCode: input.interest.accountCode,
                  subAccountCode: input.interest.subAccountCode ?? null,
                },
        };
        const lines = this.#lines(
          ledgerPack(books.pack),
          ledgerFixedEntryLines(terms, {
            principal: input.amount ?? 1,
            interest: schedule === undefined ? 0 : 1,
          }),
        );
        if (!lines.ok) return lines;
        added = true;
        return done(
          insertFixedEntry(this.#sql, {
            fixedEntryId: this.#clock.newId("fix"),
            input,
            digest,
            addedAt: this.#clock.now(),
          }),
        );
      },
      () => added,
    );
  }

  listFixedEntries(): LedgerOutcome<readonly LedgerFixedEntry[]> {
    if (this.#books() === undefined) return notSetUp();
    return done(listFixedEntries(this.#sql));
  }

  /** Ends a fixed entry from a month on; a repeat writes nothing. */
  endFixedEntry(
    fixedEntryId: string,
    input: EndLedgerFixedEntry,
  ): LedgerOutcome<LedgerFixedEntry> {
    let changed = false;
    return this.#change(
      () => {
        if (this.#books() === undefined) return notSetUp();
        const fixed = readFixedEntry(this.#sql, fixedEntryId);
        if (fixed === undefined)
          return refused(
            "fixed_entry_not_found",
            `No fixed entry ${fixedEntryId}`,
          );
        const ended = endFixedEntry(this.#sql, fixed, input, this.#clock.now());
        if (!ended.ok) return ended;
        changed = ended.value.changed;
        return done(ended.value.fixedEntry);
      },
      () => changed,
    );
  }

  /**
   * Posts the entry of each fixed entry of a month that has ended, in one
   * transaction, with the source of the fixed entry and the month. A fixed
   * entry posted before answers its first entry, also when it was reversed
   * since, so a second post of the month writes nothing. A closed month
   * refuses. The month close of the app calls this before it closes.
   */
  postFixedEntries(
    month: string,
    actor: LedgerActor,
    digest: string,
  ): LedgerOutcome<LedgerFixedEntryPost> {
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        if (month < books.firstMonth)
          return refused("period_before_books", `${month} is before the books`);
        if (this.#periodState(month) === "closed")
          return refused("period_closed", `${month} is closed`);
        if (month >= this.#today(books).slice(0, 7))
          return refused("period_not_ended", `${month} has not ended`);
        const entries: LedgerFixedEntryPost["entries"][number][] = [];
        let posted = 0;
        for (const fixed of listFixedEntries(this.#sql)) {
          const plan = ledgerFixedEntryPlan(fixed, month);
          if (plan === undefined) continue;
          const entryId = this.#clock.newId("ent");
          const entry = this.#post(
            {
              bookDate: plan.bookDate,
              source: ledgerFixedEntrySource(fixed.fixedEntryId, month),
              memo: fixed.memo,
              counterparty: fixed.counterparty,
              ...registration(fixed.registrationNumber),
              actor,
              lines: [...plan.lines],
              documentIds: fixed.documentIds,
            },
            entryId,
            { digest },
          );
          if (!entry.ok) return entry;
          if (entry.value.entryId === entryId) posted += 1;
          entries.push({
            fixedEntryId: fixed.fixedEntryId,
            entry: entry.value,
          });
        }
        return done({ month, entries, posted });
      },
      (value) => value.posted > 0,
    );
  }

  /**
   * Adds a fixed asset (fixed-assets.ts) after the checks of its terms, its
   * dates, its entry, its documents and its accounts, as the post function
   * checks them. A repeat of the key answers the first asset and writes
   * nothing.
   */
  addFixedAsset(
    input: AddLedgerFixedAsset,
    digest: string,
  ): LedgerOutcome<LedgerFixedAsset> {
    let added = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        const earlier = fixedAssetOfKey(this.#sql, input.requestKey);
        if (earlier !== undefined)
          return earlier.requestDigest === digest
            ? done(earlier)
            : refused(
                "fixed_asset_key_conflict",
                `The key ${input.requestKey} has the fixed asset ${earlier.assetId}`,
              );
        const terms = ledgerDepreciationTermsOf(input.terms);
        if (!validDate(input.acquiredOn) || !validDate(terms.inUseOn))
          return refused("request_invalid", "Not a date");
        const fault =
          ledgerDepreciationTermsFault(terms) ??
          (terms.inUseOn < input.acquiredOn
            ? "The first use comes before the purchase"
            : undefined);
        if (fault !== undefined) return refused("fixed_asset_invalid", fault);
        // The first year with a write-off in the books keeps its figures
        // once it is closed: an asset of that year comes too late.
        const firstYear = ledgerBusinessYear(
          books,
          terms.inUseOn.slice(0, 7) < books.firstMonth
            ? books.firstMonth
            : terms.inUseOn.slice(0, 7),
        );
        if (yearOf(this.#sql, firstYear).state === "closed")
          return refused(
            "year_closed",
            `The year ${firstYear.year} of the first write-off is closed`,
          );
        if (
          input.sourceEntryId !== undefined &&
          this.readEntry(input.sourceEntryId) === undefined
        )
          return refused("entry_not_found", `No entry ${input.sourceEntryId}`);
        for (const documentId of input.documentIds ?? [])
          if (!this.#documentExists(documentId))
            return refused("document_not_found", `No document ${documentId}`);
        const account = (each: AddLedgerFixedAsset["asset"]) => ({
          accountCode: each.accountCode,
          subAccountCode: each.subAccountCode ?? null,
        });
        const pack = ledgerPack(books.pack);
        // The accounts of the write-off, then the asset account, with a
        // line of 1 each.
        for (const debit of [input.expense, input.asset]) {
          const lines = this.#lines(
            pack,
            ledgerDepreciationLines(
              { expense: account(debit), credit: account(input.credit) },
              1,
            ),
          );
          if (!lines.ok) return lines;
        }
        const assetId = this.#clock.newId("ast");
        if (input.transfer !== undefined) {
          const taxCategory =
            input.transfer.taxCategory === undefined
              ? {}
              : { taxCategory: input.transfer.taxCategory };
          const moved = this.#post(
            {
              bookDate: input.acquiredOn,
              source: { kind: LEDGER_FIXED_ASSET_TRANSFER_SOURCE, id: assetId },
              memo: input.name,
              actor: input.actor,
              lines: [
                {
                  ...input.asset,
                  side: "debit",
                  amount: terms.cost,
                  ...taxCategory,
                },
                {
                  ...input.transfer.from,
                  side: "credit",
                  amount: terms.cost,
                  ...taxCategory,
                },
              ],
            },
            this.#clock.newId("ent"),
            { digest },
          );
          if (!moved.ok) return moved;
        }
        added = true;
        return done(
          insertFixedAsset(this.#sql, {
            assetId,
            input,
            digest,
            addedAt: this.#clock.now(),
          }),
        );
      },
      () => added,
    );
  }

  listFixedAssets(): LedgerOutcome<readonly LedgerFixedAsset[]> {
    if (this.#books() === undefined) return notSetUp();
    return done(listFixedAssets(this.#sql));
  }

  /**
   * Takes an asset out of use on a date: one entry moves the rest of its
   * book value to the loss account, and the cost and its write-off leave
   * the books. A repeat with the same date answers the asset.
   */
  retireFixedAsset(
    assetId: string,
    input: RetireLedgerFixedAsset,
    digest: string,
  ): LedgerOutcome<LedgerFixedAsset> {
    let changed = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        const asset = readFixedAsset(this.#sql, assetId);
        if (asset === undefined)
          return refused("fixed_asset_not_found", `No fixed asset ${assetId}`);
        if (asset.state === "retired")
          return asset.retiredOn === input.date
            ? done(asset)
            : refused(
                "fixed_asset_retired",
                `The asset left the books on ${asset.retiredOn ?? "an earlier day"}`,
              );
        if (!validDate(input.date) || input.date < asset.terms.inUseOn)
          return refused(
            "request_invalid",
            "The date is not a day from the first use on",
          );
        // Also a retirement with no entry changes the month of its date.
        const month = input.date.slice(0, 7);
        if (month < books.firstMonth)
          return refused("period_before_books", `${month} is before the books`);
        if (this.#periodState(month) === "closed")
          return refused("period_closed", `${month} is closed`);
        const posted = postedWriteOffs(this.#sql, assetId);
        const fromYear = ledgerBusinessYear(books, input.date.slice(0, 7)).year;
        const later = [...posted.keys()].filter((year) => year >= fromYear);
        const move = machineTransition(
          LEDGER_FIXED_ASSET_MACHINE,
          asset.state,
          "retire",
          { no_write_off_from_retirement: () => later.length === 0 },
        );
        if (!move.allowed)
          return refused(
            "fixed_asset_written_off",
            `The write-off of ${later[0] ?? fromYear} is posted; reverse it first`,
          );
        const accumulated =
          asset.terms.openingAccumulated +
          [...posted.values()].reduce((sum, each) => sum + each.amount, 0);
        const bookValue = Math.max(0, asset.terms.cost - accumulated);
        // The asset account holds the cost, or the book value when the
        // write-off credits the asset account itself.
        const direct =
          asset.credit.accountCode === asset.asset.accountCode &&
          asset.credit.subAccountCode === asset.asset.subAccountCode;
        const line = (
          each: LedgerFixedAsset["asset"],
          side: "debit" | "credit",
          amount: number,
        ): LedgerLineInput[] =>
          amount > 0
            ? [
                {
                  accountCode: each.accountCode,
                  ...(each.subAccountCode === null
                    ? {}
                    : { subAccountCode: each.subAccountCode }),
                  side,
                  amount,
                },
              ]
            : [];
        const lines = [
          ...(direct ? [] : line(asset.credit, "debit", accumulated)),
          ...line(
            {
              accountCode: input.loss.accountCode,
              subAccountCode: input.loss.subAccountCode ?? null,
            },
            "debit",
            bookValue,
          ),
          ...line(asset.asset, "credit", direct ? bookValue : asset.terms.cost),
        ];
        let entryId: string | null = null;
        if (lines.length >= 2) {
          const entry = this.#post(
            {
              bookDate: input.date,
              source: { kind: LEDGER_FIXED_ASSET_RETIRE_SOURCE, id: assetId },
              memo: input.memo ?? asset.name,
              actor: input.actor,
              lines,
            },
            this.#clock.newId("ent"),
            { digest },
          );
          if (!entry.ok) return entry;
          entryId = entry.value.entryId;
        }
        changed = true;
        return done(
          markFixedAssetRetired(this.#sql, {
            assetId,
            state: move.to,
            date: input.date,
            entryId,
            actor: input.actor,
            at: this.#clock.now(),
          }),
        );
      },
      () => changed,
    );
  }

  /**
   * The business year `year` of the books, by its first month on the
   * calendar of the business year; else the refusal.
   */
  #businessYear(
    books: LedgerBooks,
    year: string,
  ): LedgerOutcome<LedgerBusinessYear> {
    const business = ledgerBusinessYear(books, year);
    const first = ledgerBusinessYear(books, books.firstMonth).year;
    return business.year !== year ||
      year < first ||
      Number(year.slice(0, 4)) > Number(first.slice(0, 4)) + 100
      ? refused("year_not_found", `${year} is not a business year of the books`)
      : done(business);
  }

  /** The write-off of each asset in a business year; it writes nothing. */
  readDepreciation(year: string): LedgerOutcome<LedgerDepreciationRead> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    const business = this.#businessYear(books, year);
    if (!business.ok) return business;
    const years = ledgerBusinessYears(books, business.value.lastMonth);
    return done({
      year,
      rows: listFixedAssets(this.#sql).flatMap((asset) => {
        const row = assetWriteOffRows(this.#sql, asset, years).find(
          (each) => each.year === year,
        );
        return row === undefined ? [] : [{ assetId: asset.assetId, ...row }];
      }),
    });
  }

  /**
   * Posts the write-off of each asset of a business year that has ended, in
   * one transaction, on the last day of the year, with the source of the
   * asset and the year. An asset takes its limit, or the amount of the
   * request when it is not above the limit. An asset with an entry of the
   * year answers that entry, so a second post of the year writes nothing.
   */
  postDepreciation(
    year: string,
    input: PostLedgerDepreciation,
    digest: string,
  ): LedgerOutcome<LedgerDepreciationPost> {
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        const found = this.#businessYear(books, year);
        if (!found.ok) return found;
        const business = found.value;
        if (yearOf(this.#sql, business).state === "closed")
          return refused("year_closed", `The year ${year} is closed`);
        if (business.lastMonth >= this.#today(books).slice(0, 7))
          return refused("period_not_ended", `The year ${year} has not ended`);
        const assets = listFixedAssets(this.#sql);
        const amounts = new Map(
          (input.amounts ?? []).map((each) => [each.assetId, each.amount]),
        );
        for (const assetId of amounts.keys())
          if (!assets.some((each) => each.assetId === assetId))
            return refused(
              "fixed_asset_not_found",
              `No fixed asset ${assetId}`,
            );
        const years = ledgerBusinessYears(books, business.lastMonth);
        const entries: LedgerDepreciationPost["entries"][number][] = [];
        let posted = 0;
        for (const asset of assets) {
          const row = assetWriteOffRows(this.#sql, asset, years).find(
            (each) => each.year === year,
          );
          if (row === undefined) continue;
          if (row.entryId !== null) {
            entries.push({
              assetId: asset.assetId,
              entry: this.readEntry(row.entryId)!,
            });
            continue;
          }
          // A write-off that a person reversed stays reversed, unless the
          // request names its amount: then it posts under the next turn of
          // its source.
          const turns = sourceTurns(
            this.#sql,
            LEDGER_FIXED_ASSET_SOURCE,
            `${asset.assetId}.${year}`,
          );
          const last = turns.at(-1);
          if (last !== undefined && !amounts.has(asset.assetId)) {
            entries.push({
              assetId: asset.assetId,
              entry: this.readEntry(last)!,
            });
            continue;
          }
          const amount = amounts.get(asset.assetId) ?? row.limit;
          if (amount > row.limit)
            return refused(
              "depreciation_over_limit",
              `${asset.name}: ${amount} is above the limit ${row.limit} of ${year}`,
            );
          if (amount === 0) continue;
          const entryId = this.#clock.newId("ent");
          const entry = this.#post(
            {
              bookDate: ledgerLastDay(business.lastMonth),
              source: ledgerDepreciationSource(
                asset.assetId,
                year,
                turns.length + 1,
              ),
              memo: asset.name,
              actor: input.actor,
              lines: ledgerDepreciationLines(asset, amount),
              documentIds: asset.documentIds,
            },
            entryId,
            { digest },
          );
          if (!entry.ok) return entry;
          if (entry.value.entryId === entryId) posted += 1;
          entries.push({ assetId: asset.assetId, entry: entry.value });
        }
        return done({ year, entries, posted });
      },
      (value) => value.posted > 0,
    );
  }

  /** Each business year of the books to the year of today, the newest first. */
  listYears(): LedgerOutcome<LedgerYearList> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    const thisMonth = this.#today(books).slice(0, 7);
    return done({
      years: ledgerBusinessYears(books, thisMonth)
        .map((each) => readYear(this.#sql, each, thisMonth))
        .reverse(),
    });
  }

  readYear(year: string): LedgerOutcome<LedgerYearRead> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    const business = this.#businessYear(books, year);
    if (!business.ok) return business;
    return done(
      readYear(this.#sql, business.value, this.#today(books).slice(0, 7)),
    );
  }

  /** The statements of a business year from the books as they are now. */
  readStatements(year: string): LedgerOutcome<LedgerStatements> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    const business = this.#businessYear(books, year);
    if (!business.ok) return business;
    return done(this.#statements(books, business.value));
  }

  #statements(
    books: LedgerBooks,
    business: LedgerBusinessYear,
  ): LedgerStatements {
    return yearStatements(
      this.#sql,
      books,
      this.#accounts(),
      yearOf(this.#sql, business),
      ledgerPack(books.pack).statements(books.form) ?? KIND_STATEMENTS,
    );
  }

  /**
   * Closes a business year (LEDGER_YEAR_MACHINE): each of its months and
   * each earlier year is closed, no draft waits in it, each check of the app
   * is done, and the two figures of the proof equal the statements. A
   * repeat on a closed year answers the year and writes nothing.
   */
  closeYear(
    year: string,
    input: CloseLedgerYear,
  ): LedgerOutcome<LedgerYearRead> {
    let changed = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        const found = this.#businessYear(books, year);
        if (!found.ok) return found;
        const business = found.value;
        const thisMonth = this.#today(books).slice(0, 7);
        const before = readYear(this.#sql, business, thisMonth);
        if (before.state === "closed") return done(before);
        const earlier = ledgerBusinessYears(books, business.lastMonth)
          .slice(0, -1)
          .find((each) => yearOf(this.#sql, each).state !== "closed");
        const statements = this.#statements(books, business);
        const openCheck = input.proof.checks.find(
          (each) => each.state !== "ok",
        );
        const move = machineTransition(
          LEDGER_YEAR_MACHINE,
          before.state,
          "close",
          {
            months_closed: () =>
              before.openMonths.length === 0 && earlier === undefined,
            no_draft_waits: () => before.waitingDrafts === 0,
            checks_done: () => openCheck === undefined,
            statements_proved: () =>
              statements.netIncome === input.proof.netIncome &&
              statements.totalAssets === input.proof.totalAssets,
          },
        );
        if (!move.allowed)
          switch (
            move.refusal.code === "invalid_transition"
              ? "months_closed"
              : move.refusal.guard
          ) {
            case "no_draft_waits":
              return refused(
                "year_drafts_waiting",
                `${before.waitingDrafts} drafts of the year wait for a person`,
              );
            case "checks_done":
              return refused(
                "year_checks_open",
                `The check ${openCheck?.code ?? ""} is not done`,
              );
            case "statements_proved":
              return refused(
                "close_proof_mismatch",
                `The books have a profit of ${statements.netIncome} and assets of ${statements.totalAssets}`,
              );
            default:
              return refused(
                "year_months_open",
                earlier === undefined
                  ? `Close ${before.openMonths[0] ?? year} first`
                  : `Close the year ${earlier.year} first`,
              );
          }
        insertYearClose(this.#sql, {
          year,
          state: move.to,
          proof: input.proof,
          actor: input.actor,
          at: this.#clock.now(),
        });
        changed = true;
        return done(readYear(this.#sql, business, thisMonth));
      },
      () => changed,
    );
  }

  /**
   * Names an account with statements (statements.ts), or changes its
   * column map; the same request again writes nothing.
   */
  setStatementAccount(
    input: SetLedgerStatementAccount,
  ): LedgerOutcome<LedgerStatementAccount> {
    let changed = false;
    return this.#change(
      () => {
        if (this.#books() === undefined) return notSetUp();
        const set = setStatementAccount(this.#sql, input, this.#clock.now());
        if (!set.ok) return set;
        changed = set.value.changed;
        return done(set.value.account);
      },
      () => changed,
    );
  }

  listStatementAccounts(): LedgerOutcome<LedgerStatementAccountList> {
    if (this.#books() === undefined) return notSetUp();
    return done({ statementAccounts: listStatementAccounts(this.#sql) });
  }

  /**
   * Keeps the lines of one statement file, each line one time, in one
   * transaction: a refused line adds none. A file that adds nothing writes
   * nothing.
   */
  addStatementLines(
    input: AddLedgerStatementLines,
  ): LedgerOutcome<LedgerStatementAddResult> {
    let wrote = false;
    return this.#change(
      () => {
        if (this.#books() === undefined) return notSetUp();
        const added = addStatementLines(this.#sql, input, this.#clock);
        if (!added.ok) return added;
        wrote = added.value.wrote;
        return done(added.value.result);
      },
      () => wrote,
    );
  }

  statementLines(
    query: LedgerStatementLineQuery,
  ): LedgerOutcome<LedgerStatementList> {
    if (this.#books() === undefined) return notSetUp();
    return statementLines(this.#sql, query);
  }

  /** Links statement lines to entries (statements.ts), in one transaction. */
  linkStatementMatch(
    input: LinkLedgerStatementMatch,
    digest: string,
  ): LedgerOutcome<LedgerStatementMatchResult> {
    let wrote = false;
    return this.#change(
      () => {
        if (this.#books() === undefined) return notSetUp();
        const linked = linkStatementMatches(
          this.#sql,
          input,
          digest,
          this.#clock,
        );
        if (!linked.ok) return linked;
        wrote = linked.value.wrote;
        return done({ matches: [...linked.value.matches] });
      },
      () => wrote,
    );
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
    if (query.counterparty !== undefined) {
      conditions.push("e.counterparty = ?");
      bindings.push(query.counterparty);
    }
    if (query.registrationNumber !== undefined) {
      conditions.push("e.registration_number = ?");
      bindings.push(query.registrationNumber);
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
    // The month of today is in the list from its first day, with no entry.
    const last = [
      ...counts.keys(),
      ...stored.keys(),
      books.firstMonth,
      this.#today(books).slice(0, 7),
    ]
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
    digest: string,
  ): LedgerOutcome<LedgerPeriodList> {
    return this.#change(() => {
      const books = this.#books();
      if (books === undefined) return notSetUp();
      if (month < books.firstMonth)
        return refused("period_before_books", `${month} is before the books`);
      // A repeat of the close answers the months.
      if (this.#periodState(month) === "closed") return this.listPeriods();
      const move = this.#closeMove(books, month, "close");
      if (!move.ok) return move;
      const emptied = this.#emptyTemporaryAccounts(books, month, actor, digest);
      if (!emptied.ok) return emptied;
      this.#sql.exec(
        "INSERT INTO ledger_period (month, state, closed_at, closed_by_kind, closed_by_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT (month) DO UPDATE SET state = excluded.state, closed_at = excluded.closed_at, closed_by_kind = excluded.closed_by_kind, closed_by_id = excluded.closed_by_id",
        month,
        move.value,
        this.#clock.now(),
        actor.kind,
        actor.id,
      );
      return this.listPeriods();
    });
  }

  /**
   * One month with its close, and the balance of each account and
   * sub-account at its end that is not zero.
   */
  readPeriod(month: string): LedgerOutcome<LedgerPeriodRead> {
    const books = this.#books();
    if (books === undefined) return notSetUp();
    if (month < books.firstMonth)
      return refused("period_before_books", `${month} is before the books`);
    const balances = sqlRows(
      this.#sql,
      "SELECT account_code, sub_account_code, SUM(CASE WHEN side = 'debit' THEN amount ELSE -amount END) AS balance FROM ledger_line WHERE period <= ? GROUP BY account_code, sub_account_code HAVING balance != 0 ORDER BY account_code, sub_account_code",
      month,
    ).map((row) => ({
      accountCode: sqlText(row, "account_code"),
      subAccountCode: sqlOptionalText(row, "sub_account_code"),
      balance: sqlNumber(row, "balance"),
    }));
    return done({ ...this.#periodDetail(month), balances });
  }

  /**
   * Starts the close of a month that has ended, after the months before it
   * (`begin_close`): the month is `closing`, and it takes only the entries
   * of `sourceKinds` and of the engine's own close. The month holds the
   * attempt's `closeId` (close-owner.ts): a repeat of the attempt, and a
   * begin on a closed month, answer the month and write nothing; another
   * attempt is refused while this one runs.
   */
  beginClose(
    month: string,
    input: BeginLedgerClose,
  ): LedgerOutcome<LedgerPeriodDetail> {
    return this.#closeChange(month, (books, state, wrote) => {
      const now = this.#clock.now();
      const move =
        state === "closing"
          ? beginOnClosing(this.#sql, month, input.closeId, now)
          : this.#closeMove(books, month, "begin_close");
      if (!move.ok) return move;
      if (move.value === "repeat") return done(this.#periodDetail(month));
      this.#sql.exec(
        "INSERT INTO ledger_period (month, state, closed_at, closed_by_kind, closed_by_id, close_source_kinds, proof, close_id, close_began_at) VALUES (?, 'closing', NULL, ?, ?, ?, NULL, ?, ?) ON CONFLICT (month) DO UPDATE SET state = excluded.state, closed_at = NULL, closed_by_kind = excluded.closed_by_kind, closed_by_id = excluded.closed_by_id, close_source_kinds = excluded.close_source_kinds, proof = NULL, close_id = excluded.close_id, close_began_at = excluded.close_began_at",
        month,
        input.actor.kind,
        input.actor.id,
        JSON.stringify([...new Set(input.sourceKinds)].sort()),
        input.closeId,
        now,
      );
      wrote();
      return done(this.#periodDetail(month));
    });
  }

  /**
   * Empties the temporary accounts of a closing month before its finish
   * (`empty_temporary_accounts`), so that the entries of the close after it
   * see the gain or the loss: the year-end taxes of an app. The finish
   * empties what comes after. A repeat finds no balance and writes nothing.
   */
  emptyTemporaryAccounts(
    month: string,
    input: StopLedgerClose,
    digest: string,
  ): LedgerOutcome<LedgerPeriodDetail> {
    let posted = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        if (this.#periodState(month) !== "closing")
          return refused("period_not_closing", `${month} is not closing`);
        const emptied = this.#emptyTemporaryAccounts(
          books,
          month,
          input.actor,
          digest,
        );
        if (!emptied.ok) return emptied;
        posted = emptied.value > 0;
        return done(this.#periodDetail(month));
      },
      () => posted,
    );
  }

  /**
   * Finishes the close of a closing month (`finish_close`) when its proof
   * holds (`balance_proved`): each balance of the proof equals the books at
   * the end of the month, and the books balance. In the same transaction the
   * temporary accounts empty, and the month keeps the proof. Only the
   * attempt that holds the month finishes it, and not while a draft of the
   * month waits. A repeat on a closed month answers it and writes nothing.
   */
  finishClose(
    month: string,
    input: FinishLedgerClose,
    digest: string,
  ): LedgerOutcome<LedgerPeriodDetail> {
    return this.#closeChange(month, (books, state, wrote) => {
      const held =
        state === "closing"
          ? closeEndRefusal(this.#sql, month, input.closeId, "finish")
          : undefined;
      if (held !== undefined) return held;
      const mismatch = this.#proofMismatch(month, input.proof);
      const move = machineTransition(
        LEDGER_PERIOD_MACHINE,
        state,
        "finish_close",
        { balance_proved: () => mismatch === undefined },
      );
      if (!move.allowed)
        return move.refusal.code === "invalid_transition"
          ? refused("period_not_closing", `${month} is not closing`)
          : refused("close_proof_mismatch", mismatch ?? "");
      const emptied = this.#emptyTemporaryAccounts(
        books,
        month,
        input.actor,
        digest,
      );
      if (!emptied.ok) return emptied;
      this.#sql.exec(
        "UPDATE ledger_period SET state = ?, closed_at = ?, closed_by_kind = ?, closed_by_id = ?, close_source_kinds = NULL, proof = ?, close_id = NULL, close_began_at = NULL WHERE month = ?",
        move.to,
        this.#clock.now(),
        input.actor.kind,
        input.actor.id,
        JSON.stringify(input.proof),
        month,
      );
      wrote();
      return done(this.#periodDetail(month));
    });
  }

  /**
   * One change of a month close (`begin_close`, `finish_close`): the books
   * are set up and have the month, and a closed month answers itself and
   * writes nothing. `run` gets an open or closing month and calls `wrote`
   * when it writes.
   */
  #closeChange(
    month: string,
    run: (
      books: LedgerBooks,
      state: "open" | "closing",
      wrote: () => void,
    ) => LedgerOutcome<LedgerPeriodDetail>,
  ): LedgerOutcome<LedgerPeriodDetail> {
    let changed = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        if (month < books.firstMonth)
          return refused("period_before_books", `${month} is before the books`);
        const state = this.#periodState(month);
        if (state === "closed") return done(this.#periodDetail(month));
        return run(books, state, () => {
          changed = true;
        });
      },
      () => changed,
    );
  }

  /**
   * Stops the close of a closing month (`stop_close`): it opens again and
   * takes each entry. The entries of the close that posted stay, and the
   * next close finds them by their sources. Only the attempt that holds the
   * month stops it. A repeat on an open month answers it and writes
   * nothing; a closed month never opens again.
   */
  stopClose(
    month: string,
    input: StopLedgerClose,
  ): LedgerOutcome<LedgerPeriodDetail> {
    let stopped = false;
    return this.#change(
      () => {
        const books = this.#books();
        if (books === undefined) return notSetUp();
        if (month < books.firstMonth)
          return refused("period_before_books", `${month} is before the books`);
        const state = this.#periodState(month);
        if (state === "open") return done(this.#periodDetail(month));
        const held =
          state === "closing"
            ? closeEndRefusal(this.#sql, month, input.closeId, "stop")
            : undefined;
        if (held !== undefined) return held;
        const move = machineTransition(
          LEDGER_PERIOD_MACHINE,
          state,
          "stop_close",
        );
        if (!move.allowed)
          return refused("period_closed", `${month} is closed`);
        this.#sql.exec(
          "UPDATE ledger_period SET state = ?, closed_at = NULL, closed_by_kind = NULL, closed_by_id = NULL, close_source_kinds = NULL, proof = NULL, close_id = NULL, close_began_at = NULL WHERE month = ?",
          move.to,
          month,
        );
        stopped = true;
        return done(this.#periodDetail(month));
      },
      () => stopped,
    );
  }

  /**
   * The state that `close` or `begin_close` moves an open month to: the
   * month has ended, and each month before it is closed. Else the refusal.
   */
  #closeMove(
    books: LedgerBooks,
    month: string,
    event: "close" | "begin_close",
  ): LedgerOutcome<"closed" | "closing"> {
    const open = monthsBetween(books.firstMonth, month)
      .slice(0, -1)
      .find((each) => this.#periodState(each) !== "closed");
    const move = machineTransition(
      LEDGER_PERIOD_MACHINE,
      this.#periodState(month),
      event,
      {
        month_ended: () => month < this.#today(books).slice(0, 7),
        earlier_months_closed: () => open === undefined,
      },
    );
    if (move.allowed) return done(move.to);
    return move.refusal.code === "invalid_transition"
      ? refused("period_not_open", `${month} is not open`)
      : move.refusal.guard === "month_ended"
        ? refused("period_not_ended", `${month} has not ended`)
        : refused("period_not_open", `Close ${open} first`);
  }

  /**
   * The first balance of a proof that differs from the books at the end of
   * `month`, or a books that do not balance, in words; else undefined.
   */
  #proofMismatch(month: string, proof: LedgerCloseProof): string | undefined {
    // The balance at the end of the month, or at the end of a day of it.
    const balance = (
      accountCode: string | null,
      sub: string | null,
      date?: string,
    ) =>
      sqlNumber(
        sqlRows(
          this.#sql,
          `SELECT COALESCE(SUM(CASE WHEN l.side = 'debit' THEN l.amount ELSE -l.amount END), 0) AS balance FROM ledger_line l${date === undefined ? " WHERE l.period <= ?" : " JOIN ledger_entry e ON e.entry_id = l.entry_id WHERE e.book_date <= ?"}${accountCode === null ? "" : " AND l.account_code = ?"}${sub === null ? "" : " AND l.sub_account_code = ?"}`,
          date ?? month,
          ...(accountCode === null ? [] : [accountCode]),
          ...(sub === null ? [] : [sub]),
        )[0]!,
        "balance",
      );
    for (const figure of proof.balances) {
      if (figure.date !== undefined && figure.date.slice(0, 7) !== month)
        return `The figure of ${figure.accountCode} is dated ${figure.date}, outside ${month}`;
      const books = balance(
        figure.accountCode,
        figure.subAccountCode,
        figure.date,
      );
      if (books !== figure.balance)
        return `${figure.accountCode}${figure.subAccountCode === null ? "" : `/${figure.subAccountCode}`} is ${books} in the books and ${figure.balance} in the proof (${figure.basis}${figure.date === undefined ? "" : ` on ${figure.date}`})`;
    }
    const total = balance(null, null);
    return total === 0
      ? undefined
      : `The debits and the credits to ${month} differ by ${total}`;
  }

  /** Whether a closing month takes an entry of this source kind. */
  #closeTakes(month: string, sourceKind: string): boolean {
    return (
      sourceKind === PERIOD_CLOSE_SOURCE ||
      this.#periodDetail(month).closeSourceKinds.includes(sourceKind)
    );
  }

  #periodDetail(month: string): LedgerPeriodDetail {
    const row = sqlRows(
      this.#sql,
      "SELECT * FROM ledger_period WHERE month = ?",
      month,
    )[0];
    return row === undefined
      ? {
          month,
          state: "open",
          closedAt: null,
          closedBy: null,
          closeSourceKinds: [],
          proof: null,
        }
      : periodDetail(row);
  }

  /**
   * Empties each temporary account of the pack at the close of `month`, in
   * the close's transaction: an entry on the last day of the month moves its
   * balance to the gain or the loss account (現金過不足 to 雑収入 or 雑損失).
   * An account that the chart lacks, or one with no balance, posts nothing.
   * The answer is the count of the entries that it posted.
   */
  #emptyTemporaryAccounts(
    books: LedgerBooks,
    month: string,
    actor: LedgerActor,
    digest: string,
  ): LedgerOutcome<number> {
    let count = 0;
    const codes = new Set(this.#accounts().map((account) => account.code));
    for (const temporary of ledgerPack(books.pack).temporaryAccounts) {
      if (
        !codes.has(temporary.code) ||
        !codes.has(temporary.gainCode) ||
        !codes.has(temporary.lossCode)
      )
        continue;
      const debitBalance = sqlNumber(
        sqlRows(
          this.#sql,
          "SELECT COALESCE(SUM(CASE WHEN side = 'debit' THEN amount ELSE -amount END), 0) AS balance FROM ledger_line WHERE account_code = ? AND period <= ?",
          temporary.code,
          month,
        )[0]!,
        "balance",
      );
      if (debitBalance === 0) continue;
      const amount = Math.abs(debitBalance);
      const line = (accountCode: string, side: "debit" | "credit") => ({
        accountCode,
        side,
        amount,
        taxCategory: temporary.taxCategory,
      });
      const lines =
        debitBalance > 0
          ? [line(temporary.lossCode, "debit"), line(temporary.code, "credit")]
          : [line(temporary.code, "debit"), line(temporary.gainCode, "credit")];
      // A month emptied before (`empty_temporary_accounts`) posts under the
      // next turn of the source: a source keeps one first entry.
      const turns = sourceTurns(
        this.#sql,
        PERIOD_CLOSE_SOURCE,
        `${month}.${temporary.code}`,
      ).length;
      const sourceId =
        turns === 0
          ? `${month}.${temporary.code}`
          : `${month}.${temporary.code}.${turns + 1}`;
      const posted = this.#post(
        {
          bookDate: ledgerLastDay(month),
          source: { kind: PERIOD_CLOSE_SOURCE, id: sourceId },
          memo: temporary.memo,
          actor,
          lines,
        },
        this.#clock.newId("ent"),
        { digest },
      );
      if (!posted.ok) return posted;
      count += 1;
    }
    return done(count);
  }

  books(): LedgerBooks | undefined {
    return this.#books();
  }

  /**
   * The scanner rule of the books' pack with its time zone and the first day
   * of the office rule, or null.
   */
  scannerRule(): LocalScannerRule | null {
    const books = this.#books();
    if (books === undefined) return null;
    const pack = ledgerPack(books.pack);
    return pack.scannerRule === null
      ? null
      : {
          ...pack.scannerRule,
          timeZone: pack.timeZone,
          cycleFrom: this.#officeRule(pack.timeZone)?.fromDate ?? null,
        };
  }

  /**
   * The office rule of the books: the day that its first version arrived,
   * on the clock of the books, and its last version. A document never
   * changes, so the first day never moves.
   */
  #officeRule(
    timeZone: string,
  ): Readonly<{ fromDate: string; documentId: string }> | null {
    const versions = sqlRows(
      this.#sql,
      "SELECT document_id, received_at FROM ledger_document WHERE kind = 'office_rule' ORDER BY received_at, document_id",
    );
    const first = versions[0];
    const last = versions.at(-1);
    return first === undefined || last === undefined
      ? null
      : {
          fromDate: ledgerLocalDate(sqlText(first, "received_at"), timeZone),
          documentId: sqlText(last, "document_id"),
        };
  }

  /** Today on the clock of the books' time zone, as YYYY-MM-DD. */
  #today(books: LedgerBooks): string {
    return ledgerLocalDate(this.#clock.now(), ledgerPack(books.pack).timeZone);
  }

  accounts(): LedgerAccount[] {
    return this.#accounts();
  }

  /** Each entry of a month in book order, with its number (`seq`), for the month pack. */
  monthEntries(month: string): (LedgerEntry & Readonly<{ seq: number }>)[] {
    return sqlRows(
      this.#sql,
      `${ENTRY_SELECT} WHERE e.period = ? ORDER BY e.book_date, e.seq`,
      month,
    ).map((row) => ({ ...this.#hydrate(row), seq: sqlNumber(row, "seq") }));
  }

  /** The number (`seq`) of each entry of the list, by its id. */
  entryNumbers(entryIds: readonly string[]): ReadonlyMap<string, number> {
    const numbers = new Map<string, number>();
    // Few bindings in one query: SQLite of a Durable Object takes 100.
    for (let start = 0; start < entryIds.length; start += 90) {
      const part = entryIds.slice(start, start + 90);
      for (const row of sqlRows(
        this.#sql,
        `SELECT entry_id, seq FROM ledger_entry WHERE entry_id IN (${part.map(() => "?").join(", ")})`,
        ...part,
      ))
        numbers.set(sqlText(row, "entry_id"), sqlNumber(row, "seq"));
    }
    return numbers;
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

  /**
   * The one post function. A repeat of the request that posted the first
   * entry of a source, or the replacement of an entry, answers that entry,
   * also when it was reversed since; a different request under the same key
   * is refused.
   */
  #post(
    input: PostLedgerEntry,
    entryId: string,
    request: Readonly<{ digest: string; key?: string; reverses?: string }>,
  ): LedgerOutcome<LedgerEntry> {
    const reversesEntryId = request.reverses;
    const repeated = this.#repeatOf(input, request.digest, reversesEntryId);
    if (repeated !== undefined) return repeated;
    const books = this.#books()!;
    const period = input.bookDate.slice(0, 7);
    if (!validDate(input.bookDate))
      return refused("request_invalid", `${input.bookDate} is not a date`);
    if (period < books.firstMonth)
      return refused("period_before_books", `${period} is before the books`);
    const state = this.#periodState(period);
    if (state === "closed")
      return refused("period_closed", `${period} is closed`);
    if (state === "closing" && !this.#closeTakes(period, input.source.kind))
      return refused(
        "period_closing",
        `${period} is closing: it takes only the entries of its close`,
      );
    const lines = this.#lines(ledgerPack(books.pack), input.lines);
    if (!lines.ok) return lines;
    const replaces = input.replacesEntryId;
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
      "INSERT INTO ledger_entry (entry_id, seq, book_date, period, source_kind, source_id, memo, counterparty, registration_number, actor_kind, actor_id, confirmer_kind, confirmer_id, reverses_entry_id, replaces_entry_id, request_key, request_digest, posted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      entryId,
      seq,
      input.bookDate,
      period,
      input.source.kind,
      input.source.id,
      input.memo,
      input.counterparty ?? "",
      input.registrationNumber ?? null,
      input.actor.kind,
      input.actor.id,
      input.confirmer?.kind ?? null,
      input.confirmer?.id ?? null,
      reversesEntryId ?? null,
      replaces ?? null,
      request.key ?? null,
      request.digest,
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

  /**
   * The answer to a repeat: the first entry of the source or the replacement
   * of the entry, when the same request posted it, else the refusal of a
   * different request under the same key. Undefined when the key is free.
   */
  #repeatOf(
    input: PostLedgerEntry,
    digest: string,
    reversesEntryId: string | undefined,
  ): LedgerOutcome<LedgerEntry> | undefined {
    if (reversesEntryId !== undefined) return undefined;
    const replaces = input.replacesEntryId;
    const first = sqlRows(
      this.#sql,
      replaces === undefined
        ? "SELECT entry_id, request_digest FROM ledger_entry WHERE source_kind = ? AND source_id = ? AND reverses_entry_id IS NULL AND replaces_entry_id IS NULL"
        : "SELECT entry_id, request_digest FROM ledger_entry WHERE replaces_entry_id = ?",
      ...(replaces === undefined
        ? [input.source.kind, input.source.id]
        : [replaces]),
    )[0];
    if (first === undefined) return undefined;
    const firstId = sqlText(first, "entry_id");
    if (sqlText(first, "request_digest") === digest)
      return done(this.readEntry(firstId)!);
    return replaces === undefined
      ? refused(
          "source_conflict",
          `The source has the entry ${firstId} of a different request`,
        )
      : refused(
          "entry_already_replaced",
          `Entry ${replaces} is replaced by ${firstId}`,
        );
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
      ...optionalMonth(sqlOptionalText(row, "business_start_month")),
      currency: sqlText(row, "currency") as LedgerBooks["currency"],
      taxMethod: sqlText(row, "tax_method") as LedgerBooks["taxMethod"],
      pack: sqlText(row, "pack") as LedgerPack,
      packVersion: sqlNumber(row, "pack_version"),
      retainedEarningsAccountCode: sqlText(
        row,
        "retained_earnings_account_code",
      ),
      openingEntryId: this.#liveOpening(),
      setUpAt: sqlText(row, "set_up_at"),
    };
  }

  /** The live opening entry, by its source: none while a reversed one waits. */
  #liveOpening(): string | null {
    const row = sqlRows(
      this.#sql,
      "SELECT e.entry_id FROM ledger_entry e WHERE e.source_kind = 'opening' AND e.source_id = 'opening' AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id) ORDER BY e.seq DESC LIMIT 1",
    )[0];
    return row === undefined ? null : sqlText(row, "entry_id");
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
    const documentIds = sqlRows(
      this.#sql,
      "SELECT document_id FROM ledger_entry_document WHERE entry_id = ? ORDER BY linked_at, document_id",
      entryId,
    ).map((link) => sqlText(link, "document_id"));
    return {
      ...entryFacts(this.#sql, row),
      reversedByEntryId: sqlOptionalText(row, "reversed_by_entry_id"),
      replacedByEntryId: sqlOptionalText(row, "replaced_by_entry_id"),
      documentIds,
    };
  }
}

/** The registration number of a post input, when there is one. */
function registration(
  value: string | null | undefined,
): Readonly<{ registrationNumber?: string }> {
  return value == null ? {} : { registrationNumber: value };
}

/** The stored facts of an entry row with its lines: the read and the export share them. */
export function entryFacts(sql: SqlStorage, row: SqlRow) {
  const entryId = sqlText(row, "entry_id");
  return {
    entryId,
    bookDate: sqlText(row, "book_date"),
    period: sqlText(row, "period"),
    source: {
      kind: sqlText(row, "source_kind"),
      id: sqlText(row, "source_id"),
    },
    memo: sqlText(row, "memo"),
    counterparty: sqlText(row, "counterparty"),
    registrationNumber: sqlOptionalText(row, "registration_number"),
    actor: sqlActor(row, "actor")!,
    confirmer: sqlActor(row, "confirmer"),
    reversesEntryId: sqlOptionalText(row, "reverses_entry_id"),
    replacesEntryId: sqlOptionalText(row, "replaces_entry_id"),
    postedAt: sqlText(row, "posted_at"),
    lines: entryLines(sql, entryId),
  };
}

/** The lines of one entry, in their order. */
function entryLines(sql: SqlStorage, entryId: string): LedgerLine[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_line WHERE entry_id = ? ORDER BY line_no",
    entryId,
  ).map((line) => ({
    lineNo: sqlNumber(line, "line_no"),
    accountCode: sqlText(line, "account_code"),
    subAccountCode: sqlOptionalText(line, "sub_account_code"),
    side: sqlText(line, "side") === "credit" ? "credit" : "debit",
    amount: sqlNumber(line, "amount"),
    taxCategory: sqlText(line, "tax_category"),
    taxAmount: sqlNumber(line, "tax_amount"),
    invoiceState: sqlOptionalText(line, "invoice_state"),
    memo: sqlText(line, "memo"),
  }));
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

/**
 * The statements of a pack with no layout: one line for each kind of
 * account, and the profit of the year in the equity line.
 */
const KIND_STATEMENTS: LedgerStatementLayout = {
  balanceSheet: [
    {
      kind: "accounts",
      code: "assets",
      nameJa: "資産",
      nameEn: "Assets",
      depth: 0,
      side: "debit",
      accounts: [],
      rest: "asset",
    },
    {
      kind: "accounts",
      code: "liabilities",
      nameJa: "負債",
      nameEn: "Liabilities",
      depth: 0,
      side: "credit",
      accounts: [],
      rest: "liability",
    },
    {
      kind: "accounts",
      code: "equity",
      nameJa: "純資産",
      nameEn: "Equity",
      depth: 0,
      side: "credit",
      accounts: [],
      rest: "equity",
      netIncome: true,
    },
    {
      kind: "total",
      code: "liabilities_and_equity",
      nameJa: "負債純資産合計",
      nameEn: "Liabilities and equity",
      depth: 0,
      plus: ["liabilities", "equity"],
    },
  ],
  incomeStatement: [
    {
      kind: "accounts",
      code: "revenue",
      nameJa: "収益",
      nameEn: "Revenue",
      depth: 0,
      side: "credit",
      accounts: [],
      rest: "revenue",
    },
    {
      kind: "accounts",
      code: "expenses",
      nameJa: "費用",
      nameEn: "Expenses",
      depth: 0,
      side: "debit",
      accounts: [],
      rest: "expense",
    },
    {
      kind: "total",
      code: "net_income",
      nameJa: "当期純利益",
      nameEn: "Net income",
      depth: 0,
      plus: ["revenue"],
      minus: ["expenses"],
    },
  ],
  netIncomeLine: "net_income",
  totalAssetsLine: "assets",
};

/** The source kind of the entries that the engine's own close posts. */
const PERIOD_CLOSE_SOURCE = "period_close";

/** The month that the business began, only when the books have one. */
function optionalMonth(
  value: string | null,
): Pick<LedgerBooks, "businessStartMonth"> {
  return value === null ? {} : { businessStartMonth: value };
}

/** A row of `ledger_period` with its close and its proof. */
export function periodDetail(row: SqlRow): LedgerPeriodDetail {
  const kinds = sqlOptionalText(row, "close_source_kinds");
  const proof = sqlOptionalText(row, "proof");
  return {
    month: sqlText(row, "month"),
    state: periodState(sqlText(row, "state")),
    closedAt: sqlOptionalText(row, "closed_at"),
    closedBy: sqlActor(row, "closed_by"),
    closeSourceKinds: kinds === null ? [] : (JSON.parse(kinds) as string[]),
    proof: proof === null ? null : (JSON.parse(proof) as LedgerCloseProof),
  };
}

export function periodState(value: string): "open" | "closing" | "closed" {
  return value === "closed"
    ? "closed"
    : value === "closing"
      ? "closing"
      : "open";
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
  for (
    let month = first, guard = 0;
    month <= last && guard < 1200;
    month = ledgerNextMonth(month), guard += 1
  )
    months.push(month);
  return months;
}

/**
 * Counts one change of live books in their revision, inside the change's
 * transaction. An export reads it to learn that the books changed.
 */
export function countChange(sql: SqlStorage): void {
  sql.exec("UPDATE ledger_life SET revision = revision + 1");
}

/** The count of the changes of the books. */
export function booksRevision(sql: SqlStorage): number {
  return sqlNumber(
    sqlRows(sql, "SELECT revision FROM ledger_life")[0]!,
    "revision",
  );
}
