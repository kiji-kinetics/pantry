// The archive of the books (Plan 110 phase 4). ORG-01 purges an archived
// Organisation after 30 days, and books that are set up are legal records for
// up to 10 years. So the owner of an archived Organisation downloads the pack
// of each month (one file for each month: ten years do not fit in the memory
// of a Worker), then answers: the archive is downloaded, or the shop keeps its
// records elsewhere. Until the answer, the purge and the delete wait
// (`organisationBooksHoldPurge`). The duty to keep the records then stays with
// the shop.
import type { BooksArchiveView } from "@kiji-kinetics/area-books-contract/ui/books-view";

import { readBooksView } from "./books";
import {
  readArchiveAnswer,
  writeArchiveAnswer,
  type BooksArchiveAnswer,
} from "./data/books-binding";
import { NOT_SET_UP, type BooksResult, type BooksScope } from "./ledger-scope";

const NOT_ARCHIVED = { code: "books_archive_not_archived", status: 409 };

export async function readBooksArchive(
  scope: BooksScope,
): Promise<BooksResult<BooksArchiveView>> {
  const view = await readBooksView(scope);
  if (!view.ok) return view;
  if (view.value.state === "not_set_up")
    return { ok: true, value: { state: "not_set_up" } };
  const answer = await readArchiveAnswer(scope.db, scope.organisationId);
  return {
    ok: true,
    value: archiveView(view.value.periods, answer),
  };
}

/**
 * The owner's answer, in an archived Organisation with books that are set
 * up. An answer that counts already stays.
 */
export async function releaseBooksArchive(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    release: "downloaded" | "kept_elsewhere";
    now: number;
  }>,
): Promise<BooksResult<BooksArchiveView>> {
  const view = await readBooksView(scope);
  if (!view.ok) return view;
  if (view.value.state === "not_set_up")
    return { ok: false, error: NOT_SET_UP };
  const answer = await writeArchiveAnswer(scope.db, {
    organisationId: scope.organisationId,
    ...input,
  });
  if (answer === null) return { ok: false, error: NOT_SET_UP };
  if (!answer.archived) return { ok: false, error: NOT_ARCHIVED };
  return { ok: true, value: archiveView(view.value.periods, answer) };
}

function archiveView(
  periods: Extract<BooksArchiveView, { state: "set_up" }>["periods"],
  answer: BooksArchiveAnswer | null,
): BooksArchiveView {
  return {
    state: "set_up",
    periods,
    release: answer?.archived === true ? answer.release : null,
  };
}
