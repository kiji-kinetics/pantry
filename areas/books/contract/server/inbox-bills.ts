// A supplier's bill that arrives by email (Plan 110 phase 3, 電子取引): the
// mailbox agent of the Inbox reads a mail from a sender that the Inbox binds
// to a supplier, or that names a known supplier, and stages each bill or
// invoice of the mail in the books as a row that waits for a person. The
// Inbox reaches Books only through this port, which the Worker wires; the
// books keep the file as the row's document, as the law asks for a bill sent
// as data.
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";
import { LEDGER_DOCUMENT_BYTE_LIMIT } from "@kiji-kinetics/ledger-contracts";

import { BOOKS_RECEIPT_CONTENT_TYPES } from "../ui/books-view";

/** The files that the books keep as a bill: a PDF or a photo. */
export const BOOKS_INBOX_BILL_TYPES: readonly string[] =
  BOOKS_RECEIPT_CONTENT_TYPES;
/** The largest bill that the books keep: 10 MB. */
export const BOOKS_INBOX_BILL_BYTE_LIMIT = LEDGER_DOCUMENT_BYTE_LIMIT;

/** The place of a bill: the mailbox, the message and the attachment. */
type BooksInboxBillPlace = Readonly<{
  integrationAccountId: string;
  messageId: string;
  attachmentId: string;
}>;

/**
 * The supplier of a bill: the one that the Inbox binds the sender of the
 * mail to, or, for a sender with no link, the one that the bill names (its
 * T-number or its name, as the mailbox agent read it), which Books finds in
 * the Supplier Directory. The row of a named supplier says that the sender
 * is not linked to it, and a person checks the supplier before the confirm.
 */
type BooksInboxBillSupplier =
  | Readonly<{ kind: "linked"; supplierId: string }>
  | Readonly<{ kind: "named"; named: string; senderAddress: string }>;

/** A bill of the Inbox as the mailbox agent stages it. */
export type BooksInboxBillStage = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  supplier: BooksInboxBillSupplier;
  place: BooksInboxBillPlace;
  /** When the mail arrived: the date of the row, on the clock of the books. */
  receivedAt: number;
  /** A PDF or a photo of at most 10 MB, as the mail carries it. */
  file: Readonly<{ bytes: Uint8Array; contentType: string; fileName: string }>;
  /**
   * The mailbox agent, when Sous Chef reads the photo once to fill the row:
   * only when the Organisation's model route has a review for mail content.
   * Null: the row waits with no read.
   */
  reader: Variant<RequestAuthority, "agent_mailbox"> | null;
}>;

/** What became of a bill of the Inbox. */
export type BooksInboxBillOutcome =
  | Readonly<{ kind: "staged"; draftId: string; read: boolean }>
  | Readonly<{ kind: "waiting"; draftId: string }>
  | Readonly<{ kind: "in_books" }>
  | Readonly<{ kind: "set_aside" }>;

export type BooksInboxBillsPort = Readonly<{
  /**
   * Stages one bill as a row that waits, on account with the supplier. The
   * place of the file is the source of the row, so a second delivery or a
   * second turn adds no row: it answers the row, or that a person already
   * confirmed it or set it aside. The error is the code of the refusal:
   * `books_supplier_not_found` when no one supplier of the Supplier
   * Directory has the named T-number or name.
   */
  stage: (
    input: BooksInboxBillStage,
  ) => Promise<Result<BooksInboxBillOutcome, string>>;
}>;

export const booksInboxBills =
  definePort<BooksInboxBillsPort>("books_inbox_bills");
