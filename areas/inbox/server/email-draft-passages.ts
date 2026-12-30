import type {
  EmailDraftCrdtError,
  EmailDraftDoc,
  EmailDraftField,
} from "@kiji-kinetics/email-draft-crdt";
import { replaceUniquePassage } from "@kiji-kinetics/collaboration";
import type { Result } from "@kiji-kinetics/kernel/result";

export type EmailDraftPassage = Readonly<{
  field: EmailDraftField;
  oldText: string;
  newText: string;
}>;

export const EMAIL_DRAFT_CHANGES_LIMIT = 20;

type EmailDraftPassageError = Readonly<{
  code: EmailDraftCrdtError["code"] | "passage_conflict";
  index: number;
}>;

export function replaceEmailDraftPassages(
  document: EmailDraftDoc,
  edits: readonly EmailDraftPassage[],
): Result<null, EmailDraftPassageError> {
  for (const [index, edit] of edits.entries()) {
    const replaced = replaceUniquePassage(
      document.readField(edit.field),
      edit.oldText,
      edit.newText,
    );
    if (replaced === null)
      return { ok: false, error: { code: "passage_conflict", index } };
    const made = document.edit(edit.field, replaced.text, replaced.range);
    if (!made.ok) return { ok: false, error: { code: made.error.code, index } };
  }
  return { ok: true, value: null };
}
