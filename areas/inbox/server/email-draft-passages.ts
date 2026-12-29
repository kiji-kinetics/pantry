import type {
  EmailDraftCrdtError,
  EmailDraftDoc,
  EmailDraftField,
} from "@kiji-kinetics/email-draft-crdt";
import type { Result } from "@kiji-kinetics/kernel/result";

/**
 * The changes of the shared email draft by an operation (FND-12): each one
 * replaces one exact passage of one field. The room makes them on the stored
 * document, and the card makes them on a copy to find the refusal of now.
 */

/** One change: the passage as the field holds it, and the text in its place. */
export type EmailDraftPassage = Readonly<{
  field: EmailDraftField;
  oldText: string;
  newText: string;
}>;

/** One call holds at most this many changes. */
export const EMAIL_DRAFT_CHANGES_LIMIT = 20;

/** `index`: the change of the list that the draft refused. */
export type EmailDraftPassageError = Readonly<{
  code: EmailDraftCrdtError["code"] | "passage_conflict";
  index: number;
}>;

/**
 * Makes each change of a list on the document, in the order of the list: a
 * later change sees the text that an earlier one left. A passage must be in
 * its field exactly one time. An empty passage names an empty field. The
 * caller stores nothing when one change fails.
 */
export function replaceEmailDraftPassages(
  document: EmailDraftDoc,
  edits: readonly EmailDraftPassage[],
): Result<null, EmailDraftPassageError> {
  for (const [index, edit] of edits.entries()) {
    const before = document.readField(edit.field);
    const start = before.indexOf(edit.oldText);
    if (
      (edit.oldText.length === 0 && before.length !== 0) ||
      start < 0 ||
      edit.oldText === edit.newText ||
      (edit.oldText.length > 0 &&
        before.indexOf(edit.oldText, start + 1) !== -1)
    )
      return { ok: false, error: { code: "passage_conflict", index } };
    const end = start + edit.oldText.length;
    const made = document.edit(
      edit.field,
      before.slice(0, start) + edit.newText + before.slice(end),
      { start, end },
    );
    if (!made.ok) return { ok: false, error: { code: made.error.code, index } };
  }
  return { ok: true, value: null };
}
