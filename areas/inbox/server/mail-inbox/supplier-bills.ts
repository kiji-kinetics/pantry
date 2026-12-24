import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseCaseId,
  parseIntegrationAccountId,
  parseOrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { resolveOrganisationModelRouteAtScope } from "@kiji-kinetics/agent/models/route";
import { listAccessGrants } from "@kiji-kinetics/authority/data/access-grants";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { createCurrentSourceFlowLabel } from "@kiji-kinetics/authority/policy/index";
import { labelAllowsAudiences } from "@kiji-kinetics/authority/policy/information-flow/index";
import {
  BOOKS_INBOX_BILL_BYTE_LIMIT,
  BOOKS_INBOX_BILL_TYPES,
  booksInboxBills,
  type BooksInboxBillOutcome,
  type BooksInboxBillStage,
} from "@kiji-kinetics/area-books-contract/server/inbox-bills";

import {
  extractMailbox,
  type GmailMessageContent,
} from "../mail/gmail-adapter";
import { readGmailInferenceEligibility } from "./gmail-inference-eligibility";
import { readVerifiedMessageSender } from "./verified-sender";

/**
 * A supplier's bill that arrives by email (Plan 110 phase 3, 電子取引). The
 * mailbox agent names one attachment of an admitted message, and the books
 * keep it as a row that waits for a person, on account with the supplier
 * that the Inbox binds the sender to. For a sender with no link, the agent
 * names the supplier that the bill names; the row then says that the sender
 * is not linked to it, and a person checks the supplier. Only the attachment
 * goes to the books, read live from Gmail; the Inbox keeps no copy. A bill
 * never posts by itself: a person confirms it on the Books page.
 */
type MailboxAuthority = Variant<RequestAuthority, "agent_mailbox">;

/** What the stage of one bill answers the agent: a sentence, or a refusal. */
type BillStage = Result<string, string>;

export async function stageMailSupplierBill(
  input: Readonly<{
    env: Env;
    authority: MailboxAuthority;
    caseId: string;
    messageId: string;
    attachmentId: string;
    /**
     * The supplier that the bill names (its T-number or its name), as the
     * agent read it; it counts only for a sender with no link.
     */
    supplier: string | null;
    content: GmailMessageContent;
    /** The attachment's bytes, read live from Gmail. */
    readAttachment: () => Promise<Result<Uint8Array, string>>;
    now: number;
  }>,
): Promise<BillStage> {
  const attachment = input.content.attachments.find(
    (each) => each.attachmentId === input.attachmentId,
  );
  if (attachment === undefined)
    return refused("The attachment does not belong to this message.");
  const contentType = attachment.mimeType.toLowerCase().split(";")[0] ?? "";
  if (!BOOKS_INBOX_BILL_TYPES.includes(contentType))
    return refused(
      `The books keep a bill as a PDF or a JPEG, PNG or WebP image, and ${attachment.filename} (${attachment.mimeType}) is not one. Nothing changed. A person can add the bill on the Books page.`,
    );
  if (attachment.declaredBytes > BOOKS_INBOX_BILL_BYTE_LIMIT)
    return refused(tooLarge(attachment.filename));
  const organisationId = parseOrganisationId(input.authority.organisationId);
  const integrationAccountId = parseIntegrationAccountId(
    input.authority.integrationAccountId,
  );
  const caseId = parseCaseId(input.caseId);
  if (!organisationId.ok || !integrationAccountId.ok || !caseId.ok)
    return refused("The books cannot take this bill now. Nothing changed.");
  const scope = await OrganisationExecutionScope.resolve(
    input.env,
    organisationId.value,
  );
  if (!scope.ok)
    return refused("The books cannot take this bill now. Nothing changed.");
  const db = scope.value.database;
  const sender = await readVerifiedMessageSender({
    db,
    organisationId: organisationId.value,
    integrationAccountId: integrationAccountId.value,
    caseId: caseId.value,
    messageId: input.messageId,
  });
  const supplier = billSupplier(sender, input.supplier, input.content);
  if (!supplier.ok) return supplier;
  if (!(await billMayReachBooks(scope.value, input.authority)))
    return refused(
      "The people who may read this mailbox are not all the people who read the books, so its mail stays out of the books. Nothing changed. An owner can let the admins read the mailbox.",
    );
  const bytes = await input.readAttachment();
  if (!bytes.ok)
    return refused(`The attachment is unavailable: ${bytes.error}.`);
  if (bytes.value.length > BOOKS_INBOX_BILL_BYTE_LIMIT)
    return refused(tooLarge(attachment.filename));
  const staged = await booksInboxBills.use().stage({
    env: input.env,
    db,
    organisationId: organisationId.value,
    supplier: supplier.value,
    // Gmail's time of receipt, not the sender's Date header.
    receivedAt: Math.min(input.content.receivedAt ?? input.now, input.now),
    file: {
      bytes: bytes.value,
      contentType,
      fileName: attachment.filename.slice(0, 200),
    },
    reader: contentType.startsWith("image/")
      ? await photoReader(input.env, scope.value, input.authority, input.now)
      : null,
  });
  if (!staged.ok)
    return refused(
      staged.error === "books_not_set_up"
        ? "The shop has no books yet, so the bill stays in the mail. Nothing changed."
        : staged.error === "books_supplier_not_found"
          ? `${UNLINKED} No one supplier of the Supplier Directory has the T-number or the name "${input.supplier ?? ""}", so the books take no bill from this mail. Nothing changed. A person can add the bill on the Books page, or link the sender to a supplier in the Inbox.`
          : `The books refused the bill: ${staged.error}. Nothing changed.`,
    );
  return {
    ok: true,
    value: stagedText(staged.value, supplier.value.kind === "named"),
  };
}

