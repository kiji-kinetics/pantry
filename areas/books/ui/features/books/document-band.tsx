import React from "react";
import { X } from "lucide-react";
import {
  BOOKS_PAID_BY,
  type BooksNoReceiptRequest,
  type BooksPaidBy,
  type BooksPayer,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import { Button, CenterDialog, useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

import { BOOKS_MESSAGES } from "./books-messages";
import { failureText, type SetUpBooks } from "./books-format";
import {
  CardChoice,
  cardMissing,
  NoReceiptForm,
  PaidByChoice,
  ReceiptPicker,
  SupplierChoice,
  useBillSuppliers,
} from "./receipt-forms";
import { readBooksDocument, readDocumentFile } from "./requests";

/*
 * The band above the journal (Plan 110): the picture of a document with its
 * facts and the actions of its row. It is a band and not a floating card, so
 * it covers no row of the sheet. Add a receipt is a dialog: a short task
 * that a person starts from each sheet.
 */

/** What shows: a document in the band, or the dialog of a new receipt. */
export type BandState =
  | Readonly<{ kind: "add" }>
  | Readonly<{
      kind: "document";
      documentId: string;
      /** The row that waits with this document, when one does. */
      draftId: string | null;
    }>;

function Band(
  props: Readonly<{
    title: string;
    detail: string;
    picture: React.ReactNode;
    onClose: () => void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  return (
    <aside className="books-band" aria-label={props.title}>
      {props.picture === null ? null : (
        <div className="books-band-picture">{props.picture}</div>
      )}
      <div className="books-band-body">
        <div className="books-band-head">
          <div>
            <b className="books-band-title">{props.title}</b>
            <div className="books-muted">{props.detail}</div>
          </div>
          <button
            type="button"
            className="books-band-close"
            aria-label={text.close}
            title={text.close}
            onClick={props.onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {props.children}
      </div>
    </aside>
  );
}

/** The object URL of a blob while the component shows it. */
function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (blob === null) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/**
 * The file of a document as the band shows it: a picture, the PDF, or the
 * text of the office rule.
 */
function DocumentPicture(
  props: Readonly<{ url: string; contentType: string; name: string }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  if (props.contentType.startsWith("image/"))
    return <img src={props.url} alt={props.name} />;
  const pdf = props.contentType === "application/pdf";
  return (
    <object
      data={props.url}
      type={props.contentType}
      aria-label={pdf ? text.pdf : props.name}
    >
      <a href={props.url} target="_blank" rel="noreferrer">
        {pdf ? text.openPdf : text.openFile}
      </a>
    </object>
  );
}

/** One document of the books in the band, with the actions of its row. */
export function DocumentBand(
  props: Readonly<{
    organisationId: string;
    documentId: string;
    /** The row of the document, such as its counterparty or its memo. */
    title: string | null;
    note: string | null;
    actions: React.ReactNode;
    onClose: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.band;
  const { organisationId, documentId } = props;
  const facts = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) =>
        readBooksDocument(organisationId, documentId, signal),
      [organisationId, documentId],
    ),
  );
  const file = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) =>
        readDocumentFile(organisationId, documentId, signal),
      [organisationId, documentId],
    ),
  );
  const url = useObjectUrl(file.read.kind === "ready" ? file.read.value : null);
  const document = facts.read.kind === "ready" ? facts.read.value : null;
  const arrived =
    document === null
      ? ""
      : new Date(document.receivedAt).toLocaleString(portalLocale(), {
          dateStyle: "medium",
          timeStyle: "short",
        });
  const picture =
    file.read.kind === "failed" ? (
      <p className="books-muted">{text.failed}</p>
    ) : url === null || document === null ? (
      <p className="books-muted">{text.loading}</p>
    ) : (
      <DocumentPicture
        url={url}
        contentType={document.contentType}
        name={document.fileName}
      />
    );
  return (
    <Band
      title={props.title ?? document?.fileName ?? text.loading}
      detail={document === null ? "" : text.kinds[document.kind]}
      picture={picture}
      onClose={props.onClose}
    >
      {facts.read.kind === "failed" ? (
        <p className="error-text" role="alert">
          {failureText(facts.read.error, messages)}
        </p>
      ) : document === null ? null : (
        <dl className="books-band-facts">
          <dt>{text.file}</dt>
          <dd>
            {document.fileName} · SHA-256 {document.sha256.slice(0, 12)}…
          </dd>
          <dt>{text.arrived}</dt>
          <dd>{arrived}</dd>
          <dt>{text.proves}</dt>
          <dd>
            {text.entries(document.entryIds.length)} · {text.kept}
          </dd>
          {document.mark === "copy" ? (
            <>
              <dt>{text.original}</dt>
              <dd>{text.paperOriginal}</dd>
            </>
          ) : null}
        </dl>
      )}
      {props.note === null ? null : (
        <p className="books-band-note">{props.note}</p>
      )}
      {props.actions}
    </Band>
  );
}

