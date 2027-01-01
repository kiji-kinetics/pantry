import { exports } from "cloudflare:workers";
import { HttpResponse, http } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { GMAIL_FULL_MAILBOX_SCOPES } from "@kiji-kinetics/connections/mail/gmail-authorization";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { changeAccess } from "./access-route-support";
import { commerceHeaders } from "./commerce-support";
import {
  connectGmailMailbox,
  googleIdToken,
  sendAs,
} from "./gmail-mailbox-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";

declare module "vitest" {
  interface TaskMeta {
    mailInboxReconnect?: Record<string, unknown>;
  }
}

const ADDRESS = "orders@example.test";
const LABEL = "reconnect";
const ORIGIN = "https://localhost";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

it(
  "asks the people who read a mailbox to reconnect it when Google refuses its sign-in, asks Google one time, and reads the mail again after the reconnect",
  { timeout: 120_000 },
  reconnectJourney,
);

type Google = {
  refreshes: number;
  codeExchanges: number;
  listTokens: string[];
};

async function reconnectJourney({ task }: TestContext): Promise<void> {
  const {
    organisationId,
    author: owner,
    reviewer: admin,
    viewer,
  } = await installMemoryFixture();
  const google = serveGoogle();

  const account = await connectGmailMailbox(organisationId, owner, {
    label: LABEL,
    address: ADDRESS,
    accessExpiresAt: Date.now() - 60_000,
  });
  await changeAccess(organisationId, owner.session, [
    {
      kind: "mode",
      capabilityId: CAPABILITY_KEYS.emailMailboxRead,
      mode: "enabled",
    },
    ...(["owner", "admin"] as const).map((role) => ({
      kind: "grant" as const,
      capabilityId: CAPABILITY_KEYS.emailMailboxRead,
      holder: { role },
      target: {
        kind: "provider_resource" as const,
        integrationRef: `integration:${account}`,
        resourceRef: `provider_resource:${EMAIL_MAILBOX_RESOURCE_SCOPE}`,
      },
    })),
  ]);
  expect(await mailboxes(owner)).toEqual([
    { integrationAccountId: account, displayName: ADDRESS, access: "readable" },
  ]);

  const refused = await readPage(owner, account);
  expect(refused).toEqual({
    status: 409,
    body: { ok: false, error: "mail_authorization_expired" },
  });
  expect(google.refreshes).toBe(1);

  const reconnectRequired = {
    integrationAccountId: account,
    displayName: ADDRESS,
    access: "reconnect_required",
  };
  expect(await mailboxes(owner)).toEqual([reconnectRequired]);
  expect(await mailboxes(admin)).toEqual([reconnectRequired]);
  expect(await mailboxes(viewer)).toEqual([]);
  expect(await integrationLifecycle(owner, account)).toEqual({
    kind: "reauth_required",
    reasonCode: "provider_grant_refused",
  });

  expect(await readPage(owner, account)).toEqual(refused);
  expect(await readPage(admin, account)).toEqual(refused);
  expect(google.refreshes).toBe(1);
  expect(google.listTokens).toEqual([]);

  expect((await startReconnect(viewer, organisationId, account)).status).toBe(
    404,
  );
  const reconnected = await reconnect(owner, organisationId, account);
  expect(reconnected).toEqual({
    terminalState: "connected",
    failureReason: null,
  });
  expect(await integrationLifecycle(owner, account)).toEqual({
    kind: "active",
  });

  expect(await mailboxes(owner)).toEqual([
    { integrationAccountId: account, displayName: ADDRESS, access: "readable" },
  ]);
  const page = await readPage(owner, account);
  expect(page).toEqual({
    status: 200,
    body: { kind: "page", messages: [], nextCursor: null },
  });
  expect(google.listTokens).toEqual(["reconnected-access"]);

  task.meta.mailInboxReconnect = {
    firstRead: refused.body,
    googleRefreshesForFourReads: google.refreshes,
    ownerAfterRefusal: reconnectRequired.access,
    viewerMailboxes: 0,
    integrationsAfterRefusal: "reauth_required provider_grant_refused",
    reconnect: reconnected.terminalState,
    readAfterReconnect: page.status,
  };
}

