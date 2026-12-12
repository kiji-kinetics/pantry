import React from "react";
import type { BooksArchiveView } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { csvText } from "@kiji-kinetics/std/csv";
import { Button, useLatestRead, useMutation } from "@kiji-kinetics/ui/index";
import { downloadFile } from "@kiji-kinetics/ui/file-download";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { failureText, monthWords } from "./books-format";
import {
  monthPackPath,
  readBooksArchive,
  releaseBooksArchive,
} from "./requests";
import "./books.css";

/*
 * The books in the delete dialog of an organisation (Plan 110 phase 4). The
 * books and their documents are legal records, so the owner of an archived
 * organisation downloads the pack of each month, one file for each month,
 * and answers: the archive is downloaded, or the shop keeps its records
 * elsewhere. Until the answer, the delete waits. The Portal shows this part
 * in the dialog, so the Organisations page imports no Books file.
 */

const ANSWER = "answer";

export function BooksArchivePanel(
  props: Readonly<{
    organisationId: string;
    archived: boolean;
    onReady: (ready: boolean) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.archive;
  const { organisationId, onReady } = props;
  const archive = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readBooksArchive(organisationId, signal),
      [organisationId],
    ),
  );
  const answer = useMutation(
    (release: "downloaded" | "kept_elsewhere", key: string) =>
      releaseBooksArchive(organisationId, release, key),
  );
  const answered = answer.state(ANSWER);
  /** The archive as the owner's answer left it. */
  const [after, setAfter] = React.useState<BooksArchiveView | null>(null);
  const send = (release: "downloaded" | "kept_elsewhere") =>
    void answer.run(ANSWER, release).then((outcome) => {
      if (outcome.kind === "done") setAfter(outcome.value);
    });
  const view: BooksArchiveView | null =
    after ?? (archive.read.kind === "ready" ? archive.read.value : null);
  const ready =
    view !== null && (view.state === "not_set_up" || view.release !== null);
  React.useEffect(() => onReady(ready), [onReady, ready]);

  if (archive.read.kind === "loading")
    return <p className="books-archive-note">{text.loading}</p>;
  if (view === null)
    return (
      <p className="error-text" role="alert">
        {text.failed}
      </p>
    );
  if (view.state === "not_set_up") return null;
  return (
    <section className="books-archive" aria-label={text.title}>
      <h3 className="books-archive-title">{text.title}</h3>
      <p className="books-archive-note">{text.intro}</p>
      {!props.archived ? (
        <p className="books-archive-note" role="status">
          {text.archiveFirst}
        </p>
      ) : (
        <>
          <ul className="books-archive-months" aria-label={text.months}>
            {view.periods.map((period) => (
              <li key={period.month} className="books-archive-month">
                <span>{monthWords(period.month)}</span>
                <span className="books-archive-facts">
                  {text.state[period.state]} · {text.entries(period.entryCount)}
                </span>
                <a
                  className="books-archive-download"
                  href={monthPackPath(organisationId, period.month)}
                  download={`books-${period.month}.zip`}
                  aria-label={text.downloadMonth(monthWords(period.month))}
                >
                  {text.download}
                </a>
              </li>
            ))}
          </ul>
          <Button
            variant="link"
            onClick={() =>
              downloadFile(
                text.listFile,
                csvText(
                  text.listHeader,
                  view.periods.map((period) => [
                    period.month,
                    text.state[period.state],
                    period.entryCount,
                    period.closedAt ?? "",
                    `books-${period.month}.zip`,
                  ]),
                ),
                "text/csv",
              )
            }
          >
            {text.list}
          </Button>
          {view.release !== null ? (
            <p className="books-archive-note" role="status">
              {text.answered[view.release.release]}
            </p>
          ) : (
            <div className="books-archive-answer">
              <p className="books-archive-note">{text.answer}</p>
              <div className="books-band-actions">
                <Button
                  variant="secondary"
                  disabled={answered.kind === "running"}
                  onClick={() => send("kept_elsewhere")}
                >
                  {text.keptElsewhere}
                </Button>
                <Button
                  variant="primary"
                  disabled={answered.kind === "running"}
                  onClick={() => send("downloaded")}
                >
                  {text.downloaded}
                </Button>
              </div>
              {answered.kind === "failed" ? (
                <p className="error-text" role="alert">
                  {failureText(answered.error, messages)}
                </p>
              ) : null}
            </div>
          )}
        </>
      )}
    </section>
  );
}
