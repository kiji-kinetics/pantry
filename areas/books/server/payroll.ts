// The wages of the shop in the books (Plan 110 phase 7, part 2). A payroll
// program gives the totals of each pay run as a CSV file; Pantry calculates
// no pay. The file is a document (`payroll_file`), and each run posts one
// entry with the run as its source, so the same file again posts nothing:
//   給料手当                 the gross wages (debit)
//   預り金 · 源泉所得税       the income tax that the shop withheld (credit)
//   預り金 · 社会保険料       the employees' social insurance (credit)
//   預り金 · 住民税           the resident tax that the shop withheld (credit)
//   普通預金 or 未払金        the net pay: paid from a bank account, or owed (credit)
// The Japan chart has each account; the three sub-accounts of 預り金 come
// with the first run.
import type { LedgerLineInput } from "@kiji-kinetics/ledger-contracts";
import type {
  BooksPayrollRequest,
  BooksPayrollResult,
} from "@kiji-kinetics/area-books-contract/ui/statements";

import {
  ensureSubAccount,
  failure,
  personActor,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { bindSetUpBooks, type BooksReceiptFile } from "./receipts";
import { decodeCsvFile, readPayrollFile } from "./statement-files";

/** The source kind of the entry of a pay run; its id is the run. */
const PAYROLL_SOURCE = "payroll";

const WITHHELD = "deposits_received";

/** The sub-accounts of 預り金 that a run credits. */
const WITHHELD_SUBS = {
  withheldTax: {
    code: "withholding_tax",
    nameJa: "源泉所得税",
    nameEn: "Withholding tax",
  },
  socialInsurance: {
    code: "social_insurance",
    nameJa: "社会保険料",
    nameEn: "Social insurance",
  },
  residentTax: {
    code: "resident_tax",
    nameJa: "住民税",
    nameEn: "Resident tax",
  },
} as const;

/**
 * Posts each pay run of a payroll file, for the admin who uploads it. A run
 * that is in the books already posts nothing.
 */
export async function postPayroll(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    file: BooksReceiptFile;
    request: BooksPayrollRequest;
  }>,
): Promise<BooksResult<BooksPayrollResult>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId, state } = bound.value;
  const text = decodeCsvFile(input.file.bytes);
  if (text === null)
    return {
      ok: false,
      error: { code: "payroll_encoding_unknown", status: 422 },
    };
  const read = readPayrollFile(text);
  if (!read.ok) return { ok: false, error: { code: read.code, status: 422 } };
  const { paidFrom } = input.request;
  const net: Pick<LedgerLineInput, "accountCode" | "subAccountCode"> =
    paidFrom.kind === "bank"
      ? {
          accountCode: "ordinary_deposits",
          subAccountCode: paidFrom.subAccountCode,
        }
      : { accountCode: "other_payables" };
  const parent = state.accounts.find((each) => each.code === WITHHELD);
  if (parent === undefined)
    return { ok: false, error: { code: "books_account_missing", status: 409 } };
  for (const sub of Object.values(WITHHELD_SUBS)) {
    const added = await ensureSubAccount(ledger, booksId, parent, {
      ...sub,
      role: "other",
    });
    if (!added.ok) return added;
  }
  const actor = personActor(input.userId);
  const document = await ledger.addDocument(booksId, {
    ...input.file,
    kind: "payroll_file",
    actor,
  });
  if (!document.ok) return { ok: false, error: failure(document) };
  const result: BooksPayrollResult = {
    documentId: document.value.documentId,
    posted: 0,
    inBooks: 0,
    runs: [],
  };
  const runs: BooksPayrollResult["runs"][number][] = [];
  let posted = 0;
  let inBooks = 0;
  for (const run of read.runs) {
    const source = { kind: PAYROLL_SOURCE, id: run.runId };
    const earlier = await ledger.listEntries(booksId, {
      sourceKind: source.kind,
      sourceId: source.id,
    });
    if (!earlier.ok) return { ok: false, error: failure(earlier) };
    const first = earlier.value.entries[0];
    if (first !== undefined) {
      inBooks += 1;
      runs.push({ ...run, entryId: first.entryId });
      continue;
    }
    const withheld = (
      Object.keys(WITHHELD_SUBS) as (keyof typeof WITHHELD_SUBS)[]
    )
      .filter((part) => run[part] > 0)
      .map((part): LedgerLineInput => ({
        accountCode: WITHHELD,
        subAccountCode: WITHHELD_SUBS[part].code,
        side: "credit",
        amount: run[part],
        memo: WITHHELD_SUBS[part].nameJa,
      }));
    const entry = await ledger.post(booksId, {
      bookDate: run.payDate,
      source,
      memo: `給与 ${run.runId}`,
      actor,
      documentIds: [document.value.documentId],
      lines: [
        {
          accountCode: "salaries",
          side: "debit",
          amount: run.gross,
          memo: "総支給額",
        },
        ...withheld,
        ...(run.net === 0
          ? []
          : [
              {
                ...net,
                side: "credit" as const,
                amount: run.net,
                memo: "差引支給額",
              },
            ]),
      ],
    });
    if (!entry.ok) return { ok: false, error: failure(entry) };
    posted += 1;
    runs.push({ ...run, entryId: entry.value.entryId });
  }
  return { ok: true, value: { ...result, posted, inBooks, runs } };
}
