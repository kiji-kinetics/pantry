import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { resolveActiveCaseActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { nextEmailCorrectionLearningAt } from "@kiji-kinetics/area-inbox/server/actors/connector-email";
import { parseCaseId } from "@kiji-kinetics/kernel/ids";
import { readVerifiedMessageSender } from "@kiji-kinetics/area-inbox/server/mail-inbox/verified-sender";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { commerceHeaders } from "./commerce-support";
import { seedMailSuppliers } from "./mail-purchasing-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
import {
  connectGmailMailbox,
  draftReplyTurn,
  FakeGmailMailbox,
  runDueMailWork,
  linkMailSender,
  setUpMailbox,
  evaluateAt,
  mailboxConnector,
  scheduledAt,
  type MailboxConnector,
  checkMailbox,
} from "./gmail-mailbox-support";
import { openRouterText, openRouterToolCall } from "./slack-journey-support";
import { modelToolResults } from "./chat-journey-support";
import { runAlarmHandler } from "./durable-object-alarm-support";

const ADDRESS = "orders@example.test";
const SENDER = "supplier@example.test";
const DRAFTED_REPLY = "Thanks. We will change tomorrow's order.";
const CORRECTED_REPLY =
  "We cannot change tomorrow's order: orders for the next day close at noon.";
const LEARNED_FACT =
  "Next-day orders for this supplier close at noon. Changes after noon are refused.";
const FIRST_SUPPLIER = { id: "supplier_packaging", name: "Packaging supplier" };
const SECOND_SUPPLIER = { id: "supplier_hidden", name: "Hidden supplier" };

it(
  "links a mail sender to a supplier, so that new mail from the sender teaches Memory",
  { timeout: 240_000 },
  senderSupplierLinkJourney,
);

async function senderSupplierLinkJourney({ task }: TestContext): Promise<void> {
  const {
    organisationId,
    organisation,
    author: owner,
    reviewer: admin,
    viewer,
    outsider,
  } = await installMemoryFixture();
  const gmail = new FakeGmailMailbox({
    address: ADDRESS,
    sender: `Supplier <${SENDER}>`,
    subject: "Tomorrow's order",
    text: "Can we still add ten cases of butter to tomorrow's order?",
  });
  gmail.serve();
  const model = new ScriptedAgent();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      model.answer.bind(model),
    ),
  );
  const account = await connectGmailMailbox(organisationId, owner, {
    label: "senderlink",
    address: ADDRESS,
  });
  const base = `/v1/control/organisations/${organisationId}`;
  const mailboxPath = `${base}/agent-mailboxes/${account}`;
  const linksPath = `${mailboxPath}/sender-links`;
  await setUpMailbox(owner, organisationId, account, { activeCases: 5 });
  const merchantId = await seedMailSuppliers(organisationId, owner.userId);
  const connector = await mailboxConnector(organisationId, account);
  await runAlarmHandler(connector);
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const senderOf = async (threadId: string, messageId: string) => {
    const caseId = parseCaseId(`case_gmail_${account}_${threadId}`);
    if (!caseId.ok) throw new Error(caseId.error.code);
    const sender = await readVerifiedMessageSender({
      db: scope.database,
      organisationId,
      integrationAccountId: account,
      caseId: caseId.value,
      messageId,
    });
    return sender.kind === "supplier"
      ? {
          kind: sender.kind,
          supplierId: sender.endpoint.target.supplierId,
          revision: sender.endpoint.revision,
        }
      : { kind: sender.kind };
  };
  const admit = async (messageId: string, threadId: string) => {
    gmail.arrive(messageId, threadId);
    const checked = await checkMailbox(owner, mailboxPath);
    const evaluated = await runInDurableObject(
      connector,
      evaluateAt.bind(null, organisationId, scheduledAt(checked)),
    );
    expect(evaluated, JSON.stringify(evaluated)).toMatchObject({
      kind: "evaluated",
      admitted: 1,
    });
  };
  const draftOf = (threadId: string, messageId: string) =>
    `proposal_case_gmail_${account}_${threadId}_${messageId}`;
  const learningSettlement = async (threadId: string, messageId: string) => {
    const caseId = parseCaseId(`case_gmail_${account}_${threadId}`);
    if (!caseId.ok) throw new Error(caseId.error.code);
    const caseActor = await resolveActiveCaseActor({
      env,
      namespace: env.CASE,
      organisationId,
      caseId: caseId.value,
      now: Date.now(),
    });
    if (!caseActor.ok) throw new Error(caseActor.error.code);
    const assignmentId = `assignment_${caseId.value}_${messageId}_learn_2`;
    const lifecycle = await runInDurableObject(
      caseActor.value,
      (_actor: unknown, state: DurableObjectState) =>
        state.storage.sql
          .exec<{ lifecycle: string }>(
            "SELECT lifecycle_json AS lifecycle FROM case_assignment WHERE assignment_id = ?",
            assignmentId,
          )
          .toArray()[0]?.lifecycle ?? null,
    );
    if (lifecycle === null) return null;
    const parsed: unknown = JSON.parse(
      lifecycle.replaceAll(account, "<account>"),
    );
    if (!isRecord(parsed) || !isRecord(parsed.disposition)) return null;
    const { kind, commandId, proposalId } = parsed.disposition;
    return { kind, commandId, proposalId };
  };
  const learnedFrom = async (proposalId: string) => {
    const stored = await organisation.readMemories({ organisationId });
    if (!stored.ok) throw new Error(JSON.stringify(stored.error));
    return stored.value.filter((memory) =>
      memory.revisions.some(
        (revision) =>
          revision.proposedBy.kind === "agent" &&
          revision.evidence.some(
            (cited) =>
              cited.kind === "proposal_correction" &&
              cited.proposalId === proposalId,
          ),
      ),
    );
  };

  const unlinked = await read(owner, linksPath, SENDER);
  expect(unlinked).toEqual({
    status: 200,
    body: { ok: true, link: { supplier: null } },
  });
  await admit("before_message", "before_thread");
  expect(await senderOf("before_thread", "before_message")).toEqual({
    kind: "none",
  });
  const beforeDraft = draftOf("before_thread", "before_message");
  await runDueMailWork(connector);
  await waitForDraft(owner, beforeDraft, connector);
  await correct(owner, beforeDraft);
  await waitForNoLearning(connector);
  expect(await learnedFrom(beforeDraft)).toEqual([]);
  expect(model.learningTurns).toBe(1);
  const beforeLearning = await learningSettlement(
    "before_thread",
    "before_message",
  );
  expect(beforeLearning?.kind).toBe("cancelled");

  const link = (
    person: Member,
    supplierId: string | null,
    address = SENDER,
    mailbox: string = account,
  ) => linkMailSender(person, organisationId, mailbox, address, supplierId);
  const refusals = {
    viewer: await link(viewer, FIRST_SUPPLIER.id),
    outsider: await link(outsider, FIRST_SUPPLIER.id),
    missingSupplier: await link(admin, "supplier_absent"),
    invalidAddress: await link(admin, FIRST_SUPPLIER.id, "not-an-address"),
    mailboxAddress: await link(admin, FIRST_SUPPLIER.id, ADDRESS),
    unknownMailbox: await link(
      admin,
      FIRST_SUPPLIER.id,
      SENDER,
      "integration_account_unknown",
    ),
    outsiderRead: await read(outsider, linksPath, SENDER),
  };
  expect(refusals).toMatchObject({
    viewer: {
      status: 404,
      body: { ok: false, error: "organisation_role_insufficient" },
    },
    outsider: {
      status: 404,
      body: { ok: false, error: "organisation_membership_missing" },
    },
    missingSupplier: {
      status: 404,
      body: { ok: false, error: "mail_sender_supplier_missing" },
    },
    invalidAddress: {
      status: 422,
      body: { ok: false, error: "mail_sender_address_invalid" },
    },
    mailboxAddress: {
      status: 422,
      body: { ok: false, error: "mail_sender_address_invalid" },
    },
    unknownMailbox: {
      status: 404,
      body: { ok: false, error: "agent_mailbox_missing" },
    },
    outsiderRead: {
      status: 404,
      body: { ok: false, error: "organisation_membership_missing" },
    },
  });
  expect(await read(owner, linksPath, SENDER)).toEqual(unlinked);

  const linked = await link(admin, FIRST_SUPPLIER.id);
  const firstLink = {
    ok: true,
    link: {
      supplier: { supplierId: FIRST_SUPPLIER.id, name: FIRST_SUPPLIER.name },
    },
  };
  expect(linked).toMatchObject({
    status: 200,
    body: {
      outcome: {
        supplierId: FIRST_SUPPLIER.id,
        supplierBefore: null,
        changed: true,
      },
    },
  });
  expect(await link(admin, FIRST_SUPPLIER.id)).toMatchObject({
    status: 200,
    body: { outcome: { changed: false } },
  });
  expect(await read(owner, linksPath, SENDER.toUpperCase())).toEqual({
    status: 200,
    body: firstLink,
  });
  expect(await read(viewer, linksPath, SENDER)).toEqual({
    status: 404,
    body: { ok: false, error: "agent_mailbox_missing" },
  });

  expect(await senderOf("before_thread", "before_message")).toEqual({
    kind: "none",
  });

  await admit("after_message", "after_thread");
  await holdDiscovery(connector);
  const heldDiscovery = await runInDurableObject(connector, pendingDiscovery);
  expect(heldDiscovery).toEqual([
    { caseId: `case_gmail_${account}_after_thread` },
    { caseId: `case_gmail_${account}_before_thread` },
  ]);
  const afterAdmission = {
    after: await senderOf("after_thread", "after_message"),
    before: await senderOf("before_thread", "before_message"),
  };
  expect(afterAdmission).toEqual({
    after: { kind: "supplier", supplierId: FIRST_SUPPLIER.id, revision: 1 },
    before: { kind: "none" },
  });

  const afterDraft = draftOf("after_thread", "after_message");
  await runDueMailWork(connector);
  await waitForDraft(owner, afterDraft, connector);
  await correct(owner, afterDraft);
  await expect
    .poll(async () => (await learnedFrom(afterDraft)).length, {
      timeout: 30_000,
    })
    .toBe(1);
  const learned = (await learnedFrom(afterDraft))[0];
  const candidate = learned?.revisions[0];
  expect(candidate).toMatchObject({
    kind: "candidate",
    statement: LEARNED_FACT,
    applicability: {
      kind: "commerce_entity",
      merchantId,
      entity: { entityId: FIRST_SUPPLIER.id },
    },
    proposedBy: {
      kind: "agent",
      caseId: `case_gmail_${account}_after_thread`,
    },
    evidence: [
      expect.objectContaining({
        kind: "proposal_correction",
        proposalId: afterDraft,
        version: 2,
      }),
    ],
  });
  expect(model.learningTurns).toBe(2);
  const afterLearning = await learningSettlement(
    "after_thread",
    "after_message",
  );
  expect(afterLearning?.kind).toBe("completed");

  await releaseDiscovery(connector);
  await expect
    .poll(() => runInDurableObject(connector, pendingDiscovery), {
      timeout: 20_000,
    })
    .toEqual([]);
  const afterDiscovery = await senderOf("before_thread", "before_message");
  expect(afterDiscovery).toEqual({ kind: "none" });

  const relinked = await link(owner, SECOND_SUPPLIER.id);
  const secondLink = {
    ok: true,
    link: {
      supplier: { supplierId: SECOND_SUPPLIER.id, name: SECOND_SUPPLIER.name },
    },
  };
  expect(relinked).toMatchObject({
    status: 200,
    body: {
      outcome: {
        supplierId: SECOND_SUPPLIER.id,
        supplierBefore: FIRST_SUPPLIER.id,
        changed: true,
      },
    },
  });
  expect(await read(owner, linksPath, SENDER)).toEqual({
    status: 200,
    body: secondLink,
  });
  await admit("relink_message", "relink_thread");
  await holdDiscovery(connector);
  const afterRelink = {
    relink: await senderOf("relink_thread", "relink_message"),
    after: await senderOf("after_thread", "after_message"),
  };
  expect(afterRelink).toEqual({
    relink: { kind: "supplier", supplierId: SECOND_SUPPLIER.id, revision: 2 },
    after: { kind: "none" },
  });
  expect(await link(admin, null)).toMatchObject({
    status: 200,
    body: { outcome: { supplierId: null, changed: true } },
  });
  expect(await read(owner, linksPath, SENDER)).toEqual(unlinked);
  await admit("removed_message", "removed_thread");
  await holdDiscovery(connector);
  const afterRemoval = {
    removed: await senderOf("removed_thread", "removed_message"),
    relink: await senderOf("relink_thread", "relink_message"),
  };
  expect(afterRemoval).toEqual({
    removed: { kind: "none" },
    relink: { kind: "none" },
  });

  const record = (value: unknown): unknown =>
    JSON.parse(JSON.stringify(value).replaceAll(account, "<account>"));
  Object.assign(task.meta, {
    mailboxSenderSupplierLink: {
      operation: "mail_sender_supplier.set",
      substituted: ["Gmail", "the model provider (OpenRouter)"],
      real: [
        "Platform Worker and Actors",
        "Commerce supplier records",
        "mail admission, reply turn, correction and learning turn",
      ],
      beforeLink: {
        link: unlinked.body,
        sender: { kind: "none" },
        learningTurn: beforeLearning,
      },
      refusals,
      link: linked.body,
      afterAdmission,
      learned: record({
        statement: candidate?.statement,
        applicability: candidate?.applicability,
        proposedBy: candidate?.proposedBy,
        evidence: candidate?.evidence,
      }),
      afterLearning,
      heldDiscovery: record(heldDiscovery),
      beforeMailAfterCollectionDiscovery: {
        collectionDiscoverySource: "not configured",
        sender: afterDiscovery,
      },
      relink: {
        response: relinked.body,
        afterRelink,
      },
      afterRemoval,
      modelRequests: {
        replyTurns: model.replyTurns,
        learningTurns: model.learningTurns,
      },
    },
  });
}

