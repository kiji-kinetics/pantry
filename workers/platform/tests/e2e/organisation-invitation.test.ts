import { env, exports } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import { newConversationId } from "@kiji-kinetics/control-api";

import { saveConversation } from "@kiji-kinetics/conversation/chat/store";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { platformConversation } from "./chat-journey-support";
import { commerceClient, commerceHeaders } from "./commerce-support";
import { network } from "./network";
import { operate } from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import { operateSignedIn } from "./passkey-support";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
  openRouterText,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    organisationInvitation?: Record<string, unknown>;
  }
}

const MODEL = "moonshotai/kimi-k3";
const BASE = `/v1/control/organisations/${ORGANISATION_ID}/invitations`;

it(
  "admits only the invited email, makes one membership for a repeated accept, keeps one invitation of a double invite and only its newest link, names who revoked, and refuses an expired or revoked invitation and a viewer",
  invitationJourney,
  90_000,
);

type Answer = Readonly<{ status: number; body: unknown; code: string | null }>;

async function invitationJourney(context: TestContext): Promise<void> {
  const { ownerSession } = await installSlackActorFixture();
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = 'receipt_invitation', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), ORGANISATION_ID)
    .run();
  const model = countingModel();
  network.use(model.handler);
  const invited = await commerceClient(`invite-a-${crypto.randomUUID()}`);
  const stranger = await commerceClient(`invite-b-${crypto.randomUUID()}`);

  const invitee = invited.identity.email;
  const link = await linkOf(
    ownerSession,
    await invite(ownerSession, invitee, "admin"),
  );
  const pending = await send(ownerSession, BASE, null);
  expect(pending.status).toBe(200);
  expect(JSON.stringify(pending.body)).toContain(link.invitationId);

  const wrongPerson = await accept(stranger.session, link);
  expect(wrongPerson).toMatchObject({
    status: 403,
    code: "organisation_invitation_email_mismatch",
  });
  const wrongToken = await accept(invited.session, {
    ...link,
    token: "a".repeat(43),
  });
  expect(wrongToken).toMatchObject({
    status: 404,
    code: "organisation_invitation_not_found",
  });

  const accepted = await accept(invited.session, link);
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  expect(accepted.body).toMatchObject({ member: { role: "admin" } });
  const again = await accept(invited.session, link);
  expect(again).toEqual(accepted);
  const grants = await fixtureDatabase()
    .prepare(
      "SELECT COUNT(*) AS count FROM service_role_grant WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(ORGANISATION_ID, invited.identity.userId)
    .first<{ count: number }>();
  expect(grants?.count).toBe(1);
  const taken = await accept(stranger.session, link);
  expect(taken.status).not.toBe(200);

  const conversationId = newConversationId();
  const saved = await saveConversation(
    await requireOrganisationExecutionScope(env, ORGANISATION_ID),
    invited.identity.userId,
    platformConversation(conversationId, "Spring menu", MODEL),
    0,
  );
  expect(saved.kind).toBe("saved");
  const message = await send(
    invited.session,
    `/v1/control/organisations/${ORGANISATION_ID}/chat`,
    {
      kind: "message",
      conversationId,
      requestId: "invitation_first",
      model: MODEL,
      text: "Add rhubarb tart to the notes.",
      browserContext: { kind: "unavailable" },
    },
  );
  expect(message.status, JSON.stringify(message.body)).toBe(200);
  await expect
    .poll(workKind.bind(null, invited.session, conversationId), {
      timeout: 20_000,
    })
    .toBe("ready");
  expect(model.calls()).toBe(1);

  const late = await commerceClient(`invite-late-${crypto.randomUUID()}`);
  const expired = await seedExpiredInvitation(
    late.identity.email,
    ownerSession,
  );
  expect(await accept(late.session, expired)).toMatchObject({
    status: 409,
    code: "organisation_invitation_expired",
  });

  const twice = await commerceClient(`invite-d-${crypto.randomUUID()}`);
  const first = await invite(ownerSession, twice.identity.email, "operator");
  const firstLink = await linkOf(ownerSession, first);
  const second = await invite(ownerSession, twice.identity.email, "operator");
  expect(outcomeOf(second)).toEqual({ ...outcomeOf(first), already: true });
  const otherRole = await invite(ownerSession, twice.identity.email, "admin");
  expect(otherRole).toMatchObject({ status: 409, code: "other_role_open" });
  const newestLink = await linkOf(ownerSession, second);
  expect(newestLink.token).not.toBe(firstLink.token);
  expect(await accept(twice.session, firstLink)).toMatchObject({
    status: 404,
    code: "organisation_invitation_not_found",
  });
  const twiceAccepted = await accept(twice.session, newestLink);
  expect(twiceAccepted.status, JSON.stringify(twiceAccepted.body)).toBe(200);
  expect(twiceAccepted.body).toMatchObject({ member: { role: "operator" } });

  const revokedPerson = await commerceClient(`invite-c-${crypto.randomUUID()}`);
  const toRevoke = await linkOf(
    ownerSession,
    await invite(ownerSession, revokedPerson.identity.email, "viewer"),
  );
  const revoked = await revoke(invited.session, toRevoke.invitationId);
  expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
  expect(await revoke(invited.session, toRevoke.invitationId)).toMatchObject({
    status: 404,
    code: "invitation_not_found",
  });
  expect(await accept(revokedPerson.session, toRevoke)).toMatchObject({
    status: 409,
    code: "organisation_invitation_closed",
  });

  const renewed = await linkOf(
    ownerSession,
    await invite(ownerSession, revokedPerson.identity.email, "viewer"),
  );
  expect(renewed.invitationId).not.toBe(toRevoke.invitationId);
  const viewerJoined = await accept(revokedPerson.session, renewed);
  expect(viewerJoined.body).toMatchObject({ member: { role: "viewer" } });

  const pendingBeforeViewer = await send(ownerSession, BASE, null);
  const viewerAnswers = [
    await operate(
      { organisationId: ORGANISATION_ID },
      revokedPerson,
      "member.invite",
      { email: `viewer-pick-${crypto.randomUUID()}@example.test`, role: "admin" },
    ),
    await revoke(revokedPerson.session, expired.invitationId),
    await send(
      revokedPerson.session,
      `${BASE}/${expired.invitationId}/link`,
      {},
    ),
  ].map(({ status }) => status);
  expect(viewerAnswers).toEqual([404, 404, 404]);
  expect(await send(ownerSession, BASE, null)).toEqual(pendingBeforeViewer);

  const audit = await fixtureDatabase()
    .prepare(
      `SELECT operation, actor_user_id AS actor, target_id AS target
       FROM onboarding_audit_event
       WHERE organisation_id = ? AND target_kind = 'invitation'`,
    )
    .bind(ORGANISATION_ID)
    .all<{ operation: string; actor: string; target: string }>();
  const owner = ownerSession.session.userId;
  const row = (operation: string, actor: string, target: string) => ({
    operation: `organisation.invitation.${operation}`,
    actor,
    target,
  });
  const byTarget = (
    left: { operation: string; target: string },
    right: { operation: string; target: string },
  ): number =>
    `${left.target}:${left.operation}`.localeCompare(
      `${right.target}:${right.operation}`,
    );
  expect([...audit.results].sort(byTarget)).toEqual(
    [
      row("issue", owner, link.invitationId),
      row("link", owner, link.invitationId),
      row("accept", invited.identity.userId, link.invitationId),
      row("issue", owner, firstLink.invitationId),
      row("link", owner, firstLink.invitationId),
      row("link", owner, firstLink.invitationId),
      row("accept", twice.identity.userId, firstLink.invitationId),
      row("issue", owner, toRevoke.invitationId),
      row("link", owner, toRevoke.invitationId),
      row("revoke", invited.identity.userId, toRevoke.invitationId),
      row("issue", owner, renewed.invitationId),
      row("link", owner, renewed.invitationId),
      row("accept", revokedPerson.identity.userId, renewed.invitationId),
    ].sort(byTarget),
  );
  const receipts = await fixtureDatabase()
    .prepare(
      `SELECT response_body AS body FROM control_mutation_receipt
       WHERE organisation_scope = ?`,
    )
    .bind(ORGANISATION_ID)
    .all<{ body: string }>();
  const written = JSON.stringify(receipts.results);
  for (const each of [link, firstLink, newestLink, toRevoke, renewed]) {
    expect(written).toContain(each.invitationId);
    expect(written).not.toContain(each.token);
  }

  const members = await fixtureDatabase()
    .prepare(
      "SELECT user_id AS userId FROM service_role_grant WHERE organisation_id = ? AND status = 'active'",
    )
    .bind(ORGANISATION_ID)
    .all<{ userId: string }>();
  const memberIds = members.results.map((row) => row.userId);
  for (const refused of [stranger, late])
    expect(memberIds).not.toContain(refused.identity.userId);

  context.task.meta.organisationInvitation = {
    wrongPerson,
    wrongToken,
    accepted: accepted.status,
    secondAcceptSame: JSON.stringify(again) === JSON.stringify(accepted),
    grantRows: grants?.count,
    takenByAnother: taken.status,
    chatTurn: message.status,
    modelCalls: model.calls(),
    expired: "organisation_invitation_expired",
    doubleInvite: [first, second, otherRole].map(({ status }) => status),
    revokedBy: revoked.body,
    viewerRefused: viewerAnswers,
    auditRows: audit.results,
  };
}

