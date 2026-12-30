# The ledger engine — API spec

Plan 110 phase 1. The Worker `pantry-ledger` keeps double-entry books. It knows an account,
an entry, a line, a period and a document. It knows no shop, no order and no bakery. Pantry
is one app that uses it, through `@kiji-kinetics/ledger-contracts`,
`@kiji-kinetics/ledger-client` and the service binding `LEDGER`.
`pnpm lint:runtime-boundary` keeps the engine free of Pantry packages, and
`pnpm lint:ledger-spec` keeps the route table below equal to
`packages/ledger-contracts/src/routes.ts`.

## 1. The books object

- One SQLite Durable Object (`LedgerBooksDO`) holds one set of books and is its only writer.
  The Worker sends each request to the object of the books id in its path.
- The object has no alarm and no timer. Its constructor writes nothing, and a request to
  books that do not exist writes nothing. The tables exist only after `provision_books`.
- The object never waits on a slow outside service: an open request is billed time. Its only
  outside calls are R2, for a document and for the erase. A push to an accounting provider
  runs in the app's Worker.
- The tables: `ledger_life`, `ledger_schema`, `ledger_installation`, `ledger_books`, `ledger_account`,
  `ledger_sub_account`, `ledger_entry`, `ledger_line`, `ledger_period`, `ledger_document` and
  `ledger_entry_document` (`src/schema.ts`), with `ledger_draft`, `ledger_clearing`,
  `ledger_fixed_entry`, `ledger_fixed_entry_schedule`, `ledger_fixed_asset` and
  `ledger_year` of the migration steps. The SQLite
  of a Durable Object enforces no foreign key, so the post function checks each reference.
- A trigger refuses each `UPDATE` and each `DELETE` of `ledger_entry`, `ledger_line`,
  `ledger_document` and `ledger_entry_document` with `ledger_row_immutable`. Only
  `erase_books` removes a posted row: it deletes the whole storage of the object.
- Three partial unique indexes: one first entry for each source (an entry that reverses
  nothing and replaces nothing), one reversal for each entry, one replacement for each
  entry. They are a second guard: the post function refuses each case first (section 4).
- Triggers refuse a change of the code, the kind or the normal side of an account under a
  posted line, and its removal, with `account_has_lines`. The same applies to the code and
  the account of a sub-account. A rename stays possible.

**Three kinds of state.** A fact has no state column: the rows that name it give its status
(an entry, section 4). Work in progress is a machine in the shape of
`@kiji-kinetics/std/state-machine`, with one owner module that writes its state column (the
life of the books, `src/books-life.machine.ts`; the month, `src/period.machine.ts`; a draft,
`src/draft.machine.ts`; a fixed entry, `src/fixed-entry.machine.ts`; a fixed asset,
`src/fixed-asset.machine.ts`; a business year, `src/year.machine.ts`). A state
across systems is derived by one read each time, and no row stores it.

**Safety under asynchrony.**

- One transaction for each transition, with no await between the check and the write. Each
  change checks the life of the books as the first step of its own transaction, after the
  body is read.
- Outside I/O splits a transition in two: an intent state, the I/O, then the end state (the
  erase, section 7). `add_document` is the pattern with no intent state: put the file, then
  insert the row with a second check; when that check refuses, the file goes again.
- Each command has a key. A repeat of the same request answers the first result; a different
  request under the key is refused. The request digest is a SHA-256 over the canonical JSON of
  the parsed body.

| Command                    | Key                                                   | A repeat                       | A different request         |
| -------------------------- | ----------------------------------------------------- | ------------------------------ | --------------------------- |
| `provision_books`          | the books id and the app                              | the same books                 | `books_already_provisioned` |
| `set_up_books`             | the books, with the digest of the request             | the books state                | `books_already_set_up`      |
| `post_entry`               | the source, with the digest (`request_digest`)        | the first entry                | `source_conflict`           |
| a replacement              | the replaced entry, with the digest                   | the replacement                | `entry_already_replaced`    |
| `reverse_entry`            | the `requestKey` of the caller, with the digest       | the reversal                   | `entry_already_reversed`    |
| `correct_entry`            | the `requestKey` of the caller, with the digest       | the replacement                | `entry_already_reversed`    |
| `close_period`             | the month                                             | the months                     | none                        |
| `begin_close`              | the month, with the `closeId` of the attempt          | the closing or closed month    | `close_running`             |
| `finish_close`             | the month, with the `closeId` of the attempt          | the closed month               | `close_running`             |
| `stop_close`               | the month, with the `closeId` of the attempt          | the open month                 | `period_closed`             |
| `empty_temporary_accounts` | the month, with no balance left                       | the closing month              | none                        |
| `add_account`              | the code, with its names and its kind                 | the books state                | `account_exists`            |
| `add_sub_account`          | the account and the code, with its names and its role | the books state                | `sub_account_exists`        |
| `link_document`            | the entry and the document                            | the entry                      | none                        |
| `create_draft`             | the source, with the digest                           | the first draft                | `draft_exists`              |
| `confirm_draft`            | the draft, with the digest of the posted entry        | the posted draft               | `draft_not_waiting`         |
| `link_clearing`            | the `requestKey` of the caller, with the digest       | the links of the first call    | `clearing_key_conflict`     |
| `add_fixed_entry`          | the `requestKey` of the caller, with the digest       | the first fixed entry          | `fixed_entry_key_conflict`  |
| `end_fixed_entry`          | the fixed entry, with its end month                   | the ended fixed entry          | `fixed_entry_ended`         |
| `post_fixed_entries`       | each fixed entry of the month (its source)            | the first entries              | none                        |
| `add_fixed_asset`          | the `requestKey` of the caller, with the digest       | the first fixed asset          | `fixed_asset_key_conflict`  |
| `retire_fixed_asset`       | the fixed asset, with its date                        | the retired fixed asset        | `fixed_asset_retired`       |
| `post_depreciation`        | each fixed asset of the year (its source)             | the first entries              | none                        |
| `close_year`               | the business year                                     | the closed year                | none                        |
| `revise_draft`             | the draft and the version that its maker saw          | none: the version moves on     | `decision_stale`            |
| `dismiss_draft`            | the draft, with the reason                            | the dismissed draft            | `draft_not_waiting`         |
| `add_document`             | the SHA-256 of the file                               | the first document             | none                        |
| `erase_books`              | the books id                                          | goes on, then the first result | none                        |

- No state ends only by time. Each state names who moves it on: a person, a repeat of the
  command (`repeat` in the machine shape), a queue retry or the next request.
- Arrival order means nothing: an app may send a command more than one time, in any order,
  after its month closed and after the erase.

