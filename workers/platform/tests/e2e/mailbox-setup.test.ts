import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import type { MailboxSetupPlan } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { compileTurnAuthority } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { readAgentMailboxBinding } from "@kiji-kinetics/area-inbox/server/data/email-mailbox";
import {
  readActiveOrganisationMembership,
  readActiveOrganisationMembershipRevision,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { authorizeMailSource } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import { readCurrentOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import {
  buildAgentMailboxAuthority,
  buildControlAuthority,
} from "@kiji-kinetics/authority/request-authority/index";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { commerceHeaders } from "./commerce-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
import { modelToolResults } from "./chat-journey-support";
import {
  FakeGmailMailbox,
  connectGmailMailbox,
  draftReplyTurn,
  evaluateAt,
  mailboxConnector,
  runDueMailWork,
  readPlan,
  reviewOf,
  scheduledAt,
  type MailboxConnector,
  checkMailbox,
  turnOffMailbox,
  turnOnMailbox,
} from "./gmail-mailbox-support";

const ADDRESS = "orders@example.test";
const MAIL_TEXT = "Can we still add ten cases of butter to tomorrow's order?";
const PAID_DEFAULT = "google/gemini-4-hydrogen";
const PAID_OTHER = "moonshotai/kimi-k3";
const ZERO_RETENTION = {
  sort: "throughput",
  data_collection: "deny",
  zdr: true,
};

it(
  "turns a connected mailbox on with one press and one consent of the owner, refuses a member without the right, and holds new mail after a change of model until a new consent",
  { timeout: 240_000 },
  mailboxTurnOnJourney,
);

async function mailboxTurnOnJourney({
  task,
  onTestFinished,
}: TestContext): Promise<void> {
  const {
    organisationId,
    author: owner,
    reviewer: admin,
    viewer,
  } = await installMemoryFixture();
  const gmail = new FakeGmailMailbox({
    address: ADDRESS,
    sender: "Supplier <supplier@example.test>",
    subject: "Tomorrow's order",
    text: MAIL_TEXT,
  });
  gmail.serve();
  const agent = new MailAgent();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      agent.answer.bind(agent),
    ),
  );
  const account = await connectGmailMailbox(organisationId, owner, {
    label: "setup",
    address: ADDRESS,
  });
  const base = `/v1/control/organisations/${organisationId}`;
  const mailboxPath = `${base}/agent-mailboxes/${account}`;
  const plan = (person: Member = owner) =>
    readPlan(person, `${mailboxPath}/setup`);

  const first = await plan();
  expect(first.status).toBe(200);
  expect(first.plan).toMatchObject({
    agent: { agentId: null, name: "Mail assistant", state: "absent" },
    model: {
      kind: "consent_needed",
      review: {
        keySource: "platform",
        provider: "openai-compatible",
        model: PAID_DEFAULT,
        name: "Gemini 4 Hydrogen",
        recipients: "OpenRouter and Google Vertex AI",
        termsUrl: "https://openrouter.ai/docs/guides/features/zdr",
      },
    },
  });
  expect(Object.values(states(first.plan))).toEqual(
    Array.from({ length: 5 }, () => "missing"),
  );
  expect((await plan(admin)).status).toBe(200);
  expect((await plan(viewer)).status).toBe(404);
  const review = reviewOf(first.plan);
  const withoutTerms = await turnOnMailbox(
    owner,
    organisationId,
    account,
    null,
  );
  expect(withoutTerms).toMatchObject({
    status: 409,
    body: { error: "mailbox_model_terms_needed" },
  });
  const otherTerms = await turnOnMailbox(owner, organisationId, account, {
    ...review,
    model: PAID_OTHER,
  });
  expect(otherTerms).toMatchObject({
    status: 409,
    body: { error: "mailbox_model_changed" },
  });
  const refused = await turnOnMailbox(viewer, organisationId, account, review);
  expect(refused).toEqual({
    status: 404,
    body: { ok: false, error: "organisation_role_insufficient" },
  });
  expect(await mayDraftReplies(organisationId)).toBe(false);
  expect((await readMailbox(owner, mailboxPath)).policy).toMatchObject({
    kind: "disabled_by_default",
  });
  expect(await acceptances(organisationId)).toEqual([]);

  const pressed = await turnOnMailbox(owner, organisationId, account, review);
  expect(pressed, JSON.stringify(pressed.body)).toMatchObject({
    status: 200,
    body: { outcome: { accountId: account, changed: true, turnedOn: true } },
  });
  const done = await plan();
  expect(done.plan).toMatchObject({
    agent: { name: "Mail assistant", state: "assigned" },
    model: { kind: "approved", review: { model: PAID_DEFAULT } },
  });
  expect(Object.values(states(done.plan))).toEqual(
    Array.from({ length: 5 }, () => "met"),
  );
  const accepted = await acceptances(organisationId);
  expect(accepted).toEqual([
    {
      model: PAID_DEFAULT,
      evidenceReference: review.termsUrl,
      evidenceOwner: "Kiji",
      disclosedRecipients: review.recipients,
      reviewExpiresAt: review.reviewExpiresAt,
      consentedBy: owner.userId,
      consentReference: expect.stringMatching(/^receipt_/u),
      revoked: false,
    },
  ]);

  const on = await readMailbox(owner, mailboxPath);
  expect(on.policy).toMatchObject({
    kind: "enabled",
    maxActiveCases: 3,
    maxMessagesPerHour: 20,
    dailyTokenBudget: 1_000_000,
    maxMessageBytes: 262_144,
    maxAttachmentBytes: 5_242_880,
  });
  const policyVersion = on.policy.policyVersion;
  if (typeof policyVersion !== "number")
    throw new Error("The policy has no version");
  const authority = await turnAuthority(organisationId, account, policyVersion);
  expect(authority).toMatchObject({ ok: true });
  expect(authority.capabilities).toContain(CAPABILITY_KEYS.contextCaseRead);
  expect(await mayDraftReplies(organisationId)).toBe(true);
  expect(await readsMailbox(owner, account)).toBe(true);
  expect(await readsMailbox(admin, account)).toBe(true);
  expect(await readsMailbox(viewer, account)).toBe(false);

  const connector = await mailboxConnector(organisationId, account);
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
  await admit("first_message", "first_thread");
  await agentReads(agent, connector, PAID_DEFAULT);
  await expect
    .poll(() => gmail.drafts.size, { timeout: 60_000, interval: 500 })
    .toBe(1);

  env.PANTRY_PLATFORM_PI_MODEL = PAID_OTHER;
  onTestFinished(() => {
    delete env.PANTRY_PLATFORM_PI_MODEL;
  });
  const changed = await plan();
  expect(changed.plan?.model).toMatchObject({
    kind: "consent_needed",
    review: { model: PAID_OTHER, name: "Kimi K3" },
  });
  expect(states(changed.plan).model).toBe("missing");
  await admit("second_message", "second_thread");
  await runDueMailWork(connector);
  expect(await runInDurableObject(connector, waitingTurns)).toEqual([
    { messageId: "second_message", attempts: 1 },
  ]);
  expect(agent.readsOn(PAID_OTHER)).toBe(false);

  const continued = await turnOnMailbox(
    owner,
    organisationId,
    account,
    reviewOf(changed.plan),
  );
  expect(continued).toMatchObject({
    status: 200,
    body: { outcome: { changed: true, turnedOn: false } },
  });
  expect((await plan()).plan?.model.kind).toBe("approved");
  await agentReads(agent, connector, PAID_OTHER);
  expect(agent.routing()).toEqual([ZERO_RETENTION]);

  expect(await turnOffMailbox(owner, mailboxPath)).toMatchObject({
    status: 200,
  });
  expect((await plan()).plan?.model.kind).toBe("consent_needed");
  expect(
    (await acceptances(organisationId)).map((row) => [row.model, row.revoked]),
  ).toEqual([
    [PAID_DEFAULT, true],
    [PAID_OTHER, true],
  ]);

  Object.assign(task.meta, {
    mailboxTurnOn: {
      before: states(first.plan),
      refused: {
        withoutTerms: withoutTerms.body,
        otherTerms: otherTerms.body,
        viewer: refused.body,
      },
      ownerPress: pressed.body,
      after: states(done.plan),
      policy: on.policy,
      acceptance: accepted,
      modelChange: { held: "second_message", continued: continued.body },
      routing: agent.routing(),
    },
  });
}

