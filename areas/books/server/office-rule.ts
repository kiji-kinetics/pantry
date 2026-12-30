// The office rule of the books (Plan 110): an admin or the owner adopts it
// on the Books page or on the agent's card. The rule is a text document of
// the books (kind `office_rule`) that names the business and the two people;
// from the day of its first version, a receipt photo has the business cycle
// and then about 7 business days. Each later version, such as new names, is
// a new document; its first day stays.
import {
  ledgerDocumentId,
  ledgerLocalDate,
} from "@kiji-kinetics/ledger-contracts";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  booksOfficeRuleFileName,
  booksOfficeRuleText,
  type BooksOfficeRuleRequest,
  type BooksOfficeRuleView,
} from "@kiji-kinetics/area-books-contract/ui/office-rule";

import {
  boundLedger,
  failure,
  personActor,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState } from "./receipts";

/**
 * Keeps the rule with these names as the rule of the books. The same text
 * again is the same document: it changes nothing and tells no open page.
 */
export async function adoptOfficeRule(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    request: BooksOfficeRuleRequest;
    confirmedAt: number;
  }>,
): Promise<BooksResult<BooksOfficeRuleView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const before = await setUpState(ledger, booksId);
  if (!before.ok) return before;
  const confirmedAt = new Date(input.confirmedAt).toISOString();
  const today = ledgerLocalDate(confirmedAt, before.value.timeZone);
  const current = before.value.officeRule;
  const firstVersion = new TextEncoder().encode(
    booksOfficeRuleText(input.request, {
      fromDate: current?.fromDate ?? today,
      revisedOn: null,
    }),
  );
  if (current !== null) {
    const kept = await ledger.readDocument(
      booksId,
      ledgerDocumentId(await sha256Hex(firstVersion)),
    );
    if (!kept.ok && kept.code !== "document_not_found")
      return { ok: false, error: failure(kept) };
    if (
      kept.ok &&
      (kept.value.documentId === current.documentId ||
        kept.value.receivedAt >= confirmedAt)
    )
      return { ok: true, value: { officeRule: current } };
  }
  const added = await ledger.addDocument(booksId, {
    kind: "office_rule",
    fileName: booksOfficeRuleFileName(today),
    contentType: "text/plain; charset=utf-8",
    actor: personActor(input.userId),
    bytes:
      current === null
        ? firstVersion
        : new TextEncoder().encode(
            booksOfficeRuleText(input.request, {
              fromDate: current.fromDate,
              revisedOn: today,
            }),
          ),
  });
  if (!added.ok) return { ok: false, error: failure(added) };
  const after = await setUpState(ledger, booksId);
  if (!after.ok) return after;
  const officeRule = after.value.officeRule;
  // The other open pages read the books again: their sheet shows the rule.
  if (officeRule?.documentId !== current?.documentId)
    await scope.changed?.(null);
  return { ok: true, value: { officeRule } };
}
