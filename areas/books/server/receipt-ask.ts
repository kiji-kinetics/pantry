// The question of Sous Chef for a missing receipt (Plan 110 phase 7). After
// an upload of a statement, each line of the file that has no entry (its
// row waits) gets one question, from Books and not from a model: a line of
// a card asks the card's holder, in the app's direct message in Slack when
// the holder has a link, else in the operations channel; a bank line, or a
// line of a card with no holder, asks the admins and the owner in the
// operations channel. The lines of one upload for one person go in one
// message. Each line keeps a mark once its message went out
// (`books_receipt_ask`), so a second upload, a retry or a second worker
// asks nothing more. A reply is an ordinary Sous Chef turn: `ledger_read`
// view `open_lines` names the lines, and `ledger_draft_propose` with
// `statementLineId` stages the expense on the line's row.
//
// Cost: one Slack call for each person and upload that has lines with no
// entry, one time; no cron, alarm, poll or queue.
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Language } from "@kiji-kinetics/std/language";
import { errorMessage } from "@kiji-kinetics/std";
import { memberMessages } from "@kiji-kinetics/conversation/member-message";
import { slackIdentityLinks } from "@kiji-kinetics/conversation/actors/action-mutation-execution";
import {
  listOrganisationMembers,
  roleMayConfigure,
  roleMayOperate,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { readOperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { LedgerInvoiceState } from "@kiji-kinetics/ledger-contracts";
import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  BooksReceiptAsk,
  BooksStatementAccount,
  BooksStatementLine,
} from "@kiji-kinetics/area-books-contract/ui/statements";

import {
  markReceiptAsks,
  readCardHolders,
  readReceiptAsks,
  type ReceiptAsk,
} from "./data/receipt-asks";
import { purchaseInvoiceState } from "./invoice-state";
import type { BooksScope } from "./ledger-scope";

/** The members that a holder may be: an operator, an admin or the owner. */
export async function cardHolderCandidates(
  scope: Pick<BooksScope, "db" | "organisationId">,
): Promise<readonly OrganisationMember[]> {
  const members = await listOrganisationMembers({
    db: scope.db,
    organisationId: scope.organisationId,
  });
  return members.filter((member) => roleMayOperate(member.role));
}

/** Whom Sous Chef asks for the receipt of a line of an account. */
type Asked =
  | Readonly<{ kind: "holder"; member: OrganisationMember }>
  | Readonly<{ kind: "admins"; members: readonly OrganisationMember[] }>;

function askedFor(
  account: Pick<BooksStatementAccount, "kind" | "subAccountCode">,
  holders: ReadonlyMap<string, string>,
  members: readonly OrganisationMember[],
): Asked {
  const holderId =
    account.kind === "card" ? holders.get(account.subAccountCode) : undefined;
  const holder = members.find((member) => member.userId === holderId);
  return holder === undefined
    ? {
        kind: "admins",
        members: members.filter((member) => roleMayConfigure(member.role)),
      }
    : { kind: "holder", member: holder };
}

/**
 * Asks for the receipts of the lines of an upload that wait, one time. A
 * line that Sous Chef asked about before is left out. A message that did
 * not go out keeps no mark, so the next upload of a file with the line asks
 * again. It never fails the upload: a fault is traced.
 */
export async function askForMissingReceipts(
  scope: BooksScope &
    Readonly<{ env: Env; execution: OrganisationExecutionScope }>,
  input: Readonly<{
    account: BooksStatementAccount;
    month: string;
    lines: readonly BooksStatementLine[];
    invoiceStates: readonly LedgerInvoiceState[];
    now: number;
  }>,
): Promise<void> {
  const waiting = input.lines.filter((line) => line.state === "waiting");
  if (waiting.length === 0) return;
  try {
    const asked = await readReceiptAsks(
      scope.db,
      scope.organisationId,
      waiting.map((line) => line.lineId),
    );
    const lines = waiting.filter((line) => !asked.has(line.lineId));
    if (lines.length === 0) return;
    const [holders, members] = await Promise.all([
      readCardHolders(scope.db, scope.organisationId),
      cardHolderCandidates(scope),
    ]);
    const whom = askedFor(input.account, holders, members);
    const people = whom.kind === "holder" ? [whom.member] : whom.members;
    const owner =
      members.find((member) => member.role === "owner") ?? people[0];
    if (owner === undefined) return;
    const sent = await memberMessages.use()(scope.env, scope.execution, {
      messageKey: `books_receipt_ask:${lines
        .map((line) => line.lineId)
        .sort()
        .join(",")}`,
      members: people.map((member) => ({
        userId: member.userId,
        name: member.displayName,
      })),
      direct: whom.kind === "holder",
      // The admins read the language of the owner: the Organisation has no
      // language of its own.
      languageOf: whom.kind === "holder" ? whom.member.userId : owner.userId,
      text: (language, names) =>
        receiptAskText(language, {
          names,
          account: input.account,
          lines,
          invoiceStates: input.invoiceStates,
        }),
    });
    if (sent.kind !== "sent") return;
    await markReceiptAsks(
      scope.db,
      scope.organisationId,
      lines.map((line): ReceiptAsk => ({
        lineId: line.lineId,
        askedUserId: whom.kind === "holder" ? whom.member.userId : null,
        channel: sent.channel,
        askedAt: input.now,
      })),
    );
    await scope.changed?.(input.month);
  } catch (error) {
    traceWarn("books.receipt_ask_failed", {
      requestId: newRequestId(),
      organisationId: scope.organisationId,
      detail: errorMessage(error),
    });
  }
}

/**
 * The question of each line that waits, for the page: whom Sous Chef asked
 * and when, or why nobody was asked. A line that does not wait has none.
 */
export async function receiptAsksOf(
  scope: BooksScope,
  account: BooksStatementAccount,
  lines: readonly Readonly<{
    lineId: string;
    state: BooksStatementLine["state"];
  }>[],
): Promise<ReadonlyMap<string, BooksReceiptAsk>> {
  const waiting = lines.filter((line) => line.state === "waiting");
  if (waiting.length === 0) return new Map();
  const [asked, holders, members] = await Promise.all([
    readReceiptAsks(
      scope.db,
      scope.organisationId,
      waiting.map((line) => line.lineId),
    ),
    readCardHolders(scope.db, scope.organisationId),
    cardHolderCandidates(scope),
  ]);
  const nameOf = (userId: string | null) =>
    userId === null
      ? null
      : (members.find((member) => member.userId === userId)?.displayName ??
        null);
  const whom = askedFor(account, holders, members);
  const holderName = whom.kind === "holder" ? whom.member.displayName : null;
  const notAsked = waiting.some((line) => !asked.has(line.lineId))
    ? await reachOf(scope, whom)
    : "not_sent";
  return new Map(
    waiting.map((line): [string, BooksReceiptAsk] => {
      const ask = asked.get(line.lineId);
      return [
        line.lineId,
        ask === undefined
          ? { kind: "not_asked", reason: notAsked, name: holderName }
          : {
              kind: "asked",
              name: nameOf(ask.askedUserId),
              askedAt: new Date(ask.askedAt).toISOString(),
              channel: ask.channel,
            },
      ];
    }),
  );
}

/**
 * Why a line that waits has no question: nobody can get one (no Slack link
 * of the holder and no operations channel), or the message did not go out.
 */
async function reachOf(
  scope: BooksScope,
  whom: Asked,
): Promise<"no_channel" | "not_sent"> {
  const destination = await readOperationsDestination(
    scope.db,
    scope.organisationId,
  );
  if (destination.ok) return "not_sent";
  if (whom.kind === "admins") return "no_channel";
  const links = await slackIdentityLinks
    .use()
    .linkedSlackUserIds(scope.db, scope.organisationId, whom.member.userId);
  return links.length === 0 ? "no_channel" : "not_sent";
}

/**
 * The text of the question in English or Japanese: the account, each line
 * with its date, text and amount, what the person can answer, and the rule
 * of the input tax with no receipt.
 */
function receiptAskText(
  language: Language,
  input: Readonly<{
    names: string;
    account: Pick<BooksStatementAccount, "nameJa" | "nameEn" | "kind">;
    lines: readonly Pick<BooksStatementLine, "date" | "text" | "amount">[];
    invoiceStates: readonly LedgerInvoiceState[];
  }>,
): string {
  const smallAmount = input.lines.some(
    (line) =>
      purchaseInvoiceState(input.invoiceStates, {
        bookDate: line.date,
        total: Math.abs(line.amount),
        registrationNumber: null,
        hasPaper: false,
      }) === "small_amount",
  );
  const list = input.lines
    .map(
      (line) =>
        `• ${dateWords(language, line.date)} · ${line.text} · ¥${Math.abs(line.amount).toLocaleString("en-US")}`,
    )
    .join("\n");
  if (language === "ja")
    return [
      `${input.names}：${input.account.nameJa}の次の${input.lines.length}件の明細に、帳簿の仕訳がありません。Sous Chef が領収書をお願いします。`,
      list,
      "この会話でアプリをメンションして答えてください。領収書の写真を送るか、領収書がないときは「領収書なし」と、支払先と目的を書いてください（例：「領収書なし、さくら花店に店頭の花の代金」）。",
      `領収書がないと、仕入税額は控除されません（控除不可）。${smallAmount ? `${BOOKS_SMALL_AMOUNT_LIMIT.toLocaleString("ja-JP")}円未満の明細は少額特例の対象です。` : ""}`,
    ].join("\n");
  return [
    `${input.names}: ${input.lines.length === 1 ? "this line" : `these ${input.lines.length} lines`} of ${input.account.nameEn} ${input.lines.length === 1 ? "has" : "have"} no entry in the books. Sous Chef asks for the receipt.`,
    list,
    'Answer in this conversation and mention the app: send a photo of the receipt, or, if there is no receipt, write "No receipt" with the payee and the purpose, for example "No receipt, paid to Sakura Florist for flowers for the counter".',
    `With no receipt, the input tax is not deducted (控除不可).${smallAmount ? ` A line under ¥${BOOKS_SMALL_AMOUNT_LIMIT.toLocaleString("en-US")} is the exception: the small-amount rule (少額特例) covers the shop.` : ""}`,
  ].join("\n");
}

function dateWords(language: Language, date: string): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(
    language === "ja" ? "ja-JP" : "en-GB",
    { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" },
  );
}