**Migrations** (`src/migrations.ts`).

- `ledger_schema` holds the version of the tables. New books get the baseline of
  `schema.ts` and then each step. Older books run their missing steps on their first call
  after a release.
- The steps run in the order of their versions, each in one transaction with its new
  version. A step that fails leaves the books at the version before it, and the call fails.
- A call on current books reads the version and writes nothing.
- A step only adds: a table, a column with a default, an index, a trigger. So an older
  Worker still reads newer books.
- The one way to fill a new column of an immutable table is the `backfill` of a step. It
  drops the triggers of that table, runs one statement and makes them again, inside the
  transaction of the step. No other code drops a trigger.
- The steps: 2 `drafts`, 3 `receipts` (the counterparty, the pixel count), 4 `revision`,
  5 `registration` (the registration number), 6 `open_items`: the append-only table
  `ledger_clearing` with the immutable triggers (section 6B), and
  `ledger_document.replaces_document_id` with a partial unique index (section 6), 7
  `fixed_entries`: the tables `ledger_fixed_entry` and `ledger_fixed_entry_schedule` with
  their triggers (section 6C), 8 `month_close`: the nullable columns
  `ledger_period.close_source_kinds` and `ledger_period.proof` (section 5), 9
  `statements`: the tables `ledger_statement_account`, `ledger_statement_line` (a unique
  index keeps each line once), `ledger_statement_import` and `ledger_statement_match`, with
  their triggers (section 6D), 10 `year_end`: the table `ledger_fixed_asset` with its
  triggers (section 6E) and the append-only table `ledger_year` (section 5A), 11
  `business_start`: the nullable columns `ledger_books.business_start_month` (section 5A)
  and `ledger_fixed_asset.opening_revised_base` with a trigger that keeps it (section 6E), 12
  `close_owner`: the nullable columns `ledger_period.close_id` and
  `ledger_period.close_began_at` (section 5).

## 2. Access

- The operator token (`LEDGER_SERVICE_TOKEN`) opens every route of all books.
- An app installation token opens the routes of its scopes on its own books only. The
  token is `ula_<installation id>_<signature>`: an HMAC-SHA256 with the operator token as
  key over `ledger.app-token.v1`, the app id, the books id and the app's external reference
  (`ledgerAppInstallationToken`). The installation lives in the books' own SQLite, so
  another object never finds it. An app computes its token again and stores none. When the
  operator token changes, each app token changes with it.
- `provision_books` installs the app with the scopes `books:read` and `books:write`. A
  second provision with the same app and reference answers the same books; a different
  reference is refused with `books_already_provisioned`.
- A refusal is `{ code, message }`. `unauthorized` (401) is a token that opens nothing
  here; `forbidden` (403) is an app token on an operator route.

## 3. The setup and the chart

- `set_up_books` runs one time. It names the form (`company` or `sole_proprietor`), the
  first month of the business year, the first month of the books, the currency, the tax
  method (`standard`, `simplified`, `exempt`) and the pack. In one transaction it adds the
  chart and posts the opening entry (`開始残高`, source `opening`/`opening`) on the first day
  of the first month. Without a balanced opening entry the setup fails and nothing stays.
- Each change runs in one transaction, and a refusal rolls the whole change back. So a
  refused setup keeps no account and no books row, and a second setup can follow.
- The life of the books (`src/books-life.machine.ts`): `provision_books` makes them in
  `provisioned`, and `set_up_books` moves them to `set_up` in the transaction of the opening
  entry. A repeat of the same setup answers the books.
- `openingEntryId` is the live opening entry, read by its source (`opening`/`opening`); it is
  null while a reversed opening waits for its replacement. No column stores it.
- The books name one equity account for the profit of earlier business years
  (`retainedEarningsAccountCode`). The `jp` pack names `retained_earnings` (繰越利益剰余金)
  for a company and `owner_capital` (元入金) for a sole proprietor. A `plain` pack names its
  own in the setup.
- `read_books` gives the pack's tax categories, invoice states and time zone with the
  chart, so an app reads today on the clock of the books (`ledgerLocalDate` of the
  contract, which the engine uses too). It also gives `officeRule`: null, or the first
  day of the books' office rule and its version now (section 6).
- A pack holds the data of one country (`src/packs`). The chart templates of `jp` are
  in the contract (`jpChartTemplate` of `ledger-contracts`), because an app posts to their
  account codes. `jp` has the chart templates of a
  company and of a sole proprietor, the sub-accounts of the cash places (`drawer` レジ,
  `safe` 金庫) and of the sales channels, 13 tax categories and 4 invoice states with the
  dates of 経過措置. The invoice states are in the contract too (`JP_INVOICE_STATES`), so
  that an app reads the same dates. `plain` has one category (`none`); the app gives its
  own chart.
- A pack has a version, and the books keep the version of their setup (`packVersion`). A
  pack only adds a tax category or an invoice state. It never renames, removes or changes
  the group or the rate of one, so each posted line reads as it was posted.
  `pnpm lint:ledger-spec` compares each pack with `src/packs/published.json`.
- `add_account` and `rename_account` change the chart. No route removes an account or
  changes its code, kind or side; the triggers of section 1 keep an account with lines. `add_sub_account` adds a 補助科目, such as a bank account, a
  card or a supplier.

## 4. Entries

- `post_entry` posts one entry. Each amount is a positive integer in the minor unit of the
  books currency, with tax. A line takes the tax category of its sub-account or its account
  when it names none, and the tax amount `floor(amount × rate / (100 + rate))` when it gives
  none. An invoice state goes only on a purchase line.
- Refusals: `entry_unbalanced` (debits and credits differ, or one side is empty),
  `account_unknown`, `sub_account_unknown`, `tax_category_unknown`,
  `invoice_state_invalid`, `entry_line_invalid`, `period_before_books`, `period_closed`, `period_closing`,
  `source_already_posted` (a second first entry of a source), `document_not_found`.
- The refusals of a draft (section 6A): `draft_not_found`, `draft_exists`,
  `draft_not_waiting`, `decision_stale`.
- The status of an entry is `ledgerEntryStatus` of the contract: `reversal` when it reverses
  another entry, `replaced` when a replacement names it, `reversed` when only a reversal
  names it, else `live`. Each entry carries `reversedByEntryId` and `replacedByEntryId`; no
  row stores the status.
- `reverse_entry` posts a new entry with each line on the other side and the same source.
  It names the entry that it reverses, and it stores the `requestKey` of the caller: the card
  or the form of a person. Its book date is the given date, else the date of the entry while
  that month is open, or closing with a close that posts the source of the entry (a
  correction of the close itself), else today. Only a live entry can be reversed: a reversal gets
  `entry_is_reversal`, and a reversed or replaced entry `entry_already_reversed`, unless the
  request is a repeat of the one that reversed it.