type Link = Readonly<{ invitationId: string; token: string }>;

async function invite(
  owner: IssuedControlSession,
  email: string,
  role: "admin" | "operator" | "viewer",
): Promise<Answer> {
  return coded(
    await operateSignedIn(ORGANISATION_ID, { session: owner }, "member.invite", {
      email,
      role,
    }),
  );
}

function outcomeOf({ body }: Answer): Record<string, unknown> {
  if (!isRecord(body) || !isRecord(body.outcome))
    throw new Error(`Invalid invitation answer: ${JSON.stringify(body)}`);
  return body.outcome;
}

async function linkOf(
  owner: IssuedControlSession,
  invited: Answer,
): Promise<Link> {
  const invitationId = String(outcomeOf(invited).invitationId);
  const { status, body } = await send(
    owner,
    `${BASE}/${invitationId}/link`,
    {},
  );
  if (status !== 200 || !isRecord(body) || typeof body.token !== "string")
    throw new Error(`No invitation link: ${status} ${JSON.stringify(body)}`);
  return { invitationId, token: body.token };
}

async function revoke(
  person: IssuedControlSession,
  invitationId: string,
): Promise<Answer> {
  return coded(
    await operate(
      { organisationId: ORGANISATION_ID },
      { session: person },
      "invitation.revoke",
      { invitationId },
    ),
  );
}

