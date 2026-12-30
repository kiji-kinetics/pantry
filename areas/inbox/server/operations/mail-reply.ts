import { authorizeMailSource } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  MAIL_REPLY_ATTACHMENT_BYTES,
  MAIL_REPLY_ATTACHMENT_COUNT,
  mailReplyAttachmentBlocked,
  parseMailReplyAttachments,
  parseMailReplyDocument,
  renderMailReplyHtml,
  renderMailReplyText,
  type MailReplyAttachment,
  type MailReplyDocument,
} from "@kiji-kinetics/control-api";
import { memberControlAuthority } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { BODY_LIMIT } from "@kiji-kinetics/mail-reply-crdt";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import {
  decodeCanonicalBase64,
  isNonBlankString,
  sha256Hex,
} from "@kiji-kinetics/std";
import { Type } from "typebox";
import { resolveConnectorGmailAccess } from "../actors/connector-email-evaluation";
import { readEmailMailboxAccount } from "../data/email-mailbox";
import { listEmailReviewProjections } from "../data/email-review";
import {
  buildGmailReplyRaw,
  deriveGmailReplyTarget,
  dispatchRfcMessageId,
  type GmailReplyAttachment,
  type GmailReplyTarget,
} from "../mail-inbox/reply-target";
import { extractMailbox } from "../mail/gmail-adapter";
import { GMAIL_MAILBOX } from "../mail/gmail-mail-adapter";

/**
 * One email reply that a person writes (Plan 83), as an operation (FND-12).
 * The person is the author and the sender. In the Inbox, the press on Send is
 * the decision. When the chat agent asks, the person who asked reads the
 * whole reply on a card and confirms it, so no reply leaves by the decision of
 * an agent. The recipient comes from the thread, never from the caller.
 *
 * The step sends through one mailbox, so the exit check names that mailbox
 * (`destination`), and a turn asks only with the right to propose replies for
 * it. The step runs with the mailbox rights of the person, as on the page.
 */

const ACCOUNT_ID = "^[A-Za-z0-9_:-]{1,128}$";
const THREAD_ID = "^[A-Za-z0-9_-]{1,256}$";
const REVIEW_LIMIT = 100;
/** The longest base64 text of the files of one reply. */
const ATTACHMENT_TEXT_LIMIT = Math.ceil(MAIL_REPLY_ATTACHMENT_BYTES / 3) * 4;

const LABELS = {
  mailbox: { en: "From", ja: "差出人" },
  to: { en: "To", ja: "宛先" },
  subject: { en: "Subject", ja: "件名" },
  reply: { en: "Reply", ja: "返信" },
  files: { en: "Files", ja: "添付ファイル" },
} as const satisfies Readonly<Record<string, Words>>;