- `correct_entry` is the reversal of an entry and the entry that replaces it, in one
  transaction: a refusal of the replacement (a closed month, unbalanced lines) leaves the
  entry live. The replacement keeps the source, the counterparty (unless given) and the
  documents of the entry, with the given documents too. A repeat answers the replacement.
- A correction posts with `replacesEntryId`. Only a reversed entry can be replaced: a live
  entry gets `entry_not_reversed`, a reversal `entry_is_reversal`, a replaced entry
  `entry_already_replaced`, and a different source `replacement_source_mismatch`. A
  replacement is a live entry, so it can be reversed and replaced in its turn.
- Each entry names its actor (a person, an agent or the app) and its confirmer, and its
  `counterparty`: the supplier, the shop or the person on the other side, or "" (step 3 of
  the migrations). A reversal keeps the counterparty of its entry.
- An entry can carry `registrationNumber`: the tax registration number of the
  counterparty as its document prints it (a T-number in Japan), or null (step 5). The
  engine checks only letters, digits and `-`, at most 32; the app checks a country's
  form. A reversal keeps it, and a correction keeps it unless it gives another, or null to
  clear a misread number.
- `list_entries` gives at most 500 entries in book order, and `nextCursor` for the next
  page (the query `cursor`), or null after the last page. The queries `month`,
  `accountCode`, `sourceKind`, `sourceId`, `counterparty` (exact) and
  `registrationNumber` (exact) narrow it, together.

## 5. Periods and reports

- A month is the machine `ledger_period` (`src/period.machine.ts`). A month with no row is
  `open`. `close_period` sends `close`: the month must have ended (`period_not_ended`), and
  each month before it must be closed (`period_not_open`). `closed` is terminal; a later
  change goes to an open month.
- The month close of Plan 110 phase 7 is a lock. `begin_close` (open → closing) has the
  guards of `close` and keeps the source kinds that the app names (`sourceKinds`): a
  closing month takes only an entry of those kinds or of the engine's own `period_close`,
  and refuses each other entry with `period_closing`. A draft can still wait in it.
  `finish_close` (closing → closed) has the guard `balance_proved`: each balance of the
  proof (`accountCode`, `subAccountCode` or null for the whole account, `balance` signed
  on the debit side at the end of the month, `basis`, and an optional `date` in the month
  for a balance at the end of that day, such as a card on its closing day; a date outside
  the month is a mismatch) equals the books, and the debits and
  the credits to the month end are equal; else `close_proof_mismatch` names the first
  figure that differs and nothing changes. In the same transaction the temporary accounts
  empty, as with `close`, and the month keeps the proof with its `checks` (each `ok` or
  `todo`). `stop_close` (closing → open) has no guard: the entries of the close that
  posted stay, and the next close finds them by their sources. `finish_close` or
  `stop_close` on a month that is not closing answers `period_not_closing`; a stop of a
  closed month answers `period_closed`. A repeat of `begin_close` on a closed month, of
  `finish_close` on a closed month and of `stop_close` on an open month answers the month
  and writes nothing.
- The owner of a close (`src/close-owner.ts`). Each call of a close carries the key of
  its attempt (`closeId`), and a closing month holds the key of the attempt that began it
  and the time of its begin (`close_id`, `close_began_at`; neither is in the month's
  read or the export). A repeat of `begin_close` with the key answers the closing month
  and writes nothing; another key is refused with `close_running` (409), unless the
  attempt began more than three minutes ago or the month holds no key (a close from before
  this rule): then the new attempt takes the month over. `finish_close` and `stop_close`
  with another key are refused with `close_running`. A closing month whose attempt is
  stale (or holds no key) no longer refuses the other entries: a post of another kind,
  also a reversal or a confirmed draft, stops the close in its own transaction and posts,
  so an attempt whose Worker stopped blocks the month for three minutes at most. The
  stale attempt's later finish or stop answers as for an open month. `finish_close` is refused with
  `close_rows_waiting` (409) while a draft of the month waits, in its transaction: a
  draft can start while the month is closing, and it blocks the finish.
- `close` (phase 1) stays for an app that runs no checks: it closes an open month at once.
  Pantry closes its months with `begin_close` and `finish_close`.
- `read_period` answers one month: its state, `closedAt`, `closedBy`, the source kinds of
  a closing month, the proof of a closed month, and `balances`, each account and
  sub-account with a balance at the end of the month, signed on the debit side.
- Today and the end of a month are dates on the clock of the pack's time zone (`Asia/Tokyo`
  for `jp`, UTC for `plain`), not of UTC. A month ends at midnight of the shop.
- `close_period` and `finish_close` empty each temporary account of the pack in their transaction: an entry
  on the last day of the month (source `period_close`) moves a debit balance to the loss
  account and a credit balance to the gain account. For `jp`: 現金過不足 to 雑損失 or 雑収入.
  `empty_temporary_accounts` does the same in a closing month before the finish
  (`period_not_closing` otherwise), so that the entries of the close after it see the gain
  or the loss: Pantry calls it before the taxes of the year in the close of the last month
  of a business year. The finish then empties what came after; a second emptying of a month
  posts under the next turn of its source (`<month>.<code>.2`), because a source keeps one
  first entry. A repeat finds no balance and writes nothing.
- `list_periods` ends at the month of today, or at a later month with an entry.
- `read_trial_balance` is the 残高試算表 of one month: for each account with a balance or a
  line, the balance before the month, the debits and the credits of the month and the
  balance after it. A balance is signed on the normal side of its account. An account of
  revenue or expense starts each business year at zero, and the profit of the earlier
  business years opens in the retained earnings account of the books. The pack names the
  equity accounts of a form that close the same way: for a `jp` sole proprietor, 事業主借
  and 事業主貸 open at zero and their balance opens in 元入金. No entry moves them, so the
  balances agree in each year with no year-end entry.
- `read_account_ledger` is the 総勘定元帳 of one account in one month, with a running balance
  and the other accounts of each entry. With `?subAccountCode=<code>` it is the 補助元帳 of
  that sub-account: only its lines, and a balance before the month and a running balance of
  its own. The answer has the same shape; an unknown sub-account has no lines.
