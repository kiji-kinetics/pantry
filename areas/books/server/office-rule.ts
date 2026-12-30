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
  if (officeRule?.documentId !== current?.documentId)
    await scope.changed?.(null);
  return { ok: true, value: { officeRule } };
}
