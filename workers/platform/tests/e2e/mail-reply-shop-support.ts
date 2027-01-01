import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { encodeBase64Url, isRecord } from "@kiji-kinetics/std";

import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { enableCapability } from "./access-route-support";
import { connectGmailMailbox } from "./gmail-mailbox-support";
import type { Member, MemoryFixture } from "./memory-support";
import { network } from "./network";
import { grantToRoles } from "./operation-support";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

export const SHOP_ADDRESS = "shop@example.test";
export const MAIL_REPLY_SEND = CAPABILITY_KEYS.inboxMailReplySend;

type MailThread = Readonly<{ from: string; subject: string; text: string }>;

export const SUPPLIER_THREAD: MailThread = {
  from: "Supplier <supplier@example.test>",
  subject: "Packaging delivery delayed",
  text: "The boxes arrive on Friday.",
};

export async function replyShop(
  { organisationId, author: owner }: MemoryFixture,
  label: string,
  thread: MailThread = SUPPLIER_THREAD,
) {
  const gmail = serveThread(thread);
  const account = await connectGmailMailbox(organisationId, owner, {
    label,
    address: SHOP_ADDRESS,
    capabilities: [
      CAPABILITY_KEYS.emailMailboxRead,
      CAPABILITY_KEYS.emailReplyPropose,
    ],
  });
  for (const capabilityId of [
    CAPABILITY_KEYS.emailMailboxRead,
    CAPABILITY_KEYS.emailReplyPropose,
  ]) {
    await enableCapability(organisationId, owner.session, capabilityId);
    await grantMailbox(organisationId, account, capabilityId);
  }
  await grantToRoles(owner, [MAIL_REPLY_SEND]);
  const input = {
    accountId: account,
    threadId: "t1",
    document: null,
    attachments: [],
  };
  return { gmail, account, input };
}

async function grantMailbox(
  organisationId: Member["organisationId"],
  account: IntegrationAccountId,
  capabilityId: string,
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const granted = await createAccessGrant({
    db: scope.database,
    organisationId,
    grantId: `grant_reply_${capabilityId}`,
    subject: { kind: "organisation_role", role: "owner" },
    target: {
      kind: "provider_resource",
      capabilityId,
      capabilityVersion: 1,
      integrationAccountId: account,
      resourceScope: EMAIL_MAILBOX_RESOURCE_SCOPE,
    },
    provenance: {
      kind: "baseline",
      profile: "read_and_propose",
      profileVersion: 1,
      materializationReceiptId: `receipt_reply_${capabilityId}`,
    },
    now: Date.now(),
  });
  if (!granted.ok) throw new Error(granted.error.code);
}

type SentReply = Readonly<{ raw: string; threadId: string }>;

type ThreadMailbox = {
  readonly sends: SentReply[];
  knownMessageIds: boolean;
  answers: Promise<void>;
};

function serveThread({ from, subject, text }: MailThread): ThreadMailbox {
  const mailbox: ThreadMailbox = {
    sends: [],
    knownMessageIds: false,
    answers: Promise.resolve(),
  };
  const message = {
    id: "m1",
    threadId: "t1",
    internalDate: "1790726400000",
    sizeEstimate: 200,
    labelIds: ["INBOX", "UNREAD"],
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: from },
        { name: "Subject", value: subject },
        { name: "Message-ID", value: "<m1@example.test>" },
      ],
      body: {
        data: encodeBase64Url(new TextEncoder().encode(text)),
      },
    },
  };
  network.use(
    http.get(`${GMAIL}/threads/t1`, () =>
      HttpResponse.json({ id: "t1", messages: [message] }),
    ),
    http.get(`${GMAIL}/messages/m1`, () => HttpResponse.json(message)),
    http.get(`${GMAIL}/messages`, () =>
      HttpResponse.json({
        messages: mailbox.knownMessageIds
          ? [{ id: "found-1", threadId: "t1" }]
          : [],
      }),
    ),
    http.post(`${GMAIL}/messages/send`, async ({ request }) => {
      const body: unknown = await request.json();
      if (
        !isRecord(body) ||
        typeof body.raw !== "string" ||
        typeof body.threadId !== "string"
      )
        return new Response("invalid", { status: 400 });
      mailbox.sends.push({ raw: body.raw, threadId: body.threadId });
      const id = `sent-${String(mailbox.sends.length)}`;
      await mailbox.answers;
      return HttpResponse.json({ id, threadId: "t1" });
    }),
  );
  return mailbox;
}