- `export_books` gives the whole books in pages. It writes nothing; a read token can call
  it. The first page has the head: the books, the chart and the months. Then come the
  entries in the order of `seq`, with their lines and their document links as stored (no
  derived field), then the document rows in the order of their id, at most 500 on a page.
  The last page has the counts and the export digest: a SHA-256 chain, `h₀ =
sha256("<schema>\n" +` the canonical JSON of the head`)` and `hᵢ = sha256(hᵢ₋₁ +
"\n" +` the canonical JSON of entry or document `i`). The cursor
  `<phase>.<after>.<revision>.<hash>` carries the chain, so the digest does not depend on the
  page size. Each change of the books counts in `ledger_life.revision`; a call that writes
  no row (SQLite `total_changes()` does not move), such as a repeat that answers its first
  result, does not count and writes nothing. A page whose
  revision differs from the first page's answers `export_stale`, and the export starts
  again. A new entry, link, clearing link, document or month changes the digest. The
  prefix is `ledger.export.v4` since step 6: each entry carries `clearings`, the clearing
  links whose clearing line is one of its lines (section 6B), and each document carries
  `replacesDocumentId`, so the digest of the same books differs from a `v3` digest. `v3`
  came with `registrationNumber` (step 5). The schema is `ledger.export.v5` since step 7:
  the head also carries `fixedEntries`, each fixed entry in the order of its `seq` with its
  schedule, its state and its key (section 6C). The schema is `ledger.export.v6` since step
  8: each month of the head carries `closeSourceKinds` and `proof`, as `read_period` gives
  them without the balances. The schema is `ledger.export.v7` since step 9: the head also
  carries `statementAccounts` and `statementImports`, and after the documents come the
  statement lines (`statementLines`) in the order of their `seq`, each with each of its
  matches, live or not (section 6D); the chain goes on over them, and the end counts
  `statementLineCount`. The cursor phase is `e` (entries), `d` (documents) or `s`
  (statement lines). The schema is `ledger.export.v8` since step 10: the head also
  carries `fixedAssets`, each fixed asset in the order of its `seq`, and `years`, each
  closed business year with its proof. A reader replays the digest from the pages
  with this rule alone; the import (Plan 110, later) ends when its digest equals the export
  digest.
- `read_month_pack` gives the ledger part of the pack of one month (Plan 110 phase 4). It
  writes nothing; a read token can call it, for each month, open or closed. It answers the
  state of the month, the language and the time zone of the pack, the counts and the debit
  and credit totals of the month's lines, three CSV files and the list of the month's
  documents:
  - `journal.csv`: one row for each line of each entry of the month, in book order (the
    date, then `seq`). The rows of one entry share its number (`seq`). The columns: the
    entry number, the date, the line, the account code and name, the sub-account, the
    debit, the credit, the tax category, the tax, the invoice state, the counterparty, the
    registration number, the memo (the line's, else the entry's), the status of the entry
    (`ledgerEntryStatus`), the numbers of the entries that it reverses and replaces, the
    source and the entry id. A reversal and the entry that it reverses are both rows, so
    the totals equal the debit and credit totals of the trial balance.
  - `trial-balance.csv`: the rows of `read_trial_balance`, with the name and the kind of
    each account, and a total row.
  - `documents.csv`: each document of the month: each document that an entry of the month
    names, and each document with no entry that arrived in the month on the clock of the
    books. A row has the date, the counterparty, the registration number and the debit
    total of the live entry that it proves (the last one linked; after a correction, the
    corrected entry), the entry numbers of each entry of the month that names it, the
    kind, the path in the pack, the
    original file name, the SHA-256, the size, the arrival and the mark.
  - The names and the headers are in the language of the pack (`ja` for `jp`, `en` for
    `plain`). Amounts are whole numbers in the minor unit of the books currency. The CSV
    module (`@kiji-kinetics/std/csv`) writes UTF-8 with a byte order mark and CRLF, and a
    text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a
    leading apostrophe, so that a spreadsheet runs no formula.
  - A document's path is `documents/<date of arrival>-<first 16 of the SHA-256>.<ext>`.
    The app reads its bytes from `read_document_file` and builds the ZIP file.

## 5A. Business years and statements

Step 10 (Plan 113 phase 2). A business year is twelve months from the start month of the
books (`businessYearStartMonth`). Its id is its first month on that calendar (`2026-04`).
When the books start inside a year, `firstMonth` of that year is the first month of the
books. `months` counts the months of the business in the year: from the month that the
business began (`businessStartMonth` of the setup, step 11) when it is inside the year,
else from the start of the year, to its last month. With no `businessStartMonth`, the
business began with the books, so a new company's first year is short (`ledgerBusinessYear`
of the contract). A setup whose `businessStartMonth` is after `firstMonth` answers
`request_invalid`; one at `firstMonth` is stored as none.

- `list_years` gives each business year from the first year of the books to the year of
  today, the newest first; `read_year` gives one. A year carries its state, its close,
  `ended` (its last month has ended on the clock of the books), `openMonths` (its months
  that are not closed) and `waitingDrafts` (the drafts that wait in its months). A year
  that is not a business year of the books answers `year_not_found`.
- `read_statements` gives the statements of a year from the books as they are now, for an
  open year too; it writes nothing. `balanceSheet` is at the end of the year and
  `incomeStatement` is the months of the year. A line is a `heading`, a `line` (the sum of
  its accounts, signed on the side of the line, with each account that is not zero) or a
  `total` (a sum of lines). `equity` gives each equity account: the balance at the start of
  the year, the change by the entries of the year, the profit of the year and the balance
  at the end. `netIncome` and `totalAssets` are the two figures of the proof.
- The layout is data of the pack (`statements(form)`): for `jp`, the 貸借対照表 and the
  損益計算書 of a small company in the order of 会社計算規則, and the same sums for a sole
  proprietor (`jpStatementLayout` of the contract). An account that a person added counts
  in the `rest` line of its kind: その他 for an asset or a liability, 販売費及び一般管理費
  for an expense, 営業外収益 for revenue. A pack with no layout has one line for each kind
  of account.
- No entry closes a year (section 5): revenue and expense start each year at zero. So the
  statements add the profit of the year to the retained earnings line (繰越利益剰余金), and
  the balance sheet balances in each year.
- A business year is the machine `ledger_year` (`src/year.machine.ts`), owned by
  `src/years.ts`: `open`, then `closed`. A year with no row is open. `close_year` carries
  the proof: `netIncome`, `totalAssets` and the app's `checks` (each `ok` or `todo`). Its
  guards, in this order: each month of the year and each earlier year is closed
  (`year_months_open`), no draft waits in the year (`year_drafts_waiting`), each check is
  `ok` (`year_checks_open`), and the two figures equal the statements
  (`close_proof_mismatch`, with the figures of the books). The close writes one row with
  the proof; the row never changes. A repeat on a closed year answers the year and writes
  nothing.