class ScriptedAgent {
  replyTurns = 0;
  learningTurns = 0;
  async answer({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const raw: unknown = await request.json();
    const text = JSON.stringify(raw);
    const results = modelToolResults(raw);
    if (text.includes('"propose_memory"')) {
      if (results === 0) {
        this.learningTurns += 1;
        return openRouterToolCall("read_email_case", {}, "learning_case");
      }
      return results === 1
        ? openRouterToolCall(
            "propose_memory",
            { statement: LEARNED_FACT, check: null },
            "learning_propose",
          )
        : openRouterText("Proposed for review.", "learning_done");
    }
    if (results === 0) this.replyTurns += 1;
    return draftReplyTurn(results, DRAFTED_REPLY);
  }
}

async function holdDiscovery(connector: MailboxConnector): Promise<void> {
  await runInDurableObject(
    connector,
    (_actor: unknown, state: DurableObjectState) => {
      state.storage.sql.exec(
        "UPDATE connector_email_case_context_discovery SET available_at = ?",
        Date.now() + 86_400_000,
      );
    },
  );
}

async function releaseDiscovery(connector: MailboxConnector): Promise<void> {
  await runInDurableObject(
    connector,
    (_actor: unknown, state: DurableObjectState) => {
      state.storage.sql.exec(
        "UPDATE connector_email_case_context_discovery SET available_at = 0",
      );
    },
  );
  await runAlarmHandler(connector);
}

function pendingDiscovery(_actor: unknown, state: DurableObjectState) {
  return state.storage.sql
    .exec<{ caseId: string }>(
      "SELECT case_id AS caseId FROM connector_email_case_context_discovery ORDER BY case_id",
    )
    .toArray();
}

async function waitForDraft(
  person: Member,
  proposalId: string,
  connector: MailboxConnector,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const response = await review(person, proposalId, null, {});
        if (response.status !== 200) {
          await runDueMailWork(connector);
          return response.status;
        }
        const body: unknown = await response.json();
        return isRecord(body) ? body.kind : null;
      },
      { timeout: 60_000, interval: 500 },
    )
    .toBe("current");
}

