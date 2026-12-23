import {
  takesNoReplies,
  type EmailReplyHeadline,
  type InboxConversations,
  type InboxUnansweredThread,
} from "@kiji-kinetics/control-api";
import {
  authorizeMailSource,
  mailboxAwaitsReconnect,
} from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import {
  listIntegrationAccounts,
  type IntegrationAccount,
} from "@kiji-kinetics/connections/data/integration-account";
import {
  memberControlAuthority,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseIntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { errorMessage } from "@kiji-kinetics/std";
import { resolveConnectorGmailAccess } from "../actors/connector-email-evaluation";
import {
  readEmailMailboxAccount,
  readMailboxIngressPolicy,
} from "../data/email-mailbox";
import {
  listEmailReviewProjections,
  type EmailReviewProjection,
} from "../data/email-review";
import { extractMailbox } from "../mail/gmail-adapter";
import { GMAIL_MAILBOX } from "../mail/gmail-mail-adapter";
import { readWhatsAppConversations } from "../whatsapp/conversations";
import { readEmailReplyHeadlines } from "./reply-headlines";

const EMAIL_REVIEW_LIMIT = 100;
const UNANSWERED_THREAD_LIMIT = 10;

/** The email of the Inbox: the reply drafts, and the mail with no reply. */
type InboxEmail =
  | Readonly<{
      kind: "read";
      reviews: readonly EmailReviewProjection[];
      /** By proposal. */
      headlines: ReadonlyMap<string, EmailReplyHeadline>;
      unanswered: readonly InboxUnansweredThread[];
      /** A bound stopped the list, so older mail may wait too. */
      truncated: boolean;
      mailboxes: InboxMailboxes;
    }>
  | Readonly<{ kind: "failed" }>;

/** How many mailboxes the list covers, and how many it leaves out. */
type InboxMailboxes = Readonly<{
  read: number;
  /** The person may not read them, or they only send. */
  closed: number;
  /** They wait for a new sign-in, or their mail service did not answer. */
  unreachable: number;
}>;

/**
 * The conversations of the Inbox that a member may read (Plan 83). Each
 * source is read under its own authority, and a source that fails does not
 * hide the other. The Inbox page and the agent's read (FND-12) use it.
 */
export async function readInboxConversations(
  env: Env,
  reader: MemberReader,
): Promise<
  Readonly<{ email: InboxEmail; whatsapp: InboxConversations["whatsapp"] }>
> {
  const [email, whatsapp] = await Promise.all([
    readInboxEmail(env, reader).catch(failedSource.bind(null, "email")),
    readWhatsAppConversations(env, reader).catch(
      failedSource.bind(null, "whatsapp"),
    ),
  ]);
  return { email, whatsapp };
}

function failedSource(
  source: string,
  error: unknown,
): Readonly<{ kind: "failed" }> {
  traceWarn("inbox_conversations.source_failed", {
    requestId: newRequestId(),
    code: source,
    reason: errorMessage(error),
  });
  return { kind: "failed" };
}

/** Replies of the mailboxes that the person may read. Others do not list. */
async function readInboxEmail(
  env: Env,
  reader: MemberReader,
): Promise<InboxEmail> {
  const reviews = await listEmailReviewProjections({
    db: reader.executionScope.database,
    organisationId: reader.organisationId,
    limit: EMAIL_REVIEW_LIMIT,
  });
  const authority = await memberControlAuthority(reader);
  if (authority === null)
    return {
      kind: "read",
      reviews: [],
      headlines: new Map(),
      unanswered: [],
      truncated: false,
      mailboxes: { read: 0, closed: 0, unreachable: 0 },
    };
  const readable = new Map<string, boolean>();
  const mayRead = async (raw: string): Promise<boolean> => {
    const known = readable.get(raw);
    if (known !== undefined) return known;
    const accountId = parseIntegrationAccountId(raw);
    const allowed =
      accountId.ok &&
      (await authorizeMailSource(env, authority, accountId.value)) !== null;
    readable.set(raw, allowed);
    return allowed;
  };
  const shown: EmailReviewProjection[] = [];
  for (const review of reviews)
    if (
      review.kind === "gmail_reply" &&
      (await mayRead(review.integrationAccountId))
    )
      shown.push(review);
  const headlines = await readEmailReplyHeadlines(env, reader, shown);
  // The mail reads follow the draft reads, so each mailbox is asked again.
  readable.clear();
  const mailboxes = { read: 0, closed: 0, unreachable: 0 };
  const unanswered: InboxUnansweredThread[] = [];
  let truncated = reviews.length === EMAIL_REVIEW_LIMIT;
  for (const account of await listIntegrationAccounts({
    db: reader.executionScope.database,
    organisationId: reader.organisationId,
  })) {
    if (account.provider !== "gmail" || account.lifecycle.kind === "revoked")
      continue;
    const accountId = account.integrationAccountId;
    if (!(await mayRead(accountId))) {
      if (await mailboxAwaitsReconnect(env, authority, accountId))
        mailboxes.unreachable += 1;
      else mailboxes.closed += 1;
      continue;
    }
    const mail = await readUnansweredThreads(env, reader, account);
    if (mail === null) {
      mailboxes.unreachable += 1;
      continue;
    }
    mailboxes.read += 1;
    truncated ||= mail.truncated;
    unanswered.push(...mail.threads);
  }
  return {
    kind: "read",
    reviews: shown,
    headlines,
    unanswered,
    truncated,
    mailboxes,
  };
}

type UnansweredThreads = Readonly<{
  threads: readonly InboxUnansweredThread[];
  truncated: boolean;
}>;

/**
 * A mailbox with no agent has no drafts, so its new mail lists itself. Gmail
 * holds the mail, and each read asks it again. The thread read costs one Gmail
 * call for each thread, so one read names only the newest threads. Mail from a
 * sender that takes no replies waits for nobody, so it does not list. Null
 * when the mailbox or Gmail did not answer.
 */
async function readUnansweredThreads(
  env: Env,
  { executionScope, organisationId }: MemberReader,
  { integrationAccountId }: IntegrationAccount,
): Promise<UnansweredThreads | null> {
  const target = {
    db: executionScope.database,
    organisationId,
    integrationAccountId,
  };
  const policy = await readMailboxIngressPolicy({
    ...target,
    connectedAt: Date.now(),
  });
  if (policy.kind === "enabled") return { threads: [], truncated: false };
  const mailbox = await readEmailMailboxAccount(target);
  if (!mailbox.ok) return null;
  const access = await resolveConnectorGmailAccess({
    env,
    organisationId,
    integrationAccountId,
    now: Date.now(),
    fetcher: runtimeFetch,
  });
  if (!access.ok) return null;
  const page = await GMAIL_MAILBOX.reads.browseInbox({
    accessToken: access.value,
    label: "INBOX",
    query: "",
    pageToken: null,
    fetcher: runtimeFetch,
  });
  if (!page.ok) return null;
  const threadIds = new Set(
    page.value.messages.map((message) => message.threadId),
  );
  const read = await Promise.all(
    [...threadIds].slice(0, UNANSWERED_THREAD_LIMIT).map((threadId) =>
      GMAIL_MAILBOX.reads.readConversation({
        accessToken: access.value,
        threadId,
        fetcher: runtimeFetch,
      }),
    ),
  );
  const address = mailbox.value.observedAddress.toLowerCase();
  const threads: InboxUnansweredThread[] = [];
  let truncated =
    threadIds.size > UNANSWERED_THREAD_LIMIT ||
    page.value.nextPageToken !== null;
  for (const thread of read) {
    // A thread that Gmail did not give may wait too.
    if (!thread.ok) truncated = true;
    const newest = thread.ok ? thread.value.at(-1) : undefined;
    const sender = extractMailbox(newest?.from ?? "")?.toLowerCase() ?? "";
    if (newest === undefined || sender === address || takesNoReplies(sender))
      continue;
    threads.push({
      integrationAccountId,
      threadId: newest.threadId,
      senderName:
        newest.from.replace(/\s*<[^<>]*>\s*$/u, "").trim() || newest.from,
      subject: newest.subject,
      receivedAt: newest.receivedAt,
    });
  }
  return { threads, truncated };
}