- A closed month takes no entry, so a closed year takes none. A closed year also refuses
  the write-off of that year (`year_closed`). A later change goes into the open year.

## 6. Documents

- `add_document` takes the bytes of one file (at most 10 MB) with its kind, its name and
  its actor in the query. The file goes to R2 at `books/<booksId>/<sha256>`. The same bytes
  give the same document. The kinds are in `LEDGER_DOCUMENT_KINDS` of the contract:
  `bill`, `receipt_photo`, `bank_file`, `payroll_file`, `office_rule`, `stock_list` (an
  app's list of the stock at a month end), `contract` (the contract of a fixed entry,
  section 6C) and `other`. The column is text with no check,
  so a new kind needs no migration step; an older engine refuses it with
  `request_invalid`, so the engine deploys before the app that sends it.
- **Versions** (step 6). A correction of a document (a new scan, a copy with a part
  hidden) is a new file: `add_document` with `replacesDocumentId` in the query names the
  document that it replaces, and the document answers it as `replacesDocumentId` (null
  for a first version). A document has at most one replacement: a second one answers
  `document_already_replaced`, and an unknown document `document_not_found`. A refused
  version leaves no file in R2. The first version keeps its links and its row.
- `link_document` links a document to a posted entry; a post can link documents too. One
  document can prove many entries.
- `add_document` reads the pixel count of a JPEG, PNG or WebP photo from its header
  (`pixelCount`; null for another file). Step 3 of the migrations adds the column.
- **The mark `copy`.** A pack can have a scanner rule: the `jp` pack keeps a receipt photo
  in place of its paper (電子帳簿保存法, スキャナ保存, 施行規則 2(6)(i)) when it has at least
  3,870,000 pixels (200 dpi on A4) and arrived within the input period: 7 business days
  after the date of the live entry that it proves (イ; the last one linked, else the first:
  a correction of a wrong date changes the mark). With an office rule (ロ), an entry
  from the rule's first day has 2 months, then the 7 business days. A `receipt_photo` that
  misses a rule has `mark: "copy"` and its `copyReasons` (`pixels`, `late`); else
  `original`. The mark is not stored: it follows from the pixel count, the arrival, that
  date and the rule's first day, so it never stops a post. The paper of a `copy` stays
  the original. A business day is a weekday.
- **The office rule.** The books adopt an office rule (事務処理規程) with a document of the
  kind `office_rule`: the app writes the text, and the engine keeps it as it keeps each
  document. The first `office_rule` document gives the rule's first day, its arrival on
  the clock of the books; each later one is a new version, and the first day stays. A
  document never changes, so the rule never reaches back and never ends.
- `list_documents` searches the documents (電子帳簿保存法) by the facts of the live entry
  that each one proves, the last one linked: `from` and `to` for its date, `minAmount` and
  `maxAmount` for its debit total, and part of its `counterparty`. Each filter narrows the
  list, and they work together. With no filter it lists each document. A document that no
  live entry proves has null facts. It gives at most 500, newest date first, and
  `truncated` when more match.

## 6A. Drafts

- A draft is an entry that waits for a person (`ledger_draft`, step 2 of the migrations): a
  receipt that a person added, later a bill or a day that could not post. It has a date, a
  source, a memo, the counterparty and its registration number (step 5), the reason why
  it waits, its documents and lines. A line
  may lack its account, its tax category or its amount, but it names no code that the chart
  or the pack lacks. A draft changes no balance, and the export does not carry it.
- A draft line may give its `taxAmount`: the tax that its source gave, such as the sum of
  the tax of each receipt of a day (積上げ). It needs an amount and a tax category, and it
  fits in the amount (`entry_line_invalid`). The draft keeps it (null when absent, also
  for a line stored before the field), and a confirm that sends the line with the same
  amount and category sends it back; the confirm posts the line with the tax that it
  sends.
- A draft is the machine `ledger_draft` (`src/draft.machine.ts`), owned by `src/drafts.ts`:
  `waiting`, then `posted` (`confirm`) or `dismissed` (`dismiss`). `revise` keeps it
  waiting with new values and the next version. Each decision and each revision carries
  the `version` of the draft that its maker saw; another version answers
  `decision_stale`, and a draft that is not waiting answers `draft_not_waiting`.
- `revise_draft` gives a waiting draft a new date, memo, counterparty, registration number
  (none when absent), reason and lines,
  such as the fields that a model read from its receipt, and adds the documents of
  `documentIds` (each exists, `document_not_found`) to its own, such as the receipt of a
  bank line (step 9). A person who saw the version
  before gets `decision_stale` on a confirm and sees the new values.
- `create_draft` is keyed by the source: a repeat answers the first draft, and a different
  request for the source answers `draft_exists`. A source with a draft posts only through
  that draft: `post_entry` for it answers `draft_exists`, whether the draft waits, was
  posted or was dismissed, so a late delivery does not post a day or a receipt that a
  person decided.