async function correct(person: Member, proposalId: string): Promise<void> {
  const preview: unknown = await (
    await review(person, proposalId, null, {})
  ).json();
  if (
    !isRecord(preview) ||
    !isRecord(preview.proposal) ||
    typeof preview.proposal.version !== "number" ||
    typeof preview.proposal.snapshot_digest !== "string" ||
    typeof preview.challenge !== "string"
  )
    throw new Error(`No draft to correct: ${JSON.stringify(preview)}`);
  const edited = await review(person, proposalId, "edit", {
    version: preview.proposal.version,
    snapshotDigest: preview.proposal.snapshot_digest,
    challenge: preview.challenge,
    body: CORRECTED_REPLY,
  });
  expect(edited.status, await edited.clone().text()).toBe(200);
}

async function waitForNoLearning(connector: MailboxConnector): Promise<void> {
  await expect
    .poll(
      () =>
        runInDurableObject(
          connector,
          (_actor: unknown, state: DurableObjectState) =>
            nextEmailCorrectionLearningAt(state.storage.sql),
        ),
      { timeout: 30_000, interval: 500 },
    )
    .toBeNull();
}

function review(
  person: Member,
  proposalId: string,
  action: "edit" | null,
  body: unknown,
): Promise<Response> {
  const headers = commerceHeaders(person.session);
  headers.set("idempotency-key", crypto.randomUUID());
  return exports.default.fetch(
    `https://localhost/v1/control/organisations/${person.organisationId}/email-replies/${proposalId}${action === null ? "" : `/${action}`}`,
    action === null
      ? { headers }
      : { method: "POST", headers, body: JSON.stringify(body) },
  );
}

async function read(
  person: Member,
  path: string,
  address: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(person.session);
  headers.set("content-type", "application/json");
  const response = await exports.default.fetch(
    `https://localhost${path}/read`,
    { method: "POST", headers, body: JSON.stringify({ address }) },
  );
  return { status: response.status, body: await response.json() };
}