const UNLINKED = "The sender of this message is not linked to a supplier.";

type BillSupplier = BooksInboxBillStage["supplier"];

/**
 * The supplier of a bill: the one of the sender's link; else, for a sender
 * with no link, the supplier that the bill names, with the sender's address
 * for the row. Books finds the named supplier in the Supplier Directory, and
 * a person checks it before the confirm. A sender whose verification cannot
 * be read stages nothing.
 */
function billSupplier(
  sender: Awaited<ReturnType<typeof readVerifiedMessageSender>>,
  named: string | null,
  content: GmailMessageContent,
): Result<BillSupplier, string> {
  if (sender.kind === "supplier")
    return {
      ok: true,
      value: { kind: "linked", supplierId: sender.endpoint.target.supplierId },
    };
  const senderAddress =
    content.headers.from === null ? null : extractMailbox(content.headers.from);
  if (sender.kind === "unreadable" || senderAddress === null)
    return refused(
      "The sender of this message cannot be checked now, so the books take no bill from it. Nothing changed.",
    );
  if (named === null)
    return refused(
      `${UNLINKED} Name the supplier that the bill names (its T-number or its name) to put the bill in the books for a person to check. If the bill names no supplier of the shop, nothing changes; a person can link the sender to a supplier in the Inbox.`,
    );
  return { ok: true, value: { kind: "named", named, senderAddress } };
}

function stagedText(outcome: BooksInboxBillOutcome, named: boolean): string {
  switch (outcome.kind) {
    case "staged":
      return `The bill waits on the Books page as a row for a person to check and confirm (row ${outcome.draftId}).${named ? " The sender is not linked to the supplier, so the person checks the supplier first." : ""}${outcome.read ? " Sous Chef reads the image once and fills the row." : " A person fills it in."} Nothing is posted yet.`;
    case "waiting":
      return `This bill waits on the Books page already (row ${outcome.draftId}). Nothing changed.`;
    case "in_books":
      return "This bill is in the books already: a person confirmed it. Nothing changed.";
    case "set_aside":
      return "A person set this bill aside on the Books page. Nothing changed.";
  }
}

function tooLarge(fileName: string): string {
  return `${fileName} is larger than 10 MB, and the books keep a bill of at most 10 MB. Nothing changed. A person can add a smaller copy on the Books page.`;
}

function refused(text: string): Readonly<{ ok: false; error: string }> {
  return { ok: false, error: text };
}

/**
 * Whether mail of this mailbox may go to the books (FND-07). The label of the
 * mailbox's content comes from the grants that let people read the mailbox;
 * the books are read by the owner and each admin, so each of the two roles
 * must be a reader of that label. A mailbox that only some people read keeps
 * its mail out of the books. The books take the bill as a row that a person
 * confirms, so no other step acts on the outside text.
 */
async function billMayReachBooks(
  scope: OrganisationExecutionScope,
  authority: MailboxAuthority,
): Promise<boolean> {
  const db = scope.database;
  const grants = await listAccessGrants({
    db,
    organisationId: scope.organisationId,
    lifecycle: "active",
  });
  if (!grants.ok) return false;
  const grantIds = grants.value
    .filter(
      (grant) =>
        grant.target.kind === "provider_resource" &&
        grant.target.capabilityId === CAPABILITY_KEYS.emailMailboxRead &&
        grant.target.integrationAccountId === authority.integrationAccountId &&
        grant.target.resourceScope === EMAIL_MAILBOX_RESOURCE_SCOPE,
    )
    .map((grant) => grant.grantId);
  const integrationAccountId = parseIntegrationAccountId(
    authority.integrationAccountId,
  );
  if (grantIds.length === 0 || !integrationAccountId.ok) return false;
  const label = await createCurrentSourceFlowLabel({
    kind: "integration_resource",
    db,
    organisationId: scope.organisationId,
    integrationAccountId: integrationAccountId.value,
    capabilityId: CAPABILITY_KEYS.emailMailboxRead,
    resourceScope: EMAIL_MAILBOX_RESOURCE_SCOPE,
    grantIds,
  });
  return (
    label.ok &&
    BOOKS_READERS.every((role) =>
      labelAllowsAudiences(label.value, [{ kind: "organisation_role", role }]),
    )
  );
}

/** The roles that read the books (BKS-01, Access). */
const BOOKS_READERS = ["owner", "admin"] as const;

/**
 * The mailbox agent as the reader of a photo bill, when mail may go to the
 * Organisation's present model (`readGmailInferenceEligibility`); else null,
 * and the row waits with no read.
 */
async function photoReader(
  env: Env,
  scope: OrganisationExecutionScope,
  authority: MailboxAuthority,
  now: number,
): Promise<MailboxAuthority | null> {
  const route = await resolveOrganisationModelRouteAtScope({ env, scope, now });
  if (!route.ok) return null;
  const eligibility = await readGmailInferenceEligibility({
    db: scope.database,
    organisationId: scope.organisationId,
    modelRoute: route.value,
    now,
  });
  return eligibility.kind === "eligible" ? authority : null;
}
