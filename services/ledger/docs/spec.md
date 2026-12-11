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
- The tables: `ledger_installation`, `ledger_books`, `ledger_account`, `ledger_sub_account`,
  `ledger_entry`, `ledger_line`, `ledger_period`, `ledger_document` and
  `ledger_entry_document` (`src/schema.ts`). The SQLite of a Durable Object enforces no
  foreign key, so the post function checks each reference.
- A trigger refuses each `UPDATE` and each `DELETE` of `ledger_entry`, `ledger_line`,
  `ledger_document` and `ledger_entry_document` with `ledger_row_immutable`. Only
  `erase_books` removes a posted row: it deletes the whole storage of the object.
- Three partial unique indexes: one first entry for each source (an entry that reverses
  nothing and replaces nothing), one reversal for each entry, one replacement for each
  entry.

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
- The books name one equity account for the profit of earlier business years
  (`retainedEarningsAccountCode`). The `jp` pack names `retained_earnings` (繰越利益剰余金)
  for a company and `owner_capital` (元入金) for a sole proprietor. A `plain` pack names its
  own in the setup.
- A pack holds the data of one country (`src/packs`). The chart templates of `jp` are
  in the contract (`jpChartTemplate` of `ledger-contracts`), because an app posts to their
  account codes. `jp` has the chart templates of a
  company and of a sole proprietor, the sub-accounts of the cash places (`drawer` レジ,
  `safe` 金庫) and of the sales channels, 13 tax categories and 4 invoice states with the
  dates of 経過措置. `plain` has one category (`none`); the app gives its own chart.
- `add_account` and `rename_account` change the chart. No route removes an account, so an
  account with lines stays. `add_sub_account` adds a 補助科目, such as a bank account, a
  card or a supplier.

## 4. Entries

- `post_entry` posts one entry. Each amount is a positive integer in the minor unit of the
  books currency, with tax. A line takes the tax category of its sub-account or its account
  when it names none, and the tax amount `floor(amount × rate / (100 + rate))` when it gives
  none. An invoice state goes only on a purchase line.
- Refusals: `entry_unbalanced` (debits and credits differ, or one side is empty),
  `account_unknown`, `sub_account_unknown`, `tax_category_unknown`,
  `invoice_state_invalid`, `entry_line_invalid`, `period_before_books`, `period_closed`,
  `source_already_posted` (a second first entry of a source), `document_not_found`.
- `reverse_entry` posts a new entry with each line on the other side and the same source.
  It names the entry that it reverses. Its book date is the given date, else the date of
  the entry while that month is open, else today. A reversal cannot be reversed, and an
  entry has one reversal (`entry_already_reversed`).
- A correction posts with `replacesEntryId`. The engine refuses it until the entry is
  reversed (`entry_not_reversed`), when the source differs
  (`replacement_source_mismatch`), and for a second replacement (`entry_already_replaced`).
- Each entry names its actor (a person, an agent or the app) and its confirmer.
- `list_entries` gives at most 500 entries in book order, and `nextCursor` for the next
  page (the query `cursor`), or null after the last page.

## 5. Periods and reports

- A month is `open` until `close_period` closes it. The months before it must be closed
  first. Phase 7 of Plan 110 adds the balance proof of the close.
- `read_trial_balance` is the 残高試算表 of one month: for each account with a balance or a
  line, the balance before the month, the debits and the credits of the month and the
  balance after it. A balance is signed on the normal side of its account. An account of
  revenue or expense starts each business year at zero, and the profit of the earlier
  business years opens in the retained earnings account of the books. No entry moves it,
  so the balances agree in each year with no year-end entry.
- `read_account_ledger` is the 総勘定元帳 of one account in one month, with a running balance
  and the other accounts of each entry.

## 6. Documents

- `add_document` takes the bytes of one file (at most 10 MB) with its kind, its name and
  its actor in the query. The file goes to R2 at `books/<booksId>/<sha256>`. The same bytes
  give the same document.
- `link_document` links a document to a posted entry; a post can link documents too. One
  document can prove many entries.

## 7. The end of the books

`erase_books` (operator only) deletes every file under `books/<booksId>/` in R2 and the
whole storage of the object. The purge of a Pantry Organisation (ORG-01) calls it before it
erases the binding row.

## 8. Routes

<!-- ledger-spec:routes:start -->

| Method   | Path                                                     | Kind                  | Access      |
| -------- | -------------------------------------------------------- | --------------------- | ----------- |
| `POST`   | `/v1/books/:booksId`                                     | `provision_books`     | operator    |
| `DELETE` | `/v1/books/:booksId`                                     | `erase_books`         | operator    |
| `GET`    | `/v1/books/:booksId`                                     | `read_books`          | books:read  |
| `POST`   | `/v1/books/:booksId/setup`                               | `set_up_books`        | books:write |
| `POST`   | `/v1/books/:booksId/accounts`                            | `add_account`         | books:write |
| `PATCH`  | `/v1/books/:booksId/accounts/:accountCode`               | `rename_account`      | books:write |
| `POST`   | `/v1/books/:booksId/sub-accounts`                        | `add_sub_account`     | books:write |
| `POST`   | `/v1/books/:booksId/entries`                             | `post_entry`          | books:write |
| `GET`    | `/v1/books/:booksId/entries`                             | `list_entries`        | books:read  |
| `GET`    | `/v1/books/:booksId/entries/:entryId`                    | `read_entry`          | books:read  |
| `POST`   | `/v1/books/:booksId/entries/:entryId/reverse`            | `reverse_entry`       | books:write |
| `POST`   | `/v1/books/:booksId/entries/:entryId/documents`          | `link_document`       | books:write |
| `POST`   | `/v1/books/:booksId/documents`                           | `add_document`        | books:write |
| `GET`    | `/v1/books/:booksId/documents/:documentId`               | `read_document`       | books:read  |
| `GET`    | `/v1/books/:booksId/documents/:documentId/file`          | `read_document_file`  | books:read  |
| `GET`    | `/v1/books/:booksId/periods`                             | `list_periods`        | books:read  |
| `POST`   | `/v1/books/:booksId/periods/:month/close`                | `close_period`        | books:write |
| `GET`    | `/v1/books/:booksId/trial-balance/:month`                | `read_trial_balance`  | books:read  |
| `GET`    | `/v1/books/:booksId/accounts/:accountCode/ledger/:month` | `read_account_ledger` | books:read  |

<!-- ledger-spec:routes:end -->
