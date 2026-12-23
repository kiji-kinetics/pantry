// What an agent reads of the Inbox (FND-12). In the morning a supplier and a
// new customer have written to the shop's mailbox, and a customer has written
// on WhatsApp. The mailbox agent drafted a reply to each mail. The owner asks
// the agent who waits, half of the time in Japanese, and gets the list of the
// Inbox page. A second mailbox is connected and nobody set it up: the agent
// says that no agent works there, and the question makes no agent. A member
// who may not open the mail or the chats gets none of their words.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { projectEmailOperationalProposal } from "@kiji-kinetics/area-inbox/server/data/email-operational";
import {
  parseInboxConversations,
  type InboxConversations,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import { createGrant, enableCapability } from "./access-route-support";
import { commerceClient } from "./commerce-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import {
  acceptMailboxModel,
  arriveAndEvaluate,
  connectGmailMailbox,
  DraftingAgent,
  FakeGmailMailbox,
  finishReplyTurns,
  mailboxConnector,
  sendAs,
  setUpMailbox,
} from "./gmail-mailbox-support";
import { seedMailSuppliers } from "./mail-purchasing-support";
import { chatFixture, postJson, type Member } from "./memory-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";
import { ORGANISATION_ID } from "./slack-journey-support";
import {
  CUSTOMER_ID,
  installFixture,
  PROPOSAL_ID,
} from "./whatsapp-connector-support";

const ADDRESS = "orders@example.test";
const SUPPLIER_ADDRESS = "supplier@example.test";
const SUBJECT = "Butter delivery on Friday";
const DRAFT = "Thank you. Friday morning is good for us.";
const CHAT_TEXT = "Can I move my Saturday pickup?";
const SUPPLIER = { id: "supplier_packaging", name: "Packaging supplier" };
const base = `/v1/control/organisations/${ORGANISATION_ID}`;

