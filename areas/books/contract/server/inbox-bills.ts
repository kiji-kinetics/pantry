import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";
import { LEDGER_DOCUMENT_BYTE_LIMIT } from "@kiji-kinetics/ledger-contracts";

import { BOOKS_RECEIPT_CONTENT_TYPES } from "../ui/books-view";

export const BOOKS_INBOX_BILL_TYPES: readonly string[] =
  BOOKS_RECEIPT_CONTENT_TYPES;
export const BOOKS_INBOX_BILL_BYTE_LIMIT = LEDGER_DOCUMENT_BYTE_LIMIT;

type BooksInboxBillSupplier =
  | Readonly<{ kind: "linked"; supplierId: string }>
  | Readonly<{ kind: "named"; named: string; senderAddress: string }>;

export type BooksInboxBillStage = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  supplier: BooksInboxBillSupplier;
  receivedAt: number;
  file: Readonly<{ bytes: Uint8Array; contentType: string; fileName: string }>;
  reader: Variant<RequestAuthority, "agent_mailbox"> | null;
}>;

export type BooksInboxBillOutcome =
  | Readonly<{ kind: "staged"; draftId: string; read: boolean }>
  | Readonly<{ kind: "waiting"; draftId: string }>
  | Readonly<{ kind: "in_books" }>
  | Readonly<{ kind: "set_aside" }>;

export type BooksInboxBillsPort = Readonly<{
  stage: (
    input: BooksInboxBillStage,
  ) => Promise<Result<BooksInboxBillOutcome, string>>;
}>;

export const booksInboxBills =
  definePort<BooksInboxBillsPort>("books_inbox_bills");
