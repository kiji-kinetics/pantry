// The office rule of the books (Plan 110): an admin or the owner adopts it
// on the Books page or on the agent's card. The rule is a text document of
// the books (kind `office_rule`) that names the business and the two people;
// from the day of its first version, a receipt photo has the business cycle
// and then about 7 business days. Each later version, such as new names, is
// a new document; its first day stays.
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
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
    now: number;
  }>,
): Promise<BooksResult<BooksOfficeRuleView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const before = await setUpState(ledger, booksId);
  if (!before.ok) return before;
  const today = ledgerLocalDate(
    new Date(input.now).toISOString(),
    before.value.timeZone,
  );
  const current = before.value.officeRule;
  const text = booksOfficeRuleText(input.request, {
    fromDate: current?.fromDate ?? today,
    revisedOn: current === null ? null : today,
  });
  const added = await ledger.addDocument(booksId, {
    kind: "office_rule",
    fileName: booksOfficeRuleFileName(today),
    contentType: "text/plain; charset=utf-8",
    actor: personActor(input.userId),
    bytes: new TextEncoder().encode(text),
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