it(
  "answers who waits in the Inbox and what each mailbox agent does, to a person who may open the mail and the chats",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // The WhatsApp number of the shop, with one chat and a drafted reply.
    const whatsapp = await installFixture({
      customerText: CHAT_TEXT,
      reply: "Yes, we moved your pickup to 4 pm.",
      inbox: true,
    });
    const fixture = await chatFixture(
      ORGANISATION_ID,
      await commerceClient("e2e-slack-owner"),
    );
    const { author: owner, viewer, outsider } = fixture;
    const mail = await openMailbox(owner);
    const quiet = await connectGmailMailbox(ORGANISATION_ID, owner, {
      label: "quiet",
      address: "hello@example.test",
    });
    const emailId = await writtenEmail(mail.account);

    const agent = new ReadAgent();
    agent.listen();

    // 1. The mailboxes. One has an agent, and the other never had one.
    const boxes = await agent.ask(fixture, owner, {
      question: "Does the email agent read our mail?",
      tool: "mailboxes_read",
    });
    expect(boxes.offeredFirst).not.toContain("mailboxes_read");
    expect(boxes.found.slice(0, 3)).toContain("mailboxes_read");
    const mailboxes = rowsOf(boxes.answer, "mailboxes").filter(isRecord);
    expect(
      mailboxes.find(({ accountId }) => accountId === mail.account),
    ).toMatchObject({
      address: ADDRESS,
      connection: "active",
      on: true,
      limits: { activeCases: 5, messagesEachHour: 20, tokensEachDay: 200_000 },
      model: "approved",
      use: { messagesLastHour: 2 },
    });
    expect(
      mailboxes.find(({ accountId }) => accountId === quiet),
    ).toMatchObject({
      address: "hello@example.test",
      on: false,
      policySince: null,
      agent: null,
      agentWork: "none",
      use: null,
    });
    const rules = await agent.ask(fixture, owner, {
      question: "新しいメールはどのルールで仕分けられていますか？",
      tool: "mail_rules_read",
      input: { accountId: mail.account },
    });
    expect(rules.found.slice(0, 3)).toContain("mail_rules_read");
    expect(rules.answer).toMatchObject({ state: "none", rules: [] });
    // Neither question made an agent for the mailbox that has none.
    expect(await actorsOf(quiet)).toBe(0);

    // 2. Who waits? Before the owner opens the chats to themselves, the
    //    answer has the mail only, and it says that the chats are closed.
    const mailOnly = await agent.ask(fixture, owner, {
      question: "誰が返事を待っていますか？",
      tool: "inbox_conversations_read",
      input: { show: "waiting" },
    });
    expect(mailOnly.found.slice(0, 3)).toContain("inbox_conversations_read");
    expect(mailOnly.answer).toMatchObject({ whatsapp: "not_open_to_you" });
    expect(mailOnly.text).not.toContain(CHAT_TEXT);
    const closedPage = await inboxOnPage(owner);
    if (
      closedPage.whatsapp.kind !== "read" ||
      closedPage.whatsapp.refused === null
    )
      throw new Error("The chats are open");
    const { refused: permission } = closedPage.whatsapp;
    if (!isRecord(permission) || !isRecord(permission.grant))
      throw new Error("No grant to give");
    await enableCapability(
      ORGANISATION_ID,
      owner.session,
      String(permission.capabilityId),
    );
    await createGrant(ORGANISATION_ID, owner.session, permission.grant);

    const waiting = await agent.ask(fixture, owner, {
      question: "Who is waiting for an answer in the inbox?",
      tool: "inbox_conversations_read",
      input: { show: "waiting" },
    });
    const conversations = rowsOf(waiting.answer, "conversations").filter(
      isRecord,
    );
    expect(
      conversations.find(({ channel }) => channel === "whatsapp"),
    ).toMatchObject({
      accountId: whatsapp.integrationAccountId,
      conversationId: whatsapp.caseId,
      from: CUSTOMER_ID,
      preview: CHAT_TEXT,
      state: "reply_waiting",
      waitsForPerson: true,
      draftId: PROPOSAL_ID,
    });
    // The mail of the answer is the mail of the page: the same drafts.
    const page = await inboxOnPage(owner);
    if (page.email.kind !== "read") throw new Error("No mail on the page");
    const drafted = conversations.filter(({ channel }) => channel === "email");
    expect(drafted.map(({ draftId }) => draftId).sort()).toEqual(
      page.email.reviews
        .filter(isRecord)
        .map((review) => review.proposal_id)
        .sort(),
    );
    expect(drafted).toHaveLength(2);
    expect(drafted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: mail.account,
          conversationId: "supplier_thread",
          from: "Supplier",
          subject: SUBJECT,
          state: "reply_waiting",
        }),
        expect.objectContaining({
          conversationId: "customer_thread",
          from: "Hana",
        }),
      ]),
    );
    const since = conversations.map((one) => String(one.since));
    expect(since).toEqual([...since].sort());

    // 3. Which supplier wrote? The link is the link of the page.
    const linked = await sendAs(
      owner,
      `${base}/agent-mailboxes/${mail.account}/sender-links`,
      {
        address: SUPPLIER_ADDRESS,
        supplierId: SUPPLIER.id,
        expectedRevision: 0,
      },
    );
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    const sender = await agent.ask(fixture, owner, {
      question: "このメールアドレスはどの仕入先のものですか？",
      tool: "mail_sender_supplier_read",
      input: { accountId: mail.account, address: SUPPLIER_ADDRESS },
    });
    expect(sender.found.slice(0, 3)).toContain("mail_sender_supplier_read");
    expect(sender.answer).toMatchObject({ supplierId: SUPPLIER.id });
    const stranger = await readOnPage(owner, "mail_sender_supplier.read", {
      accountId: mail.account,
      address: "hana@example.test",
    });
    expect(stranger.body).toMatchObject({ view: { supplierId: null } });

    // 4. The numbers, and the email that an agent wrote to a supplier.
    const numbers = await agent.ask(fixture, owner, {
      question: "WhatsAppでエージェントはお客様に自動で答えますか？",
      tool: "whatsapp_accounts_read",
    });
    expect(numbers.found.slice(0, 3)).toContain("whatsapp_accounts_read");
    expect(numbers.answer).toMatchObject({
      numbers: [
        {
          accountId: whatsapp.integrationAccountId,
          phoneNumber: "+819000000055",
          name: "Placement bakery",
          policy: "on",
          agentMode: "answer",
          agent: { agentId: "installation_p55_whatsapp", name: "Support" },
          relevantTopics: "Bakery orders",
        },
      ],
      more: false,
    });
    const outgoing = await agent.ask(fixture, owner, {
      question: "Was the email to the supplier sent?",
      tool: "outgoing_emails_read",
      input: { emailId: null },
    });
    expect(outgoing.found.slice(0, 3)).toContain("outgoing_emails_read");
    expect(outgoing.answer).toMatchObject({
      emails: [
        {
          emailId,
          accountId: mail.account,
          to: { kind: "supplier_contact", recordId: SUPPLIER.id },
          state: "awaiting_approval",
        },
      ],
      more: false,
    });

    // 5. A member with no right to the mail and the chats: the same questions
    //    give no name, no subject and no word of a customer.
    const closed = await readOnPage(viewer, "inbox_conversations.read", {
      show: "all",
    });
    expect(closed.body).toMatchObject({
      view: {
        email: "not_open_to_you",
        whatsapp: "not_open_to_you",
        conversations: [],
      },
    });
    const refused = await Promise.all([
      readOnPage(viewer, "mail_rules.read", { accountId: mail.account }),
      readOnPage(viewer, "mail_sender_supplier.read", {
        accountId: mail.account,
        address: SUPPLIER_ADDRESS,
      }),
      readOnPage(owner, "mail_rules.read", { accountId: "integration_none" }),
      readOnPage(owner, "outgoing_emails.read", { emailId: "email_none" }),
      readOnPage(viewer, "outgoing_emails.read", { emailId }),
      readOnPage(outsider, "inbox_conversations.read", { show: "all" }),
      readOnPage(outsider, "mailboxes.read", {}),
      readOnPage(outsider, "whatsapp_accounts.read", {}),
    ]);
    expect(refused.map(({ status }) => status)).toEqual([
      404, 404, 404, 404, 404, 404, 404, 404,
    ]);
    const answers = JSON.stringify([closed, refused]);
    for (const text of [CHAT_TEXT, CUSTOMER_ID, SUBJECT, "Hana", SUPPLIER.id])
      expect(answers).not.toContain(text);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-inbox.json",
      {
        method: "PUT",
        body: JSON.stringify({
          mailboxes: boxes.answer,
          rules: rules.answer,
          chatsClosed: mailOnly.answer,
          waiting: waiting.answer,
          sender: sender.answer,
          numbers: numbers.answer,
          outgoing: outgoing.answer,
          otherMember: closed.body,
          refused: refused.map(({ status }) => status),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

/** The mailbox of the shop with its agent, and two mails that it answered. */
async function openMailbox(owner: Member) {
  const gmail = new FakeGmailMailbox({
    address: ADDRESS,
    sender: `Supplier <${SUPPLIER_ADDRESS}>`,
    subject: SUBJECT,
    text: "We can bring the butter on Friday morning. Is that good?",
  });
  gmail.serve();
  const model = new DraftingAgent(DRAFT);
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      model.answer.bind(model),
    ),
  );
  const account = await connectGmailMailbox(ORGANISATION_ID, owner, {
    label: "orders",
    address: ADDRESS,
  });
  await setUpMailbox(owner, ORGANISATION_ID, account);
  await seedMailSuppliers(ORGANISATION_ID, owner.userId);
  const path = `${base}/agent-mailboxes/${account}`;
  const on = await sendAs(owner, `${path}/policy`, {
    policy: {
      kind: "enabled",
      maxActiveCases: 5,
      maxMessagesPerHour: 20,
      dailyTokenBudget: 200_000,
      maxMessageBytes: 262_144,
      maxAttachmentBytes: 5_242_880,
      debounce: { kind: "push_triggered", coalesceSeconds: 30 },
      overflow: "pause_and_notify",
    },
  });
  expect(on.status, JSON.stringify(on.body)).toBe(200);
  await acceptMailboxModel(ORGANISATION_ID, owner);
  const connector = await mailboxConnector(ORGANISATION_ID, account);
  await runAlarmHandler(connector);
  gmail.arrive("customer_message", "customer_thread", {
    sender: "Hana <hana@example.test>",
  });
  await arriveAndEvaluate(gmail, owner, ORGANISATION_ID, path, connector, [
    "supplier_thread",
  ]);
  await finishReplyTurns(connector);
  return { account };
}

/** An email to a supplier that waits, as the Connector records its draft. */
async function writtenEmail(
  integrationAccountId: Awaited<ReturnType<typeof connectGmailMailbox>>,
): Promise<string> {
  const proposalId = "email_butter_order";
  const now = Date.now();
  const recorded = await projectEmailOperationalProposal({
    scope: await requireOrganisationExecutionScope(env, ORGANISATION_ID),
    integrationAccountId,
    proposalId,
    caseId: "case_butter_order",
    target: {
      kind: "supplier_contact",
      supplierId: SUPPLIER.id,
      contactId: "contact_butter",
      contactRevision: 1,
    },
    currentVersion: 1,
    targetDigest: "a".repeat(64),
    subjectDigest: "b".repeat(64),
    bodyDigest: "c".repeat(64),
    snapshotDigest: "d".repeat(64),
    lifecycleKind: "awaiting_approval",
    providerMessageId: null,
    providerThreadId: null,
    indeterminateRfcMessageId: null,
    createdAt: now,
    now,
  });
  if (!recorded.ok) throw new Error(recorded.error.code);
  return proposalId;
}

/** How many agents the registry holds for one mailbox. */
async function actorsOf(accountId: string): Promise<number | undefined> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT COUNT(*) AS count FROM durable_object_registry WHERE instr(logical_object_id, ?) > 0",
    )
    .bind(accountId)
    .first<{ count: number }>();
  return row?.count;
}

async function inboxOnPage(person: Member): Promise<InboxConversations> {
  const { status, body } = await postJson(
    person,
    `${base}/inbox-conversations`,
    null,
  );
  const page = parseInboxConversations(body);
  if (status !== 200 || page === null) throw new Error(JSON.stringify(body));
  return page;
}
