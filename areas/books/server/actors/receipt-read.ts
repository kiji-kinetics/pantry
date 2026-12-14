// The Organisation part of the one-time read of a receipt (Plan 110, phase
// 5): after Add a receipt of a photo, Sous Chef reads the photo once in a
// Case of its own, under the Organisation's model route and budget, and Books
// fills the row that waits, or posts it when the rule of D4 allows. A read
// that fails leaves the row as it was, for a person.
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { encodeBase64 } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  loadOrganisationPolicyOrDefaultDeny,
  type PinnedSessionPolicy,
} from "@kiji-kinetics/authority/policy-snapshot";
import {
  digestModelRoute,
  resolveOrganisationModelRouteAtScope,
} from "@kiji-kinetics/agent/models/route";
import {
  runOneTimeRead,
  type OneTimeReadContext,
} from "@kiji-kinetics/conversation/actors/one-time-read";
import { turnMemoryReaderWithoutSubjects } from "@kiji-kinetics/area-brain-contract/server/memory/turn-memory";

import { readBooksView } from "../books";
import type { BooksScope } from "../ledger-scope";
import {
  fillReceiptRow,
  receiptReadPrompt,
  type ReceiptFill,
} from "../receipt-read";
import { readBooksDocumentFile } from "../receipts";
import type { TransientReceiptReadReply } from "./receipt-read-turn";

/** The most tokens that one read may use: the instructions, the photo and the answer. */
const READ_TOKENS = 12_000;
/** The photos that the model reads; a PDF waits for a person. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * The read of the photo of one row that waits: for the member who added it
 * (with the control session of the request), or for the mailbox agent that
 * staged a supplier's bill from the Inbox (no control session).
 */
export type BooksReceiptReadInput = Readonly<{
  organisationId: OrganisationId;
  draftId: string;
  documentId: string;
  authority: Variant<RequestAuthority, "control" | "agent_mailbox">;
  controlSessionId: ControlSessionId | null;
}>;

/** The Organisation actor as the upload route of the Books calls it. */
type BooksReceiptReadActor = PlacedActorRpc & {
  startBooksReceiptRead(
    input: BooksReceiptReadInput,
  ): Promise<Result<null, never>>;
};

/**
 * Asks the Organisation actor to read the photo of a row once, and answers
 * when the actor took the work. A start that fails leaves the row for a
 * person: a photo never stops an expense or a bill.
 */
export async function requestBooksReceiptRead(
  env: Env,
  input: Omit<BooksReceiptReadInput, "documentId"> &
    Readonly<{ documentIds: readonly string[] }>,
): Promise<boolean> {
  const { documentIds, ...read } = input;
  const documentId = documentIds[0];
  if (documentId === undefined) return false;
  try {
    const organisation =
      await requireActiveOrganisationActor<BooksReceiptReadActor>({
        env,
        organisationId: input.organisationId,
        now: Date.now(),
      });
    const started = await organisation.startBooksReceiptRead({
      ...read,
      documentId,
    });
    return started.ok;
  } catch {
    return false;
  }
}

export async function readBooksReceipt(
  context: OneTimeReadContext,
  input: BooksReceiptReadInput,
  changed?: BooksScope["changed"],
): Promise<Result<ReceiptFill["outcome"], Readonly<{ code: string }>>> {
  const { env, scope } = context;
  const books: BooksScope = {
    env,
    db: scope.database,
    organisationId: input.organisationId,
    changed,
  };
  const file = await readBooksDocumentFile(books, input.documentId);
  if (!file.ok) return refused(file.error.code);
  const contentType = file.value.headers.get("content-type") ?? "";
  if (!PHOTO_TYPES.includes(contentType))
    return refused("books_receipt_read_not_a_photo");
  const bytes = new Uint8Array(await file.value.arrayBuffer());
  const view = await readBooksView(books);
  if (!view.ok || view.value.state !== "set_up")
    return refused("books_not_set_up");
  const route = await resolveOrganisationModelRouteAtScope({
    env,
    scope,
    now: Date.now(),
  });
  if (!route.ok) return refused(route.error.code);
  const { snapshot } = await loadOrganisationPolicyOrDefaultDeny({
    bindings: { db: scope.database, kv: env.POLICY_KV },
    organisationId: input.organisationId,
    now: Date.now(),
  });
  const budget = snapshot.authz.maxBudget;
  if (
    budget === null ||
    budget.maxTokens === null ||
    budget.maxWallMs === null ||
    budget.maxTokens <= 0 ||
    budget.maxWallMs <= 0
  )
    return refused("books_receipt_read_budget_required");
  const allowanceTokens = Math.min(READ_TOKENS, budget.maxTokens);
  const policy: PinnedSessionPolicy = {
    version: snapshot.version,
    egress: snapshot.egress,
    authz: snapshot.authz,
    conversationRisk: snapshot.conversationRisk,
    modelRoute: route.value,
  };
  const modelRouteDigest = await digestModelRoute(route.value);
  const expenseAccounts = view.value.accounts.filter(
    (account) => account.kind === "expense",
  );
  const read = await runOneTimeRead<TransientReceiptReadReply>(context, {
    organisationId: input.organisationId,
    idPrefix: "books",
    operationId: crypto.randomUUID().replaceAll("-", ""),
    origin: "direct",
    purpose: "Books receipt read",
    objective:
      "Read one receipt photo of the books. Retain operation metadata only.",
    principal: { kind: "system", componentId: "books" },
    authority: input.authority,
    controlSessionId: input.controlSessionId,
    policy,
    // The read needs no Memory: no verified subject is in scope.
    memoryReader: turnMemoryReaderWithoutSubjects(),
    ownCaseOnly: true,
    completion: "Read one receipt of the books. The read was transient.",
    run: (turn) =>
      turn.session.runTransientReceiptRead({
        ...turn.identity,
        turnPrompt: receiptReadPrompt(expenseAccounts),
        receipt: {
          dataUrl: `data:${contentType};base64,${encodeBase64(bytes)}`,
          label: `receipt ${input.documentId}`,
        },
        allowanceTokens,
        maxWallMs: Math.min(60_000, turn.maxWallMs),
        maxBodyChars: 4_000,
        modelRouteDigest,
      }),
  });
  if (!read.ok) return read;
  const filled = await fillReceiptRow(books, {
    draftId: input.draftId,
    read: read.value.read,
    actor: {
      kind: "agent",
      id:
        input.authority.kind === "control"
          ? input.authority.userId
          : input.authority.mailboxBindingId,
    },
    now: new Date().toISOString(),
  });
  return filled.ok
    ? { ok: true, value: filled.value.outcome }
    : refused(filled.error.code);
}

function refused(code: string): Result<never, Readonly<{ code: string }>> {
  return { ok: false, error: { code } };
}
