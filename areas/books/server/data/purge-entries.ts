import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const BOOKS_PURGE_ENTRIES = [
  {
    order: 1791,
    table: "books_payout_bank",
    action: "erase",
    statement: "DELETE FROM books_payout_bank",
  },
  {
    order: 1792,
    table: "books_receipt_ask",
    action: "erase",
    statement: "DELETE FROM books_receipt_ask",
  },
  {
    order: 1793,
    table: "books_card_holder",
    action: "erase",
    statement: "DELETE FROM books_card_holder",
  },
  {
    order: 1794,
    table: "books_year_facts",
    action: "erase",
    statement: "DELETE FROM books_year_facts",
  },
  {
    order: 1795,
    table: "books_binding",
    action: "erase",
    statement: "DELETE FROM books_binding",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
