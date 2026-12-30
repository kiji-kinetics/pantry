import { replaceUniquePassage } from "@kiji-kinetics/collaboration";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  ProductDescriptionCrdtError,
  ProductDescriptionDoc,
} from "@kiji-kinetics/product-description-crdt";

export type DescriptionPassage = Readonly<{
  oldText: string;
  newText: string;
}>;

export const DESCRIPTION_DRAFT_CHANGES_LIMIT = 20;

type DescriptionPassageError = Readonly<{
  code: ProductDescriptionCrdtError["code"] | "passage_conflict";
  index: number;
}>;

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
