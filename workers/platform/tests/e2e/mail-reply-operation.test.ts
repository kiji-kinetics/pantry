// A person asks the chat agent to answer a mail thread (FND-12,
// `mail_reply.send`). The reply leaves only after that person reads it on a
// card and confirms it, and it leaves one time, for the sender of the thread.
// The chat needs the right to propose replies for that one mailbox, and the
// person needs the mailbox on the page. The fake Gmail only answers reads and
// records what is sent.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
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
import {
  connectGmailMailbox,
  draftBody,
  header,
} from "./gmail-mailbox-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  allowWaitingOperation,
  decideOperation,
  grantToRoles,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { toolAnswer, toolValue } from "./tool-answer-support";

const ADDRESS = "shop@example.test";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const SEND = CAPABILITY_KEYS.inboxMailReplySend;
const REPLY = "Friday is fine. We wait for the boxes.";
const SUBJECT = "Packaging delivery delayed";

it(
  "sends the reply that a person asked the agent for one time, after that person confirms its card, and only with the rights for that mailbox",
  mailReplyJourney,
  180_000,
);

async function mailReplyJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, reviewer: admin } = fixture;
  const gmail = serveThread();
  const account = await connectGmailMailbox(organisationId, owner, {
    label: "replyop",
    address: ADDRESS,
    capabilities: [
      CAPABILITY_KEYS.emailMailboxRead,
      CAPABILITY_KEYS.emailReplyPropose,
    ],
  });
  // The owner reads this mailbox and proposes replies in it. The admin has
  // neither right. Both roles hold the capability of the operation.
  for (const capabilityId of [
    CAPABILITY_KEYS.emailMailboxRead,
    CAPABILITY_KEYS.emailReplyPropose,
  ]) {
    await enableCapability(organisationId, owner.session, capabilityId);
    await grantMailbox(organisationId, account, capabilityId);
  }
  await grantToRoles(owner, [SEND]);
  const input = {
    accountId: account,
    threadId: "t1",
    body: REPLY,
    document: null,
    attachments: [],
  };
  const journey = installScriptedModel({
    ANSWERMAIL: { tool: "mail_reply_send", args: input, ask: [SEND] },
  });

  // 1. The owner tells the chat what to answer. Nothing leaves: the step
  //    waits on one card of the owner, with the whole reply.
  const chat = await scriptedChat(fixture, owner, "ANSWERMAIL");
  expect(toolValue(lastScriptedOutput(journey, "ANSWERMAIL"))).toMatchObject({
    kind: "operation_staged",
    operation: "mail_reply.send",
    waitsFor: "the person who asked",
  });
  // The words of the reply and of the thread stay on the card.
  expect(lastScriptedOutput(journey, "ANSWERMAIL")).not.toContain(SUBJECT);
  expect(gmail.sends).toHaveLength(0);
  const [card, ...others] = await waitingOperations(fixture, owner);
  expect(others).toEqual([]);
  expect(card).toMatchObject({
    operation: "mail_reply.send",
    level: 2,
    facts: [
      { label: { en: "From" }, after: ADDRESS, written: true },
      { label: { en: "To" }, after: "supplier@example.test", written: true },
      { label: { en: "Subject" }, after: `Re: ${SUBJECT}`, written: true },
      { label: { en: "Reply" }, after: REPLY, written: true },
    ],
  });
  // The admin did not ask, and may not read this mailbox: no card.
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  if (card === undefined) throw new Error("No card waited");
  const byAdmin = await decideOperation(fixture, admin, card, "allow");
  expect(byAdmin.status).not.toBe(200);
  expect(gmail.sends).toHaveLength(0);

  // 2. The owner confirms. One reply leaves, in the thread, for its sender.
  const sent = await allowWaitingOperation(fixture, owner, chat);
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  expect(sent.body).toMatchObject({
    outcome: {
      accountId: account,
      threadId: "t1",
      state: "sent",
      providerMessageId: "sent-1",
    },
  });
  // The answer holds ids and a state, and no word of the reply.
  expect(JSON.stringify(sent.body)).not.toContain("Friday");
  expect(gmail.sends).toHaveLength(1);
  const [first] = gmail.sends;
  expect(first?.threadId).toBe("t1");
  expect(header(first?.raw ?? "", "To")).toBe("supplier@example.test");
  expect(header(first?.raw ?? "", "Subject")).toBe(`Re: ${SUBJECT}`);
  expect(draftBody(first?.raw ?? "")).toBe(REPLY);

  // 3. A second answer to the same card sends nothing.
  const again = await decideOperation(fixture, owner, card, "allow");
  expect(again.status).not.toBe(200);
  expect(gmail.sends).toHaveLength(1);

  // 4. The same request of the page a second time sends one reply: the
  //    second run has the answer of the first.
  const key = crypto.randomUUID();
  const page = await operate(fixture, owner, "mail_reply.send", input, key);
  expect(page.status, JSON.stringify(page.body)).toBe(200);
  expect(gmail.sends).toHaveLength(2);
  const repeated = await operate(fixture, owner, "mail_reply.send", input, key);
  expect(repeated.body).toEqual(page.body);
  expect(gmail.sends).toHaveLength(2);
  // Gmail has the reply of a call already: the same call finds it by its
  // Message-ID and sends nothing.
  gmail.knownMessageIds = true;
  const found = await operate(
    fixture,
    owner,
    "mail_reply.send",
    input,
    crypto.randomUUID(),
  );
  expect(found.body).toMatchObject({
    outcome: { state: "sent", providerMessageId: "found-1" },
  });
  expect(gmail.sends).toHaveLength(2);
  gmail.knownMessageIds = false;

  // 5. The chat of the admin holds no right for this mailbox, so the agent
  //    cannot ask for the step there. No card, and nothing of the thread.
  await scriptedChat(fixture, admin, "ANSWERMAIL");
  const refusedTurn = String(
    toolAnswer(lastScriptedOutput(journey, "ANSWERMAIL")),
  );
  expect(refusedTurn).toContain("no right for the mailbox");
  expect(refusedTurn).not.toContain(SUBJECT);
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  // On the page, a mailbox that the admin may not read answers as one that
  // does not exist.
  const adminPage = await operate(fixture, admin, "mail_reply.send", input);
  expect(adminPage).toMatchObject({
    status: 404,
    body: { ok: false, error: "mail_reply_mailbox_missing" },
  });
  expect(JSON.stringify(adminPage.body)).not.toContain(SUBJECT);

  // 6. An operator may not send a reply of the shop.
  const staff = await joinMember(organisationId, "reply-staff", "operator");
  const staffPage = await operate(fixture, staff, "mail_reply.send", input);
  expect(staffPage).toMatchObject({
    status: 404,
    body: { error: "organisation_role_insufficient" },
  });
  expect(gmail.sends).toHaveLength(2);

  // 7. The Organisation wants the approval of other people for this step.
  //    The card of a reply goes only to the person who asked, so the agent
  //    cannot ask for it now: no card for anybody, and nothing leaves. The
  //    page of the owner still sends, because her press is the decision.
  await enableCapability(
    organisationId,
    owner.session,
    SEND,
    "approval_required",
  );
  await scriptedChat(fixture, owner, "ANSWERMAIL");
  expect(
    String(toolAnswer(lastScriptedOutput(journey, "ANSWERMAIL"))),
  ).toContain("Only the person who asked can confirm this step");
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(gmail.sends).toHaveLength(2);
  const ownPress = await operate(fixture, owner, "mail_reply.send", input);
  expect(ownPress.status, JSON.stringify(ownPress.body)).toBe(200);
  expect(gmail.sends).toHaveLength(3);
}

/** The owner role holds one right for the mailbox, as the Access page gives it. */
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
  /** True: a search by Message-ID finds a sent reply. */
  knownMessageIds: boolean;
};

/** One thread with one message of a supplier. It records each send. */
function serveThread(): ThreadMailbox {
  const mailbox: ThreadMailbox = { sends: [], knownMessageIds: false };
  const message = {
    id: "m1",
    threadId: "t1",
    internalDate: "1790726400000",
    sizeEstimate: 200,
    labelIds: ["INBOX", "UNREAD"],
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "Supplier <supplier@example.test>" },
        { name: "Subject", value: SUBJECT },
        { name: "Message-ID", value: "<m1@example.test>" },
      ],
      body: {
        data: encodeBase64Url(
          new TextEncoder().encode("The boxes arrive on Friday."),
        ),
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
      return HttpResponse.json({
        id: `sent-${String(mailbox.sends.length)}`,
        threadId: "t1",
      });
    }),
  );
  return mailbox;
}
