import React from "react";
import { FileUp, X } from "lucide-react";
import { BOOKS_RECEIPT_CONTENT_TYPES } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

import { BOOKS_MESSAGES } from "./books-messages";
import { failureText } from "./books-format";
import { readBooksDocument, readDocumentFile } from "./requests";

/*
 * The band above the journal (Plan 110): the picture of a document with its
 * facts and the actions of its row, or Add a receipt. It is a band and not a
 * floating card, so it covers no row of the sheet.
 */

/** What the band shows: a document, or the choice of a receipt file. */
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

/** The file of a document as the band shows it: a picture or the PDF. */
function DocumentPicture(
  props: Readonly<{ url: string; contentType: string; name: string }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  if (props.contentType.startsWith("image/"))
    return <img src={props.url} alt={props.name} />;
  return (
    <object data={props.url} type={props.contentType} aria-label={text.pdf}>
      <a href={props.url} target="_blank" rel="noreferrer">
        {text.openPdf}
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
      detail={
        document === null ? "" : `${text.kinds[document.kind]} · ${arrived}`
      }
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
        </dl>
      )}
      {props.note === null ? null : (
        <p className="books-band-note">{props.note}</p>
      )}
      {props.actions}
    </Band>
  );
}

/** Add a receipt: one file, which then waits as a row of the journal. */
export function AddReceiptBand(
  props: Readonly<{
    busy: boolean;
    error: string | null;
    choose: (file: File) => void;
    onClose: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  const [over, setOver] = React.useState(false);
  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file !== undefined) props.choose(file);
  };
  return (
    <Band
      title={text.addTitle}
      detail={text.addDetail}
      picture={null}
      onClose={props.onClose}
    >
      <label
        className={`books-drop${over ? " is-over" : ""}${props.busy ? " is-busy" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!props.busy) pick(event.dataTransfer.files);
        }}
      >
        <input
          type="file"
          className="books-drop-input"
          accept={BOOKS_RECEIPT_CONTENT_TYPES.join(",")}
          disabled={props.busy}
          onChange={(event) => {
            pick(event.target.files);
            event.target.value = "";
          }}
        />
        <FileUp size={20} aria-hidden="true" />
        <b>{props.busy ? text.adding : text.choose}</b>
        <span className="books-muted">{text.addHint}</span>
      </label>
      {props.error === null ? null : (
        <p className="error-text" role="alert">
          {props.error}
        </p>
      )}
    </Band>
  );
}