function serveGoogle(): Google {
  const google: Google = { refreshes: 0, codeExchanges: 0, listTokens: [] };
  network.use(
    http.post("https://oauth2.googleapis.com/token", async ({ request }) => {
      const body = new URLSearchParams(await request.text());
      if (body.get("grant_type") === "refresh_token") {
        google.refreshes += 1;
        return HttpResponse.json(
          {
            error: "invalid_grant",
            error_description: "Token has been expired or revoked.",
          },
          { status: 400 },
        );
      }
      google.codeExchanges += 1;
      return HttpResponse.json({
        access_token: "reconnected-access",
        refresh_token: "reconnected-refresh",
        expires_in: 3_600,
        scope: GMAIL_FULL_MAILBOX_SCOPES.join(" "),
        id_token: googleIdToken(LABEL, ADDRESS),
      });
    }),
    http.post("https://oauth2.googleapis.com/revoke", () =>
      HttpResponse.json({}),
    ),
    http.get(`${GMAIL}/profile`, () =>
      HttpResponse.json({ emailAddress: ADDRESS, historyId: "1000" }),
    ),
    http.get(`${GMAIL}/messages`, ({ request }) => {
      google.listTokens.push(
        (request.headers.get("authorization") ?? "").replace(/^Bearer /u, ""),
      );
      return HttpResponse.json({ resultSizeEstimate: 0 });
    }),
  );
  return google;
}

async function mailboxes(person: Member): Promise<unknown> {
  const response = await exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${person.organisationId}/mail-inbox`,
    { headers: commerceHeaders(person.session) },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return isRecord(body) ? body.accounts : body;
}

async function readPage(
  person: Member,
  account: IntegrationAccountId,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return sendAs(
    person,
    `/v1/control/organisations/${person.organisationId}/mail-inbox`,
    { kind: "page", integrationAccountId: account, query: "", cursor: null },
  );
}

async function integrationLifecycle(
  person: Member,
  account: IntegrationAccountId,
): Promise<unknown> {
  const response = await exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${person.organisationId}/accounts`,
    { headers: commerceHeaders(person.session) },
  );
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.accounts))
    throw new Error(`No account list: ${JSON.stringify(body)}`);
  const found: unknown = body.accounts.find(
    (entry: unknown) =>
      isRecord(entry) && entry.integrationAccountId === account,
  );
  return isRecord(found) ? found.lifecycle : found;
}

async function startReconnect(
  person: Member,
  organisationId: OrganisationId,
  account: IntegrationAccountId,
): Promise<Response> {
  const headers = commerceHeaders(person.session);
  headers.set("idempotency-key", crypto.randomUUID());
  headers.set(
    "x-pantry-configuration-version",
    String(await configurationVersion(organisationId)),
  );
  return exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${organisationId}/accounts/${account}/reconnect`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ returnPath: `/portal/${organisationId}` }),
    },
  );
}

async function reconnect(
  person: Member,
  organisationId: OrganisationId,
  account: IntegrationAccountId,
): Promise<Readonly<{ terminalState: string; failureReason: string | null }>> {
  const started = await startReconnect(person, organisationId, account);
  const body: unknown = await started.json();
  expect(started.status, JSON.stringify(body)).toBe(201);
  if (!isRecord(body) || typeof body.authorization_url !== "string")
    throw new Error("The reconnect returned no authorization address");
  const state = new URL(body.authorization_url).searchParams.get("state");
  if (state === null) throw new Error("The authorization has no state");
  const callback = new URL(`${ORIGIN}/v1/control/providers/gmail/callback`);
  callback.searchParams.set("code", "gmail-reconnect-code");
  callback.searchParams.set("state", state);
  const completed = await exports.default.fetch(callback.toString());
  const report =
    /"terminal_state":"(\w+)","failure_reason_code":(?:"(\w+)"|null)/u.exec(
      await completed.text(),
    );
  if (report === null) throw new Error("The popup reports no result");
  return { terminalState: report[1] ?? "", failureReason: report[2] ?? null };
}

async function configurationVersion(
  organisationId: OrganisationId,
): Promise<number> {
  const version = await fixtureDatabase()
    .prepare(
      "SELECT configuration_version FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first("configuration_version");
  if (typeof version !== "number")
    throw new Error("The Organisation has no configuration version");
  return version;
}
