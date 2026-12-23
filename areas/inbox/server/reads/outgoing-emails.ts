import { mayReadOperationalEmailDraft } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import { memberControlAuthority } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import {
  listEmailOperationalProposalProjections,
  readEmailOperationalProposalProjection,
  type EmailOperationalProposalProjection,
} from "../data/email-operational";

const EMAILS = 40;

const EMAIL_STATES = [
  "awaiting_approval",
  "sent",
  "send_indeterminate",
  "rejected",
  "expired",
  "superseded",
  "revoked",
  "operator_attested_present",
  "operator_attested_absent",
] as const;

/**
 * The new emails that the agent wrote and a person approves. The Connector
 * holds the text and settles an expired draft when it shows one, so this read
 * gives the record of the draft and never opens its text.
 */
export const outgoingEmailsRead = defineRead({
  id: "outgoing_emails.read",
  title: { en: "Emails that wait to be sent", ja: "送信待ちのメール" },
  description:
    "Read the new emails that an agent wrote for a supplier or a customer and that a person must approve before they leave: who gets each one, its state and its version. Give emailId null for the newest ones, or one emailId for that email. awaiting_approval waits for an owner or an admin; send_indeterminate means that nobody knows if it left, and a person must check. It does not give the subject or the text: a person reads them in the Inbox. The list holds only the emails that this person may review. Answers to received mail are in inbox_conversations_read.",
  words: {
    en: "email waiting for approval, order email to the supplier, was the email sent, draft email, approve an email, outgoing mail, did the supplier get our email",
    ja: "承認待ちのメール、仕入先への発注メール、メールは送信されましたか、送信待ち、下書きのメール、メールの承認、送ったメール、まだ送っていないメール、エージェントが書いたメール",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    { emailId: orNull(RECORD_ID) },
    { additionalProperties: false },
  ),
  subject: ({ emailId }) => ({ type: "outgoing_email", id: emailId }),
  view: Type.Object(
    boundedList(
      "emails",
      Type.Object({
        emailId: RECORD_ID,
        accountId: RECORD_ID,
        caseId: RECORD_ID,
        to: Type.Object({
          kind: oneOf(["customer_contact", "supplier_contact", "self_test"]),
          recordId: orNull(RECORD_ID),
        }),
        state: oneOf(EMAIL_STATES),
        version: Type.Integer(),
        writtenAt: ISO_TIME,
        changedAt: ISO_TIME,
      }),
      EMAILS,
    ),
  ),
  run: async (context: ReadContext<Env>, { emailId }) => {
    const { database: db, organisationId } = context.scope;
    const authority = await memberControlAuthority(readerOf(context));
    if (authority === null) return { kind: "missing" };
    const listed =
      emailId === null
        ? await listEmailOperationalProposalProjections({
            db,
            organisationId,
            limit: EMAILS + 1,
          })
        : [
            await readEmailOperationalProposalProjection({
              db,
              organisationId,
              proposalId: emailId,
            }),
          ].filter((email) => email !== null);
    const accounts = new Map<string, Promise<boolean>>();
    const shown: EmailOperationalProposalProjection[] = [];
    for (const email of listed) {
      const account = email.integrationAccountId;
      const allowed =
        accounts.get(account) ??
        mayReadOperationalEmailDraft(context.env, authority, account);
      accounts.set(account, allowed);
      if (await allowed) shown.push(email);
    }
    if (emailId !== null && shown.length === 0) return { kind: "missing" };
    return {
      kind: "found",
      view: {
        emails: shown.slice(0, EMAILS).map((email) => ({
          emailId: email.proposalId,
          accountId: email.integrationAccountId,
          caseId: email.caseId,
          to: {
            kind: email.target.kind,
            recordId:
              email.target.customerId ?? email.target.supplierId ?? null,
          },
          state: email.lifecycleKind,
          version: email.currentVersion,
          writtenAt: isoTime(email.createdAt),
          changedAt: isoTime(email.updatedAt),
        })),
        more: listed.length > EMAILS,
      },
    };
  },
});