/** The answer to "Who paid" of the last receipt, kept in this browser. */
const LAST_PAID_BY = "books.receipt.paid-by";

function lastPaidBy(): BooksPaidBy | null {
  try {
    const kept = window.localStorage.getItem(LAST_PAID_BY);
    return BOOKS_PAID_BY.find((each) => each === kept) ?? null;
  } catch {
    return null;
  }
}

function keepPaidBy(paidBy: BooksPaidBy): void {
  try {
    window.localStorage.setItem(LAST_PAID_BY, paidBy);
  } catch {
    // A browser with no storage starts each receipt with no answer.
  }
}

/**
 * Add a receipt, in a dialog: one file, which then waits as a row of the
 * journal, and who paid, with the answer of the last receipt chosen; or "No
 * receipt", which posts the expense with no file. A supplier's bill on
 * account names its supplier.
 */
export function AddReceiptDialog(
  props: Readonly<{
    open: boolean;
    organisationId: string;
    view: SetUpBooks;
    bookDate: string;
    busy: boolean;
    error: string | null;
    choose: (file: File, payer: BooksPayer | null) => void;
    postNoReceipt: (request: BooksNoReceiptRequest) => void;
    onClose: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.band;
  const [noReceipt, setNoReceipt] = React.useState(false);
  const [paidBy, setPaidBy] = React.useState<BooksPaidBy | null>(lastPaidBy);
  const [supplierId, setSupplierId] = React.useState<string | null>(null);
  const [cardCode, setCardCode] = React.useState<string | null>(null);
  // Each open starts from the file choice.
  React.useEffect(() => {
    if (props.open) setNoReceipt(false);
  }, [props.open]);
  const bill = paidBy === "on_account";
  const suppliers = useBillSuppliers(props.organisationId, props.open && bill);
  const payer: BooksPayer | null =
    paidBy === null || cardMissing(props.view, paidBy, cardCode)
      ? null
      : paidBy === "card"
        ? cardCode === null
          ? { paidBy }
          : { paidBy, cardCode }
        : paidBy !== "on_account"
          ? { paidBy }
          : supplierId === null
            ? null
            : { paidBy, supplierId };
  return (
    <CenterDialog
      open={props.open}
      title={noReceipt ? messages.receipt.noReceiptTitle : text.addTitle}
      close={props.onClose}
      className="books-receipt-dialog"
    >
      <div className="side-drawer-body">
        {noReceipt ? (
          <NoReceiptForm
            view={props.view}
            bookDate={props.bookDate}
            busy={props.busy}
            submit={props.postNoReceipt}
            back={() => setNoReceipt(false)}
          />
        ) : (
          <>
            <p className="books-muted">{text.addDetail}</p>
            <ReceiptPicker
              busy={props.busy}
              waitsFor={
                bill && payer === null
                  ? text.chooseSupplier
                  : cardMissing(props.view, paidBy, cardCode)
                    ? text.chooseCard
                    : null
              }
              hint={text.addHint}
              choose={(file) => props.choose(file, payer)}
            />
            <PaidByChoice
              options={BOOKS_PAID_BY}
              value={paidBy}
              disabled={props.busy}
              onChange={(next) => {
                setPaidBy(next);
                keepPaidBy(next);
              }}
            />
            {paidBy === "card" ? (
              <CardChoice
                view={props.view}
                value={cardCode}
                onChange={setCardCode}
              />
            ) : null}
            {bill ? (
              <SupplierChoice
                suppliers={suppliers}
                value={supplierId}
                disabled={props.busy}
                onChange={setSupplierId}
              />
            ) : null}
            <div>
              <Button
                variant="link"
                disabled={props.busy}
                onClick={() => setNoReceipt(true)}
              >
                {messages.receipt.noReceipt}
              </Button>
            </div>
          </>
        )}
        {props.error === null ? null : (
          <p className="error-text" role="alert">
            {props.error}
          </p>
        )}
      </div>
    </CenterDialog>
  );
}
