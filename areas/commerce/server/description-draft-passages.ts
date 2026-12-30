import { replaceUniquePassage } from "@kiji-kinetics/collaboration";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  ProductDescriptionCrdtError,
  ProductDescriptionDoc,
} from "@kiji-kinetics/product-description-crdt";

/**
 * The changes of a product description draft by an operation (FND-12): each
 * one replaces one exact passage of the description. The room makes them on
 * the stored document, and the card makes them on a copy to find the refusal
 * of now.
 */

/** One change: the passage as the draft holds it, and the text in its place. */
export type DescriptionPassage = Readonly<{
  oldText: string;
  newText: string;
}>;

/** One call holds at most this many changes. */
export const DESCRIPTION_DRAFT_CHANGES_LIMIT = 20;

/** `index`: the change of the list that the draft refused. */
type DescriptionPassageError = Readonly<{
  code: ProductDescriptionCrdtError["code"] | "passage_conflict";
  index: number;
}>;

/**
 * Makes each change of a list on the document, in the order of the list: a
 * later change sees the text that an earlier one left. A passage must be in
 * the description exactly one time. An empty passage names an empty
 * description. The caller stores nothing when one change fails.
 */
export function replaceDescriptionPassages(
  document: ProductDescriptionDoc,
  edits: readonly DescriptionPassage[],
): Result<null, DescriptionPassageError> {
  for (const [index, edit] of edits.entries()) {
    const replaced = replaceUniquePassage(
      document.read(),
      edit.oldText,
      edit.newText,
    );
    if (replaced === null)
      return { ok: false, error: { code: "passage_conflict", index } };
    const made = document.edit(replaced.text, replaced.range);
    if (!made.ok) return { ok: false, error: { code: made.error.code, index } };
  }
  return { ok: true, value: null };
}