class MailAgent {
  readonly requests: {
    model: unknown;
    provider: unknown;
    holdsMail: boolean;
  }[] = [];

  async answer({ request }: Parameters<HttpResponseResolver>[0]) {
    const raw: unknown = await request.json();
    this.requests.push({
      model: isRecord(raw) ? raw.model : null,
      provider: isRecord(raw) ? raw.provider : null,
      holdsMail: JSON.stringify(raw).includes("ten cases of butter"),
    });
    return draftReplyTurn(modelToolResults(raw), "Yes, we can add them.");
  }

  readsOn(model: string): boolean {
    return this.requests.some(
      (request) => request.model === model && request.holdsMail,
    );
  }

  routing(): unknown[] {
    const seen = new Map<string, unknown>();
    for (const request of this.requests)
      seen.set(JSON.stringify(request.provider), request.provider);
    return [...seen.values()];
  }
}

async function agentReads(
  agent: MailAgent,
  connector: MailboxConnector,
  model: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        if (!agent.readsOn(model)) await runDueMailWork(connector);
        return agent.readsOn(model);
      },
      { timeout: 60_000, interval: 500 },
    )
    .toBe(true);
}

function waitingTurns(_actor: unknown, state: DurableObjectState) {
  return state.storage.sql
    .exec<{ messageId: string; attempts: number }>(
      `SELECT provider_message_id AS messageId, attempts
       FROM connector_email_reply_turn ORDER BY provider_message_id`,
    )
    .toArray();
}