const REFUSALS = {
  mail_reply_invalid: {
    status: 422,
    words: {
      en: "The reply has no text, or its text or its files are not valid. Nothing was sent.",
      ja: "返信の本文がないか、本文または添付ファイルが正しくありません。送信していません。",
    },
    agent: "Give the text of the reply in body. Give no document and no files.",
  },
  mail_reply_attachment_blocked: {
    status: 422,
    words: {
      en: "Gmail refuses a file of this type. Remove the file. Nothing was sent.",
      ja: "この種類のファイルはGmailで送信できません。ファイルを外してください。送信していません。",
    },
  },
  mail_reply_mailbox_missing: {
    status: 404,
    words: {
      en: "That mailbox is not connected, or you may not read its mail. Nothing was sent.",
      ja: "そのメールボックスは接続されていないか、あなたはそのメールを読めません。送信していません。",
    },
    agent: "Call mailboxes_read for the mailboxes. Do not guess an accountId.",
  },
  mail_reply_draft_waits: {
    status: 409,
    words: {
      en: "A reply draft waits for review on this thread. Decide that draft in the Inbox first. Nothing was sent.",
      ja: "このスレッドには確認待ちの返信の下書きがあります。先に受信トレイでその下書きを確認してください。送信していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  mail_reply_no_sender: {
    status: 409,
    words: {
      en: "This thread has no message from another person, so the reply has no recipient. Nothing was sent.",
      ja: "このスレッドには相手からのメールがないため、返信の宛先がありません。送信していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  mail_reply_no_recipient: {
    status: 409,
    words: {
      en: "The last message of this thread gives no address that a reply can go to. Nothing was sent.",
      ja: "このスレッドの最後のメールには返信できる宛先がありません。送信していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
} as const;

type Refusal = keyof typeof REFUSALS;

type Input = Readonly<{
  accountId: string;
  threadId: string;
  body: string | null;
  document: MailReplyDocument | null;
  attachments: readonly MailReplyAttachment[];
}>;

type Outcome = Readonly<{
  accountId: string;
  threadId: string;
  state: "sent" | "not_confirmed";
  providerMessageId: string | null;
}>;

/** The text and the files of a reply, or the refusal of its input. */
type Reply = Readonly<{
  text: string;
  html: string | undefined;
  files: readonly GmailReplyAttachment[];
  fileNames: readonly string[];
}>;

function replyOf(input: Input): Reply | OperationRefused<Refusal> {
  // A formatted reply gives its document. Both parts come from it, so the
  // text part says what the HTML part says.
  const document =
    input.document === null ? null : parseMailReplyDocument(input.document);
  if (input.document !== null && document === null)
    return refused("mail_reply_invalid");
  const text = document === null ? input.body : renderMailReplyText(document);
  if (!isNonBlankString(text) || text.length > BODY_LIMIT)
    return refused("mail_reply_invalid");
  const parsed = parseMailReplyAttachments(input.attachments);
  if (parsed === null) return refused("mail_reply_invalid");
  const files: GmailReplyAttachment[] = [];
  let remaining = MAIL_REPLY_ATTACHMENT_BYTES;
  for (const file of parsed) {
    if (mailReplyAttachmentBlocked(file.name))
      return refused("mail_reply_attachment_blocked");
    const bytes = decodeCanonicalBase64(file.data, remaining);
    if (bytes === null || bytes.byteLength === 0)
      return refused("mail_reply_invalid");
    remaining -= bytes.byteLength;
    files.push({ name: file.name, type: file.type.toLowerCase(), bytes });
  }
  return {
    text,
    html: document === null ? undefined : renderMailReplyHtml(document),
    files,
    fileNames: parsed.map(({ name }) => name),
  };
}

type StepContext = OperationCardContext<Env>;

function written(label: Words, text: string): OperationFact {
  return { label, before: null, after: text, written: true };
}

type Open =
  | Readonly<{
      kind: "open";
      accountId: IntegrationAccountId;
      address: string;
      accessToken: string;
      target: GmailReplyTarget;
      fetcher: typeof fetch;
    }>
  | OperationRefused<Refusal>
  | Readonly<{ kind: "unavailable" }>;

/**
 * The thread as it is now, for the person who acts: the mailbox, the access
 * to Gmail and the recipient that the thread gives. It sends nothing.
 */
async function openThread(
  { env, scope, actor, now, guard }: StepContext,
  { accountId, threadId }: Pick<Input, "accountId" | "threadId">,
): Promise<Open> {
  const id = parseIntegrationAccountId(accountId);
  if (!id.ok || actor.kind !== "person")
    return refused("mail_reply_mailbox_missing");
  const member = await memberControlAuthority({
    organisationId: scope.organisationId,
    executionScope: scope,
    membership: actor.member,
  });
  if (
    member === null ||
    (await authorizeMailSource(env, member, id.value)) === null
  )
    return refused("mail_reply_mailbox_missing");
  // A draft that waits answers this thread. Its review decides the reply.
  const reviews = await listEmailReviewProjections({
    db: scope.database,
    organisationId: scope.organisationId,
    limit: REVIEW_LIMIT,
  });
  for (const review of reviews)
    if (
      review.kind === "gmail_reply" &&
      review.integrationAccountId === id.value &&
      review.backing.gmailThreadId === threadId &&
      review.lifecycleKind === "awaiting_approval"
    )
      return refused("mail_reply_draft_waits");
  const mailbox = await readEmailMailboxAccount({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId: id.value,
  });
  if (!mailbox.ok) return refused("mail_reply_mailbox_missing");
  const fetcher = guard(runtimeFetch);
  const access = await resolveConnectorGmailAccess({
    env,
    organisationId: scope.organisationId,
    integrationAccountId: id.value,
    now,
    fetcher,
  });
  if (!access.ok) return { kind: "unavailable" };
  const mail = GMAIL_MAILBOX;
  const thread = await mail.reads.readConversation({
    accessToken: access.value,
    threadId,
    fetcher,
  });
  if (!thread.ok) return { kind: "unavailable" };
  const address = mailbox.value.observedAddress;
  let source: string | null = null;
  for (const message of thread.value)
    if (extractMailbox(message.from)?.toLowerCase() !== address.toLowerCase())
      source = message.messageId;
  if (source === null) return refused("mail_reply_no_sender");
  const headers = await mail.reads.readMessage({
    accessToken: access.value,
    messageId: source,
    fetcher,
  });
  if (!headers.ok) return { kind: "unavailable" };
  const target = deriveGmailReplyTarget({
    accountAddress: address,
    sourceMessageId: source,
    threadId,
    headers: headers.value.headers,
    policyVersion: 1,
    expiresAt: now,
  });
  if (!target.ok) return refused("mail_reply_no_recipient");
  return {
    kind: "open",
    accountId: id.value,
    address,
    accessToken: access.value,
    target: target.value,
    fetcher,
  };
}

export const mailReplySend = defineOperation({
  id: "mail_reply.send",
  title: { en: "Send a reply", ja: "返信を送信" },
  description:
    "Send one reply to the sender of a mail thread, from a mailbox of the shop, as a person does with Send in the Inbox. Use it when the person tells you what to answer. " +
    "Give accountId (from mailboxes_read) and threadId (from email_mailbox_search), and the whole text of the reply in body. Set document to null and attachments to an empty list: only the Inbox gives them. " +
    "Pantry takes the recipient and the subject from the thread. The person who asked reads the reply on a card and confirms it: nothing is sent before that, so do not say that it is sent. " +
    "The shop refuses a thread on which a reply draft waits for review. state not_confirmed: Gmail did not confirm the reply, and Pantry does not send it again; the person looks in the Sent folder.",
  input: Type.Unsafe<Input>({
    type: "object",
    properties: {
      accountId: { type: "string", pattern: ACCOUNT_ID },
      threadId: { type: "string", pattern: THREAD_ID },
      body: textLimit({ type: ["string", "null"], maxLength: BODY_LIMIT }),
      document: { type: ["object", "null"] },
      attachments: {
        type: "array",
        maxItems: MAIL_REPLY_ATTACHMENT_COUNT,
        items: {
          type: "object",
          properties: {
            name: textLimit({ type: "string", minLength: 1, maxLength: 255 }),
            type: textLimit({ type: "string", minLength: 1, maxLength: 255 }),
            data: textLimit(
              {
                type: "string",
                minLength: 1,
                maxLength: ATTACHMENT_TEXT_LIMIT,
              },
              "utf8_bytes",
            ),
          },
          required: ["name", "type", "data"],
          additionalProperties: false,
        },
      },
    },
    required: ["accountId", "threadId", "body", "document", "attachments"],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      threadId: Type.String({ pattern: THREAD_ID }),
      /** `not_confirmed`: Gmail gave no answer, and its Sent mail has none. */
      state: oneOf(["sent", "not_confirmed"]),
      providerMessageId: Type.Union([
        Type.String({ pattern: "^[!-~]{1,256}$" }),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  check: (input) => {
    const reply = replyOf(input);
    return "kind" in reply ? reply.code : null;
  },
  refusals: REFUSALS,
  subject: ({ threadId }) => ({ type: "mail_thread", id: threadId }),
  authority: {
    capability: CAPABILITY_KEYS.inboxMailReplySend,
    role: "admin",
    readRole: "admin",
  },
  // The reply leaves the Organisation for the sender of the thread. The card
  // goes to the person who asked, who may read the mailbox.
  content: {
    scope: EMAIL_MAILBOX_RESOURCE_SCOPE,
    reaches: "outside",
    readers: "asker",
  },
  destination: ({ accountId }) => ({
    integrationAccountId: accountId,
    turnCapability: CAPABILITY_KEYS.emailReplyPropose,
  }),
  // A message to a person outside the shop, and nothing takes it back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "email_mailbox_search",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const reply = replyOf(input);
    if ("kind" in reply) return reply;
    const open = await openThread(context, input);
    if (open.kind === "refused") return open;
    if (open.kind === "unavailable")
      throw new Error("The mail thread could not be read");
    // An address, a subject and the reply are text of people: each is a value.
    return {
      kind: "card",
      facts: [
        written(LABELS.mailbox, open.address),
        written(LABELS.to, open.target.to),
        written(LABELS.subject, open.target.subject),
        written(LABELS.reply, reply.text),
        ...(reply.fileNames.length === 0
          ? []
          : [written(LABELS.files, reply.fileNames.join(", "))]),
      ],
    };
  },
  say: {
    en: ({ state }) =>
      state === "sent"
        ? "The reply is sent."
        : "Gmail did not confirm the reply. Look in the Sent folder before you write it again.",
    ja: ({ state }) =>
      state === "sent"
        ? "返信を送信しました。"
        : "Gmailから送信の確認が取れませんでした。もう一度書く前に、送信済みフォルダを確認してください。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Outcome, Refusal>> => {
    const reply = replyOf(input);
    if ("kind" in reply) return reply;
    const open = await openThread(context, input);
    if (open.kind !== "open") return open;
    const { accountId, threadId } = input;
    const { accessToken, fetcher } = open;
    const mail = GMAIL_MAILBOX;
    // The Message-ID comes from the key of the call. A second run of the same
    // call finds the reply of the first run and sends nothing.
    const rfcMessageId = dispatchRfcMessageId(
      `person_${(await sha256Hex(context.key)).slice(0, 32)}`,
      1,
      open.address,
    );
    const done = (state: Outcome["state"], providerMessageId: string | null) =>
      ({
        kind: "done",
        outcome: { accountId, threadId, state, providerMessageId },
      }) as const;
    const before = await mail.reads.findSubmissionEvidence({
      accessToken,
      rfcMessageId,
      fetcher,
    });
    if (!before.ok) return { kind: "unavailable" };
    if (before.value !== null) return done("sent", before.value.messageId);
    const sent = await mail.submission.sendReply({
      accessToken,
      raw: buildGmailReplyRaw({
        target: open.target,
        body: reply.text,
        ...(reply.html === undefined ? {} : { html: reply.html }),
        attachments: reply.files,
        rfcMessageId,
      }),
      threadId,
      fetcher,
    });
    if (sent.ok) return done("sent", sent.value.messageId);
    const found = await mail.reads.findSubmissionEvidence({
      accessToken,
      rfcMessageId,
      fetcher,
    });
    // The receipt keeps `not_confirmed` for this key, so the same call never
    // sends a second time.
    return found.ok && found.value !== null
      ? done("sent", found.value.messageId)
      : done("not_confirmed", null);
  },
});