function accept(session: IssuedControlSession, link: Link): Promise<Answer> {
  return send(session, `${BASE}/${link.invitationId}/accept`, {
    token: link.token,
  });
}

async function seedExpiredInvitation(
  email: string,
  owner: IssuedControlSession,
): Promise<Link> {
  const token = "expired".padEnd(43, "x");
  const invitationId = `invitation_${crypto.randomUUID()}`;
  const sent = Date.now() - 8 * 24 * 60 * 60 * 1000;
  await fixtureDatabase()
    .prepare(
      `INSERT INTO organisation_invitation (organisation_id, invitation_id, email,
         role, token_hash, invited_by_user_id, created_at, expires_at, state)
       VALUES (?, ?, ?, 'operator', ?, ?, ?, ?, 'pending')`,
    )
    .bind(
      ORGANISATION_ID,
      invitationId,
      email,
      await sha256Hex(token),
      owner.session.userId,
      sent,
      sent + 7 * 24 * 60 * 60 * 1000,
    )
    .run();
  return { invitationId, token };
}

async function send(
  session: IssuedControlSession,
  path: string,
  body: unknown,
): Promise<Answer> {
  const headers = commerceHeaders(session);
  if (body !== null)
    headers.set("idempotency-key", `invitation-${crypto.randomUUID()}`);
  const response = await exports.default.fetch(`https://localhost${path}`, {
    method: body === null ? "GET" : "POST",
    headers,
    ...(body === null ? {} : { body: JSON.stringify(body) }),
  });
  return coded({ status: response.status, body: await response.json() });
}

function coded({
  status,
  body,
}: Readonly<{ status: number; body: unknown }>): Answer {
  return {
    status,
    body,
    code:
      isRecord(body) && typeof body.error === "string" ? body.error : null,
  };
}

async function workKind(
  session: IssuedControlSession,
  conversationId: ReturnType<typeof newConversationId>,
): Promise<string | null> {
  const answer = await send(
    session,
    `/v1/control/organisations/${ORGANISATION_ID}/chat?conversation=${conversationId}&observe=true`,
    null,
  );
  const body = answer.body;
  return isRecord(body) &&
    isRecord(body.conversation) &&
    isRecord(body.conversation.work) &&
    typeof body.conversation.work.kind === "string"
    ? body.conversation.work.kind
    : null;
}

function countingModel(): {
  readonly handler: ReturnType<typeof http.post>;
  readonly calls: () => number;
} {
  let calls = 0;
  return {
    calls: () => calls,
    handler: http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      async ({ request }: Parameters<HttpResponseResolver>[0]) => {
        await request.json();
        calls += 1;
        return openRouterText(
          JSON.stringify({
            kind: "reply",
            text: "Rhubarb tart is in the notes.",
          }),
          `invitation_${String(calls)}`,
        );
      },
    ),
  };
}
