# Books — area guide

The books of the shop in the ledger engine: the Pantry adapter of [Plan
110](../../docs/plan-110-daily-close-and-accountant-pack.md). Read [the root
guide](../../AGENTS.md) first; this file adds only what is particular to this area.

- **Specs:** none yet. The engine's API is [the ledger spec](../../services/ledger/docs/spec.md);
  `pnpm lint:ledger-spec` keeps its route table equal to the contract. When phase 1 is in
  production, its content goes into a spec of this folder.
- **Packages:** `@kiji-kinetics/area-books` (`server/` for the Worker, `ui/` for the Portal) and
  `@kiji-kinetics/area-books-contract` (`contract/`). The engine is `services/ledger` (the Worker
  `pantry-ledger`) with `@kiji-kinetics/ledger-contracts` and `@kiji-kinetics/ledger-client`.
- **Agent tool family** (`server/agent-tools/books/`): `ledger_read` and `ledger_entry_reverse`.
  With `correction`, the reversal card also posts the corrected entry, as an edit on the page does.
  `ledger_read` view `drafts` lists the rows that wait; a person confirms them on the page.
- **Portal feature** (`ui/features/books/`): the Books page, a workbook of one month on the shared
  `SheetGrid`: the Journal sheet (new entries and edits are rows of the grid) and the Accounts
  sheet (the trial balance and the ledger of one account). The setup types the opening balances
  in the same grid. The rows that wait (engine drafts, such as a receipt from **Add a receipt**)
  are tinted rows on top of the journal with Confirm and "Not for the shop"; a document shows in
  a band above the sheet (`document-band.tsx`).
- **Files, tables and public files:** `node scripts/check-layers.mjs --areas books`, or
  [the layers page](../../docs/layers.md).

## Rules of the layers

- This area imports the foundation, the ledger packages and the contract package of another
  area. It imports no surface and no file of another area. `pnpm lint:layers` refuses a new
  crossing.
- Another area or a surface reaches this area through `contract/`. The confirmation of an agent's
  reversal reaches Books through the port `booksEntries`, which the Worker wires.
- Books owns one D1 table, `books_binding`: the books id of an Organisation. The books
  themselves are in the engine; Books keeps no copy of an entry.

## Particular to this area

- **The engine is generic.** Pantry is one app of the engine. No Pantry, bakery or shop record
  goes into the engine; an entry names its source by a kind and an id. A country's chart, tax
  categories and file formats are a pack of the engine (`services/ledger/src/packs`); the
  Japan chart template is in `ledger-contracts`, because Pantry posts to its account codes.
- **An entry never changes.** A correction is a reversal and a new entry that replaces the
  first. The engine's triggers refuse an `UPDATE` and a `DELETE` of a posted row. "Save changes"
  on the page and a confirmed correction card send both steps through `correctLedgerEntry`; each
  step has its key in the engine, so a repeat after a failure between them posts each step once.
- **No stored status.** The status of an entry is `ledgerEntryStatus` of `ledger-contracts`
  (`live`, `reversal`, `reversed`, `replaced`). Books never keeps a copy of it, nor a status
  that compares Pantry with the engine: one read derives that each time (Plan 110, 1A).
- **The token.** Pantry's app token on a set of books comes from the operator token
  `LEDGER_SERVICE_TOKEN` and the Organisation (`organisationLedger`); Pantry stores no token.
- **Each change has a key.** A manual entry takes the idempotency key of its request as its
  source; a reversal sends `form:<key>` from the page and `card:<draft id>` from a card. The
  engine answers a repeat with the first result and refuses a different request under the key
  (Plan 110, 1A point 7), so Books needs no second read after a refusal. A receipt's file is the
  source of its row (`receipt`/document id), and a confirm carries the version of the row that the
  page showed (`decision_stale` when it changed).
- **The file of a document** goes to the page as an attachment with no sniffing; the page shows it
  from a blob (`controlFile`), never by a direct link. Add a receipt takes a JPEG, PNG, WebP or
  PDF of at most 10 MB.
- **The end of the books.** The purge of an Organisation erases its books in the engine before
  the D1 erase (`eraseOrganisationBooks`).
- **Only an admin and the owner** read the books, on the page and through the agent.