async function acceptances(organisationId: OrganisationId) {
  const rows = await fixtureDatabase()
    .prepare(
      `SELECT model, evidence_reference AS evidenceReference,
         evidence_owner AS evidenceOwner,
         disclosed_recipients AS disclosedRecipients,
         review_expires_at AS reviewExpiresAt,
         consented_by_user_id AS consentedBy,
         consent_reference AS consentReference, revoked_at AS revokedAt
       FROM gmail_inference_eligibility WHERE organisation_id = ?
       ORDER BY model`,
    )
    .bind(organisationId)
    .all<{
      model: string;
      evidenceReference: string;
      evidenceOwner: string;
      disclosedRecipients: string;
      reviewExpiresAt: number;
      consentedBy: string | null;
      consentReference: string;
      revokedAt: number | null;
    }>();
  return rows.results.map(({ revokedAt, ...row }) => ({
    ...row,
    revoked: revokedAt !== null,
  }));
}

async function readMailbox(
  person: Member,
  mailboxPath: string,
): Promise<Readonly<{ policy: Record<string, unknown> }>> {
  const response = await exports.default.fetch(
    `https://localhost${mailboxPath}`,
    { headers: commerceHeaders(person.session) },
  );
  const body: unknown = await response.json();
  if (
    !response.ok ||
    !isRecord(body) ||
    !isRecord(body.mailbox) ||
    !isRecord(body.mailbox.policy)
  )
    throw new Error(JSON.stringify(body));
  return { policy: body.mailbox.policy };
}

function states(plan: MailboxSetupPlan | null): Record<string, string> {
  if (plan === null) throw new Error("The setup plan is missing");
  return Object.fromEntries(
    plan.requirements.map((requirement) => [requirement.id, requirement.state]),
  );
}

async function turnAuthority(
  organisationId: OrganisationId,
  account: IntegrationAccountId,
  mailboxPolicyVersion: number,
): Promise<Readonly<{ ok: boolean; capabilities: readonly string[] }>> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const binding = await readAgentMailboxBinding({
    db: scope.database,
    organisationId,
    integrationAccountId: account,
  });
  if (!binding.ok) throw new Error(binding.error.code);
  const policy = await readCurrentOrganisationPolicySnapshot(
    scope.database,
    organisationId,
  );
  if (!policy.ok) throw new Error(policy.error.code);
  const compiled = await compileTurnAuthority({
    db: scope.database,
    accountAccess: scope.accountAccess,
    userAuthority: acceptedExecutionAuthority(
      "session_mailbox_setup",
      "turn_mailbox_setup",
    ),
    action: "execute",
    organisationId,
    requestAuthority: buildAgentMailboxAuthority({
      organisationId,
      integrationAccountId: account,
      mailboxBindingId: binding.value.binding.mailboxBindingId,
      bindingRevision: binding.value.binding.currentRevision,
      mailboxPolicyVersion,
    }).requestAuthority,
    policy: { version: policy.value.version },
  });
  return compiled.ok
    ? {
        ok: true,
        capabilities: compiled.value.effectiveGrantSet.capabilities.map(
          (capability) => capability.definition.capabilityId,
        ),
      }
    : { ok: false, capabilities: [compiled.error.code] };
}

async function mayDraftReplies(
  organisationId: OrganisationId,
): Promise<boolean> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const policy = await readCurrentOrganisationPolicySnapshot(
    scope.database,
    organisationId,
  );
  if (!policy.ok) throw new Error(policy.error.code);
  return (
    policy.value.authz.allowedTools.includes(
      CAPABILITY_KEYS.emailReplyPropose,
    ) &&
    !policy.value.authz.deniedTools.includes(CAPABILITY_KEYS.emailReplyPropose)
  );
}

async function readsMailbox(
  person: Member,
  account: IntegrationAccountId,
): Promise<boolean> {
  const scope = await requireOrganisationExecutionScope(
    env,
    person.organisationId,
  );
  const [membership, membershipRevision] = await Promise.all([
    readActiveOrganisationMembership(
      fixtureDatabase(),
      person.organisationId,
      person.userId,
    ),
    readActiveOrganisationMembershipRevision({
      db: scope.database,
      organisationId: person.organisationId,
    }),
  ]);
  if (membership === null || membershipRevision === null)
    throw new Error("The person has no role");
  const authorized = await authorizeMailSource(
    env,
    buildControlAuthority({
      organisationId: person.organisationId,
      userId: person.userId,
      membershipRevision,
      requesterPersonId: person.personId,
      role: membership.role,
    }).requestAuthority,
    account,
  );
  return authorized !== null;
}