- `confirm_draft` carries the entry as the person confirms it: the date, the memo, the
  counterparty and the registration number (the draft's, when it gives none; null clears it) and whole
  lines. In one transaction it
  posts the entry with the draft's source, actor and documents, with the confirmer as the
  entry's confirmer, and moves the draft to `posted` with the entry id. The confirmer is a
  person, or the app when its own rule posts a draft with no person (a receipt under the
  limit of the shop). A
  refusal of the post (`period_closed`, `entry_unbalanced`) leaves the draft waiting. A
  repeat of the same confirm answers the draft. The draft keeps the values that it had, so
  the entry shows what the person changed.
- `dismiss_draft` sets a waiting draft aside with a reason. Its documents stay.
- `list_drafts` gives the waiting drafts (at most 500), of one month with the query `month`,
  in the order of their dates.

## 6B. Open items

The ledger has the balance of a supplier (買掛金), a payment provider (売掛金), 仮払金 and a
card (未払金), not which bill or day is still open. The links of `ledger_clearing` (step 6)
give it.

- `link_clearing` adds the links of one call in one transaction: each link names the
  clearing line (entry id, line number), the line that it clears, and the amount. The
  date of a link is the `date` of the call, else the book date of the clearing line's
  entry; the actor and the time of the call are stored too. A link never changes.
- Refusals: `clearing_line_not_found` (no such line), `clearing_lines_mismatch` (another
  account or sub-account, or one side), `clearing_entry_not_live` (an entry of the link
  is a reversal, reversed or replaced), `clearing_exceeds_line` (the live links of a line
  would exceed its amount), `clearing_key_conflict` (a different call under the key). A
  refusal of one link adds none. A repeat of the same call answers its links.
- A part payment is one link with a part of the amount. A payment of three bills is
  three links. A link counts at both ends: the payment line and the bill line.
- `list_open_items` gives, for `accountCode` (and `subAccountCode`) at `date` (default:
  today on the clock of the books), each line of a live entry on or before the date with
  an open amount above 0: its amount less its links of that date or before whose two
  entries are both live. So the reversal of a payment opens its bills again. No row
  stores an open amount. It gives at most 500 lines, the oldest first, and `truncated`
  when more follow: `after=<entry id>:<line no>` (the last line of a page) gives the next
  page.
- The export carries the links with the entry of each clearing line (section 5).

## 6C. Fixed entries

A fixed entry is a contract that posts the same entry each month: rent, insurance, a
subscription, or a loan whose repayment schedule (返済予定表) splits each payment into its
principal and its interest (step 7). The engine knows no contract: a fixed entry names its
accounts, its amount and its days.

- `add_fixed_entry` keeps a fixed entry: the debit account (and sub-account, tax category
  and invoice state), the credit account, the memo, the counterparty and its registration
  number, the day of the month (1 to 31: the last day of a shorter month), the first month,
  the end month (the last month that posts, or none), and its contract documents. It has an
  `amount` with tax, or a `schedule` with an `interest` account, not both
  (`request_invalid`). A schedule row is the date, the principal, the interest and the
  balance after the payment; each date is a day of the calendar (not `2026-02-31`), the
  rows come one in each month, each pays something, and the
  principal sums to the drop of the balance row by row (`ledgerScheduleFault` of the
  contract, `fixed_entry_schedule_invalid`). A schedule ends in the month of its last row
  unless the request ends it earlier. The add checks the accounts, the sub-accounts, the tax
  category and the invoice state with the lines of one payment, as the post function does.
  The key is `requestKey`: a repeat answers the first fixed entry and writes nothing, and a
  different request under the key answers `fixed_entry_key_conflict`.
- A fixed entry is the machine `ledger_fixed_entry` (`src/fixed-entry.machine.ts`), owned
  by `src/fixed-entries.ts`: `active`, then `ended` (`end`). `end_fixed_entry` takes
  `fromMonth`: the fixed entry posts nothing from that month on, and its end month is the
  month before. The guard `no_post_from_end` refuses an end that leaves a live entry of the
  fixed entry in a month from `fromMonth` on (`fixed_entry_posted`): reverse it first. An end
  never moves a later end month (`request_invalid`). A repeat of the same end answers the
  fixed entry and writes nothing; another end of an ended fixed entry answers
  `fixed_entry_ended`.
- No row of a fixed entry goes away. Triggers refuse a change of its terms (each column but
  the state, the end month and who ended it), each change of an ended fixed entry, its
  delete, and each change of a schedule row, with `ledger_row_immutable`.
- `post_fixed_entries` posts a month (`/periods/:month/fixed-entries`): in one transaction,
  each fixed entry whose first month is not after the month and whose end month is not
  before it posts one entry, with the source `fixed_entry`/`<fixed entry id>.<month>`, the
  memo, the counterparty, the registration number and the documents of the fixed entry. An
  amount posts on its day: the debit with the tax category and the invoice state, against
  the credit. A stored `jp` invoice state whose last step of credit ends before the entry's
  date (少額特例 after 30 September 2029) gives way to the state of that date by the rule of
  a purchase (`ledgerPurchaseInvoiceState` of the contract: 経過措置 with a document or a
  T-number, else 控除不可). A schedule posts the row of the month on its date: the principal on the debit
  account, the interest on the interest account, and the total on the credit account; a
  month with no row posts nothing. A fixed entry posted before answers its first entry,
  also when it was reversed since (section 4), so a second post of the month writes nothing:
  the answer counts `posted: 0`, and the revision does not move. The month must have ended
  (`period_not_ended`), and a closed month refuses (`period_closed`). The month close of the
  app calls it before the close.
- `list_fixed_entries` gives each fixed entry, ended ones too, in the order of its add. The
  export carries them in its head (section 5).

## 6D. Statements

The statements of a bank account or a card (step 9). The engine reads no file format:
the app reads the file and sends its lines.

- `set_statement_account` names an account with statements: an account and a sub-account
  of the chart (`sub_account_unknown`), its `kind` (`bank` or `card`), the closing day of a
  card (1 to 31, the last day of a shorter month; a bank has none, `request_invalid`), and
  the column map of its file (`columns`: the names of the date, the text, the money out
  and in or one amount, and the balance), which the app keeps here. The same request again
  writes nothing; a new column map changes the account. Once the account has a line, its
  kind and its closing day stay (`statement_account_has_lines`). No account goes away.
  `list_statement_accounts` lists them.
- `add_statement_lines` keeps the lines of one file for an account and the month that it
  stands for, in the order of the file: each line has its date, its text, its `amount`
  (above 0 when the balance grows: money in for a bank, a charge for a card) and the
  `balance` after it. Its place among the equal lines of the file before it makes the
  line whole. A line is kept one time: the unique index on the account, the sub-account,
  the date, the amount, the text, the balance and the place is the second guard, and a
  line that the books have is `known`, so a second file over the same dates adds only its
  new lines. The statement period of a bank never ends; a card's is its cycle, from the
  day after the closing date of the month before to the closing date of the month. Each
  line's balance is the balance of the line before it in its period and its amount; the
  first line of a period in the file is a kept line, or it continues from the kept line
  before it in its period (a card's cycle starts at 0; a bank's first file has nothing
  before it). Else the whole file is refused (`statement_lines_invalid`) and nothing is
  kept. The document of the file exists (`document_not_found`). The file is kept as an
  import of the account and the month, one time. A file that adds nothing writes nothing.
- `link_statement_match` links lines to the entries that they prove, with a part of the
  line's amount: one line can match many entries. The entry is live and has a line of the
  statement's account, of its sub-account or with none (`statement_entry_invalid`); the
  live matches of a line never exceed its amount (`statement_match_exceeds_line`). The key
  is `requestKey`: a repeat answers the first matches, and a different call under the key
  answers `statement_match_key_conflict`. A match counts while its entry is live, so a
  reversal opens the line again; no row changes.
- `list_statement_lines` answers the statement of an account for a month (`accountCode`,
  `subAccountCode`, `month`): its period, its imports, the balance before and after it (a
  card's period with no line owes 0) and each line with its live matches, `matchedAmount`
  and the waiting draft whose source is the line (`statement_line`/`<line id>`). With
  `unmatched=1` (and an optional account), it answers each line whose live matches do not
  cover its amount, at most 500, the oldest first; with `unmatched=1&lineId=<line id>`, that
  one line when it is open.
- Triggers refuse a change and a delete of a line, an import and a match, and the delete
  of an account (`ledger_row_immutable`).

## 6E. Fixed assets

A fixed asset is a thing that the shop uses for more than a year: an oven, the fit-out, a
founding cost (step 10, Plan 113 phase 2). The engine knows no tax rule: the method and each
rate of the write-off are data of the asset, which the app gives.

- `add_fixed_asset` keeps an asset: its name, the day of the purchase, the terms of its
  write-off, three accounts (`asset`, `expense`, and `credit`: the asset account itself or
  an account of accumulated depreciation), the entry that bought it (`sourceEntryId`,
  optional) and its documents. `classCode`, `ruleCode` and `lifeYears` are data of the app;
  the engine stores them and reads none. The add checks the terms (`fixed_asset_invalid`),
  the entry (`entry_not_found`), the documents and the accounts, as the post function
  checks them. With `transfer` (the account that holds the cost now, such as the expense
  of a purchase, and a tax category), the add posts in its transaction one entry on the day
  of the purchase that moves the cost to the asset account (source
  `fixed_asset_transfer`/`<asset id>`); a refusal of that entry adds no asset. The key is
  `requestKey`: a repeat answers the first asset and writes
  nothing, and a different request under the key answers `fixed_asset_key_conflict`. An
  asset whose first business year with a write-off in the books (the year of its first use,
  or the first year of the books for an asset from before them) is closed answers
  `year_closed`: a closed year keeps its figures.
- The terms: `method`, `cost`, `inUseOn` (the first day of use), `ratePerMille`,
  `revisedRatePerMille`, `guaranteePer100k`, `months`, `residual` (the value that stays for
  ever), `shortYearRateDecimals`, `openingAccumulated` (the write-off before the books) and
  `openingRevisedBase` (step 11: the 改定取得価額 of a declining balance that took the
  revised rate before the books, between its book value and its cost). The methods:
  - `straight_line`: the cost times the rate, in each year.
  - `declining_balance`: the book value at the start of the year times the rate. When that
    amount is under the cost times the guarantee rate, that year and each later year take
    the book value of that year times the revised rate; with `openingRevisedBase`, each
    year takes it times the revised rate.
  - `equal_months`: the cost in `months` equal months, from the first month of the year of
    use, whatever the day of use. The year that reaches the last month takes the rest.
  - `immediate`: the whole book value, in any year.
- The limit of a year is one function of the contract (`ledgerDepreciationRows`), so an app
  calculates the same number. The book value of a year is the cost less the write-off
  before the books and less what the earlier years posted. In the year of the first use, a
  straight line and a declining balance take the months from the month of use to the end
  of the year over the months of the year. A business year under 12 months takes the rate
  times its months over 12, rounded up at `shortYearRateDecimals` decimals; the test of
  the guarantee uses the rate of a whole year. A yen fraction is dropped. The limit never
  takes the book value under `residual`.
- A business year counts the months of the business (section 5A): books that start
  inside a year of a business that began before them count a whole year. An asset from
  before the books starts at its cost less `openingAccumulated`.
- `read_depreciation` gives the write-off of each asset in a business year with each
  figure of its calculation, the amount that the year posted and its entry; it writes
  nothing, also for a year that has not ended.
- `post_depreciation` posts a business year that has ended (`period_not_ended`) and is not
  closed (`year_closed`): in one transaction, each asset with a limit above 0 posts one
  entry on the last day of the year, the expense against the credit account, with the
  source `fixed_asset`/`<asset id>.<year>`, the name of the asset as the memo and its
  documents. An asset takes its limit, or the amount of the request (`amounts`): an amount
  under the limit posts less and leaves more for the later years, 0 posts nothing, and an
  amount above the limit answers `depreciation_over_limit` and nothing posts. An asset
  with an entry of the year answers that entry, so a second post of the year writes
  nothing. An asset whose write-off of the year a person reversed (section 4) answers that
  entry too, unless the request names its amount: then it posts under the next turn of its
  source, `<asset id>.<year>.2` (3, 4 …), because a source keeps one first entry. A person
  changes a posted write-off with `correct_entry`. The write-off of a closed business year
  can be neither reversed nor corrected (`year_closed`): the later years count from it.
- No row stores a book value. What a year posted is the sum of the debit lines of its live
  write-off entry, by the year in its source; a correction keeps the source, so its
  replacement counts.
- A fixed asset is the machine `ledger_fixed_asset` (`src/fixed-asset.machine.ts`), owned
  by `src/fixed-assets.ts`: `in_use`, then `retired` (`retire`). `retire_fixed_asset` takes
  the date and the loss account. One entry of that date (source
  `fixed_asset_retire`/`<asset id>`) takes the asset out of the books: the write-off so
  far on the debit of the credit account, the rest of the book value on the loss account,
  and the cost on the credit of the asset account; when the write-off credits the asset
  account itself, only the book value moves. The month of the date is in the books and not
  closed (`period_before_books`, `period_closed`), also when no entry posts. The guard
  `no_write_off_from_retirement`
  refuses a retirement that leaves a live write-off entry in the business year of the date
  or a later one (`fixed_asset_written_off`): reverse it first. A retired asset takes no
  write-off from that year on. A repeat with the same date answers the asset; another
  date answers `fixed_asset_retired`. A sale of an asset is not in the engine: the person
  posts the sale as an entry.
- No row of a fixed asset goes away. Triggers refuse a change of its terms (each column
  but the state and the columns of the retirement), each change of a retired asset and its
  delete, with `ledger_row_immutable`.
- `list_fixed_assets` gives each asset, retired ones too, in the order of its add. The
  export carries them in its head (section 5).

## 7. The end of the books

`erase_books` (operator only; an app token gets `forbidden`) ends the books in two steps
around R2 (`src/books-life.machine.ts`):

1. `begin_erase` writes `erasing` in one synchronous step. From then each other route
   answers `books_erasing`.
2. The erase deletes the files under `books/<booksId>/`, page by page, and lists the prefix
   again. One round deletes at most 20 pages of 1,000 files (`ERASE_PAGES_PER_ROUND`). When
   no file is left, `finish_erase` drops each table of the books in one transaction and sets
   `erased` with the time. When files remain after three rounds (`ERASE_ROUNDS`), the erase
   answers `books_erasing`, and a repeat goes on. Each pass adds its count of files to
   `erased_files`, so a repeat after a stop keeps the files of the first pass.

No `deleteAll`: the life row and the installation stay as the tombstone, for ever. In `erased`
the provision answers `books_erased` (the id is never used again), the erase answers its first
result and lists the prefix again for a file that a stopped `add_document` left, and each
other route answers `books_erased`. The purge of a Pantry Organisation (ORG-01) calls the
erase before it erases the binding row. Pantry does not start the purge of an Organisation
whose books are set up until the owner answers after the archive (BKS-01). The books are
legal records for up to 10 years: the shop's copy is the pack of each month that the owner
downloads, and the export moves the books. The engine keeps no other backup.

## 8. Routes

<!-- ledger-spec:routes:start -->

| Method   | Path                                                         | Kind                       | Access      |
| -------- | ------------------------------------------------------------ | -------------------------- | ----------- |
| `POST`   | `/v1/books/:booksId`                                         | `provision_books`          | operator    |
| `DELETE` | `/v1/books/:booksId`                                         | `erase_books`              | operator    |
| `GET`    | `/v1/books/:booksId`                                         | `read_books`               | books:read  |
| `POST`   | `/v1/books/:booksId/setup`                                   | `set_up_books`             | books:write |
| `POST`   | `/v1/books/:booksId/accounts`                                | `add_account`              | books:write |
| `PATCH`  | `/v1/books/:booksId/accounts/:accountCode`                   | `rename_account`           | books:write |
| `POST`   | `/v1/books/:booksId/sub-accounts`                            | `add_sub_account`          | books:write |
| `POST`   | `/v1/books/:booksId/entries`                                 | `post_entry`               | books:write |
| `GET`    | `/v1/books/:booksId/entries`                                 | `list_entries`             | books:read  |
| `GET`    | `/v1/books/:booksId/entries/:entryId`                        | `read_entry`               | books:read  |
| `POST`   | `/v1/books/:booksId/entries/:entryId/reverse`                | `reverse_entry`            | books:write |
| `POST`   | `/v1/books/:booksId/entries/:entryId/correct`                | `correct_entry`            | books:write |
| `POST`   | `/v1/books/:booksId/entries/:entryId/documents`              | `link_document`            | books:write |
| `POST`   | `/v1/books/:booksId/documents`                               | `add_document`             | books:write |
| `GET`    | `/v1/books/:booksId/documents`                               | `list_documents`           | books:read  |
| `GET`    | `/v1/books/:booksId/documents/:documentId`                   | `read_document`            | books:read  |
| `GET`    | `/v1/books/:booksId/documents/:documentId/file`              | `read_document_file`       | books:read  |
| `POST`   | `/v1/books/:booksId/clearings`                               | `link_clearing`            | books:write |
| `GET`    | `/v1/books/:booksId/open-items`                              | `list_open_items`          | books:read  |
| `POST`   | `/v1/books/:booksId/fixed-entries`                           | `add_fixed_entry`          | books:write |
| `GET`    | `/v1/books/:booksId/fixed-entries`                           | `list_fixed_entries`       | books:read  |
| `POST`   | `/v1/books/:booksId/fixed-entries/:fixedEntryId/end`         | `end_fixed_entry`          | books:write |
| `POST`   | `/v1/books/:booksId/periods/:month/fixed-entries`            | `post_fixed_entries`       | books:write |
| `POST`   | `/v1/books/:booksId/statement-accounts`                      | `set_statement_account`    | books:write |
| `GET`    | `/v1/books/:booksId/statement-accounts`                      | `list_statement_accounts`  | books:read  |
| `POST`   | `/v1/books/:booksId/statement-lines`                         | `add_statement_lines`      | books:write |
| `GET`    | `/v1/books/:booksId/statement-lines`                         | `list_statement_lines`     | books:read  |
| `POST`   | `/v1/books/:booksId/statement-matches`                       | `link_statement_match`     | books:write |
| `POST`   | `/v1/books/:booksId/drafts`                                  | `create_draft`             | books:write |
| `GET`    | `/v1/books/:booksId/drafts`                                  | `list_drafts`              | books:read  |
| `GET`    | `/v1/books/:booksId/drafts/:draftId`                         | `read_draft`               | books:read  |
| `POST`   | `/v1/books/:booksId/drafts/:draftId/confirm`                 | `confirm_draft`            | books:write |
| `POST`   | `/v1/books/:booksId/drafts/:draftId/revise`                  | `revise_draft`             | books:write |
| `POST`   | `/v1/books/:booksId/drafts/:draftId/dismiss`                 | `dismiss_draft`            | books:write |
| `GET`    | `/v1/books/:booksId/periods`                                 | `list_periods`             | books:read  |
| `GET`    | `/v1/books/:booksId/export`                                  | `export_books`             | books:read  |
| `GET`    | `/v1/books/:booksId/periods/:month/pack`                     | `read_month_pack`          | books:read  |
| `POST`   | `/v1/books/:booksId/periods/:month/close`                    | `close_period`             | books:write |
| `GET`    | `/v1/books/:booksId/periods/:month`                          | `read_period`              | books:read  |
| `POST`   | `/v1/books/:booksId/periods/:month/close/begin`              | `begin_close`              | books:write |
| `POST`   | `/v1/books/:booksId/periods/:month/close/finish`             | `finish_close`             | books:write |
| `POST`   | `/v1/books/:booksId/periods/:month/close/stop`               | `stop_close`               | books:write |
| `POST`   | `/v1/books/:booksId/periods/:month/close/temporary-accounts` | `empty_temporary_accounts` | books:write |
| `POST`   | `/v1/books/:booksId/fixed-assets`                            | `add_fixed_asset`          | books:write |
| `GET`    | `/v1/books/:booksId/fixed-assets`                            | `list_fixed_assets`        | books:read  |
| `POST`   | `/v1/books/:booksId/fixed-assets/:assetId/retire`            | `retire_fixed_asset`       | books:write |
| `GET`    | `/v1/books/:booksId/years`                                   | `list_years`               | books:read  |
| `GET`    | `/v1/books/:booksId/years/:year`                             | `read_year`                | books:read  |
| `GET`    | `/v1/books/:booksId/years/:year/depreciation`                | `read_depreciation`        | books:read  |
| `POST`   | `/v1/books/:booksId/years/:year/depreciation`                | `post_depreciation`        | books:write |
| `GET`    | `/v1/books/:booksId/years/:year/statements`                  | `read_statements`          | books:read  |
| `POST`   | `/v1/books/:booksId/years/:year/close`                       | `close_year`               | books:write |
| `GET`    | `/v1/books/:booksId/trial-balance/:month`                    | `read_trial_balance`       | books:read  |
| `GET`    | `/v1/books/:booksId/accounts/:accountCode/ledger/:month`     | `read_account_ledger`      | books:read  |

<!-- ledger-spec:routes:end -->
