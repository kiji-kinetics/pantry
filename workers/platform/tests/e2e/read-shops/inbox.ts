import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect } from "vitest";
import { projectEmailOperationalProposal } from "@kiji-kinetics/area-inbox/server/data/email-operational";
import { requireOrganisationExecutionScope } from "../../organisation-execution-fixture";
import { runAlarmHandler } from "../durable-object-alarm-support";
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
} from "../gmail-mailbox-support";
import { seedMailSuppliers } from "../mail-purchasing-support";
import { type Member } from "../memory-support";
import { network } from "../network";
import { ORGANISATION_ID } from "../slack-journey-support";

export const ADDRESS = "orders@example.test";

export const SUPPLIER_ADDRESS = "supplier@example.test";

export const SUBJECT = "Butter delivery on Friday";

const DRAFT = "Thank you. Friday morning is good for us.";

export const CHAT_TEXT = "Can I move my Saturday pickup?";

export const SUPPLIER = {
  id: "supplier_packaging",
  name: "Packaging supplier",
};

export const base = `/v1/control/organisations/${ORGANISATION_ID}`;

/** The mailbox of the shop with its agent, and two mails that it answered. */
export async function openMailbox(
  owner: Member,
  /** A shop that is `connected` has its merchant already. */
  commerce: "connect" | "connected" = "connect",
) {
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
  if (commerce === "connect")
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
export async function writtenEmail(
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
