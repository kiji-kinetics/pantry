import {
  EMAIL_REPLY_SENDER_NAME_MAX,
  EMAIL_REPLY_SUBJECT_MAX,
  type EmailReplyHeadline,
  type MailInboxMessage,
} from "@kiji-kinetics/control-api";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { resolveConnectorGmailAccess } from "../actors/connector-email-evaluation";
import type { EmailReviewProjection } from "../data/email-review";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { authorizeMailSource } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import { GMAIL_MAILBOX } from "../mail/gmail-mail-adapter";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import {
  currentMemberReader,
  memberControlAuthority,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import type { Variant } from "@kiji-kinetics/type-utils";

const EMAIL_REPLY_HEADLINE_LIMIT = 10;

type ControlAuthority = Variant<RequestAuthority, "control">;
type MailboxThreads = Readonly<{
  accountId: IntegrationAccountId;
  threads: ReadonlyMap<string, readonly string[]>;
}>;
type MailboxHeadlines = Readonly<{
  accountId: IntegrationAccountId;
  sourcePin: string;
  headlines: ReadonlyMap<string, EmailReplyHeadline>;
}>;

export async function readEmailReplyHeadlines(
  env: Env,
  reader: MemberReader,
  reviews: readonly EmailReviewProjection[],
): Promise<ReadonlyMap<string, EmailReplyHeadline>> {
  const mailboxes = waitingThreads(reviews);
  if (mailboxes.length === 0) return new Map();
  const authority = await memberControlAuthority(reader);
  if (authority === null) return new Map();
  const read = await Promise.all(
    mailboxes.map(
      readMailboxHeadlines.bind(null, env, reader.organisationId, authority),
    ),
  );
  const current = await currentMemberReader(reader);
  if (current === null) return new Map();
  const liveAuthority = await memberControlAuthority(current);
  if (liveAuthority === null) return new Map();
  const standing = await Promise.all(
    read.map(mailboxStillReadable.bind(null, env, liveAuthority)),
  );
  const headlines = new Map<string, EmailReplyHeadline>();
  for (const mailbox of standing)
    if (mailbox !== null)
      for (const [proposalId, headline] of mailbox.headlines)
        headlines.set(proposalId, headline);
  return headlines;
}

function waitingThreads(
  reviews: readonly EmailReviewProjection[],
): readonly MailboxThreads[] {
  const mailboxes = new Map<string, Map<string, string[]>>();
  let threads = 0;
  for (const review of reviews) {
    if (
      review.kind !== "gmail_reply" ||
      review.lifecycleKind !== "awaiting_approval"
    )
      continue;
    const mailbox =
      mailboxes.get(review.integrationAccountId) ?? new Map<string, string[]>();
    const proposals = mailbox.get(review.backing.gmailThreadId);
    if (proposals !== undefined) {
      proposals.push(review.proposalId);
      continue;
    }
    if (threads === EMAIL_REPLY_HEADLINE_LIMIT) continue;
    threads += 1;
    mailbox.set(review.backing.gmailThreadId, [review.proposalId]);
    mailboxes.set(review.integrationAccountId, mailbox);
  }
  const waiting: MailboxThreads[] = [];
  for (const [raw, mailbox] of mailboxes) {
    const accountId = parseIntegrationAccountId(raw);
    if (accountId.ok)
      waiting.push({ accountId: accountId.value, threads: mailbox });
  }
  return waiting;
}

async function readMailboxHeadlines(
  env: Env,
  organisationId: OrganisationId,
  authority: ControlAuthority,
  mailbox: MailboxThreads,
): Promise<MailboxHeadlines | null> {
  const source = await authorizeMailSource(env, authority, mailbox.accountId);
  if (source === null) return null;
  const access = await resolveConnectorGmailAccess({
    env,
    organisationId,
    integrationAccountId: mailbox.accountId,
    now: Date.now(),
    fetcher: runtimeFetch,
  });
  if (!access.ok) return null;
  const threads = [...mailbox.threads];
  const read = await Promise.all(
    threads.map(readThreadHeadline.bind(null, access.value)),
  );
  const headlines = new Map<string, EmailReplyHeadline>();
  threads.forEach(([, proposalIds], index) => {
    const headline = read[index] ?? null;
    if (headline !== null)
      for (const proposalId of proposalIds) headlines.set(proposalId, headline);
  });
  return {
    accountId: mailbox.accountId,
    sourcePin: source.sourcePin,
    headlines,
  };
}

async function readThreadHeadline(
  accessToken: string,
  [threadId]: readonly [string, readonly string[]],
): Promise<EmailReplyHeadline | null> {
  const read = await GMAIL_MAILBOX.reads.readThreadHeadline({
    accessToken,
    threadId,
    fetcher: runtimeFetch,
  });
  return read.ok && read.value !== null ? replyHeadline(read.value) : null;
}

async function mailboxStillReadable(
  env: Env,
  authority: ControlAuthority,
  mailbox: MailboxHeadlines | null,
): Promise<MailboxHeadlines | null> {
  if (mailbox === null) return null;
  const live = await authorizeMailSource(env, authority, mailbox.accountId);
  return live !== null && live.sourcePin === mailbox.sourcePin ? mailbox : null;
}

function replyHeadline(message: MailInboxMessage): EmailReplyHeadline | null {
  const senderName = displayName(message.from).slice(
    0,
    EMAIL_REPLY_SENDER_NAME_MAX,
  );
  if (senderName.trim() === "") return null;
  return {
    senderName,
    subject: message.subject.trim().slice(0, EMAIL_REPLY_SUBJECT_MAX),
    receivedAt: message.receivedAt,
  };
}

function displayName(from: string): string {
  const bracketed = /^(.*?)\s*<([^<>]+)>\s*$/u.exec(from);
  if (bracketed === null) return from.trim();
  const name = (bracketed[1] ?? "").replaceAll('"', "").trim();
  return name === "" ? (bracketed[2] ?? "").trim() : name;
}
