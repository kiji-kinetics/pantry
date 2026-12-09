import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { HttpResponse, http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";

import {
  issueControlSession,
  upsertUser,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  parseIntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { network } from "./network";
import { commerceWorkspace } from "./commerce-support";
import { controlReadHeaders } from "./hibernatable-socket-support";
import { assertNever, isRecord } from "@kiji-kinetics/std";

const PUBLIC_ORIGIN = "https://localhost";
const GMAIL_SUBJECT = "google-subject-e2e";
const GMAIL_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
] as const;
// Google reorders granted scopes and would canonicalise any shorthand; the
// fake token endpoint must not simply echo the request.
const GMAIL_GRANTED_SCOPES =
  "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/userinfo.email openid";
const WHATSAPP_APP_ID = "1000000000000001";
const WHATSAPP_WABA_ID = "4000000000000004";
const WHATSAPP_PHONE_NUMBER_ID = "5000000000000005";
const SLACK_SCOPES = [
  "app_mentions:read",
  "chat:write",
  "channels:history",
  "channels:read",
  "files:read",
  "groups:history",
  "groups:read",
  "im:history",
] as const;
type ProviderCase =
  | {
      readonly provider: "slack";
      readonly providerAccountId: "T12345678";
      readonly accountKind: "workspace";
      readonly expectedWebhookCount: 0;
      readonly expectedResourceCount: 1;
      readonly expectedGenerationCount: 1;
      readonly storesOrganisationCredential: true;
    }
  | {
      readonly provider: "gmail";
      readonly providerAccountId: typeof GMAIL_SUBJECT;
      readonly accountKind: "mailbox";
      readonly expectedWebhookCount: 0;
      readonly expectedResourceCount: 2;
      readonly expectedGenerationCount: 1;
      readonly storesOrganisationCredential: true;
    }
  | {
      readonly provider: "whatsapp";
      readonly providerAccountId: typeof WHATSAPP_PHONE_NUMBER_ID;
      readonly accountKind: "phone_number";
      readonly expectedWebhookCount: 0;
      readonly expectedResourceCount: 1;
      readonly expectedGenerationCount: 1;
      readonly storesOrganisationCredential: true;
    };

type ControlScenario = Readonly<{
  organisationId: OrganisationId;
  session: IssuedControlSession;
}>;

type ProviderStart = Readonly<{
  attemptId: string;
  authorizationUrl: URL;
}>;

type ProviderCall = Readonly<{
  provider: ProviderCase["provider"];
  operation: string;
  method: string;
  url: string;
}>;

type IntegrationAccountRow = Readonly<{
  integrationAccountId: string;
  providerAccountId: string;
  accountKind: string;
  lifecycle: string;
  capabilitySet: string;
}>;

const PROVIDERS: readonly ProviderCase[] = [
  {
    provider: "slack",
    providerAccountId: "T12345678",
    accountKind: "workspace",
    expectedWebhookCount: 0,
    expectedResourceCount: 1,
    expectedGenerationCount: 1,
    storesOrganisationCredential: true,
  },
  {
    provider: "gmail",
    providerAccountId: GMAIL_SUBJECT,
    accountKind: "mailbox",
    expectedWebhookCount: 0,
    expectedResourceCount: 2,
    expectedGenerationCount: 1,
    storesOrganisationCredential: true,
  },
  {
    provider: "whatsapp",
    providerAccountId: WHATSAPP_PHONE_NUMBER_ID,
    accountKind: "phone_number",
    expectedWebhookCount: 0,
    expectedResourceCount: 1,
    expectedGenerationCount: 1,
    storesOrganisationCredential: true,
  },
];

let providerCalls: ProviderCall[] = [];

it.each(PROVIDERS)(
  "$provider connects once through the public OAuth boundary",
  providerConnectionContract,
);

async function providerConnectionContract(row: ProviderCase): Promise<void> {
  providerCalls = [];
  network.use(...PROVIDER_HANDLERS);
  const scenario = await createControlScenario(row.provider);
  const started = await startProviderConnection(row, scenario);

  assertAuthorizationRequest(row, started.authorizationUrl);
  const callbackUrl = await providerCallbackUrl(row, started.authorizationUrl);
  const callback = await exports.default.fetch(callbackUrl);
  expect(callback.status).toBe(200);
  await expect(callback.text()).resolves.toContain(
    "pantry.provider-attempt.completed",
  );

  const attempt = await readProviderAttempt(scenario, started.attemptId);
  expect(attempt.status).toBe(200);
  const attemptBody = await attempt.json();
  expect(
    attemptBody,
    `provider calls: ${JSON.stringify(callsForProvider(row.provider))}`,
  ).toMatchObject({
    kind: "success",
    attempt: {
      attempt_id: started.attemptId,
      provider: row.provider,
      state: { kind: "connected" },
    },
  });

  const account = await readConnectedAccount(row, scenario.organisationId);
  await assertPublicAccountProjection(
    row,
    scenario,
    account.integrationAccountId,
  );
  await assertUsableCapability(row, scenario, account.integrationAccountId);
  await assertConnectionCardinality(row, scenario.organisationId);
  await assertCredentialIsEncrypted(row, scenario.organisationId);

  const providerCallCount = callsForProvider(row.provider).length;
  const replay = await exports.default.fetch(callbackUrl);
  expect(replay.status).toBe(200);
  expect(callsForProvider(row.provider)).toHaveLength(providerCallCount);
  await assertConnectionCardinality(row, scenario.organisationId);
}

async function createControlScenario(
  provider: ProviderCase["provider"],
): Promise<ControlScenario> {
  const now = Date.now() - 1_000;
  const owner = await upsertUser({
    db: env.DB,
    identity: {
      issuer: "https://accounts.google.com",
      subject: `provider-e2e-${provider}`,
      email: `${provider}@provider-e2e.example`,
      displayName: `${provider} E2E Owner`,
      emailVerified: true,
    },
    now,
  });
  const session = await issueControlSession({
    db: env.DB,
    userId: owner.userId,
    now,
    ttlMs: 30 * 60 * 1_000,
  });
  // The shared Console creates Organisations; this journey starts at a
  // Pantry Organisation that the account authority already knows.
  const client = { identity: owner, session };
  const organisationId = await commerceWorkspace(
    client,
    `${provider} Provider E2E`,
  );
  return { organisationId, session };
}

async function startProviderConnection(
  row: ProviderCase,
  scenario: ControlScenario,
): Promise<ProviderStart> {
  const response = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${scenario.organisationId}/providers/${row.provider}/start`,
    {
      method: "POST",
      headers: controlMutationHeaders(
        scenario.session,
        `provider-e2e-start-${row.provider}`,
      ),
      body: JSON.stringify(providerStartBody(row, scenario.organisationId)),
    },
  );
  expect(response.status).toBe(201);
  return parseProviderStart(await response.json());
}

function providerStartBody(
  row: ProviderCase,
  organisationId: OrganisationId,
): Readonly<Record<string, string>> {
  switch (row.provider) {
    case "slack":
    case "gmail":
    case "whatsapp":
      return { returnPath: `/portal/${organisationId}` };
    default:
      return assertNever(row, "unexpected provider row");
  }
}

function parseProviderStart(raw: unknown): ProviderStart {
  if (
    !isRecord(raw) ||
    raw.kind !== "success" ||
    typeof raw.authorization_url !== "string" ||
    !isRecord(raw.attempt) ||
    typeof raw.attempt.attempt_id !== "string"
  ) {
    throw new Error("provider start response is invalid");
  }
  return {
    attemptId: raw.attempt.attempt_id,
    authorizationUrl: new URL(raw.authorization_url),
  };
}

function assertAuthorizationRequest(row: ProviderCase, url: URL): void {
  expect(url.searchParams.get("redirect_uri")).toBe(
    `${PUBLIC_ORIGIN}/v1/control/providers/${row.provider}/callback`,
  );
  switch (row.provider) {
    case "slack":
      expect(url.origin).toBe("https://slack.com");
      expect(url.searchParams.get("scope")?.split(",")).toEqual(SLACK_SCOPES);
      return;
    case "gmail":
      expect(url.origin).toBe("https://accounts.google.com");
      expect(url.searchParams.get("scope")?.split(" ")).toEqual(GMAIL_SCOPES);
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("code_challenge")).toMatch(
        /^[A-Za-z0-9_-]{40,}$/u,
      );
      return;
    case "whatsapp":
      expect(url.origin).toBe("https://www.facebook.com");
      expect(url.searchParams.get("client_id")).toBe(WHATSAPP_APP_ID);
      expect(url.searchParams.get("config_id")).toBe("3000000000000003");
      return;
    default:
      return assertNever(row, "unexpected provider row");
  }
}

async function providerCallbackUrl(
  row: ProviderCase,
  authorizationUrl: URL,
): Promise<string> {
  const state = authorizationUrl.searchParams.get("state");
  if (state === null)
    throw new Error("provider authorization state is missing");
  const url = new URL(
    `${PUBLIC_ORIGIN}/v1/control/providers/${row.provider}/callback`,
  );
  url.searchParams.set("code", `provider-code-${row.provider}`);
  url.searchParams.set("state", state);
  return url.toString();
}

async function readProviderAttempt(
  scenario: ControlScenario,
  attemptId: string,
): Promise<Response> {
  return exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${scenario.organisationId}/provider-attempts/${attemptId}`,
    { headers: controlReadHeaders(scenario.session) },
  );
}

async function readConnectedAccount(
  row: ProviderCase,
  organisationId: OrganisationId,
): Promise<IntegrationAccountRow> {
  const record = await fixtureDatabase()
    .prepare(
      `SELECT integration_account_id AS integrationAccountId,
            provider_account_id AS providerAccountId,
            account_kind AS accountKind, lifecycle,
            capability_set AS capabilitySet
     FROM integration_account
     WHERE organisation_id = ? AND provider = ?`,
    )
    .bind(organisationId, row.provider)
    .first<IntegrationAccountRow>();
  if (record === null)
    throw new Error("connected integration account is missing");
  expect(record).toMatchObject({
    providerAccountId: row.providerAccountId,
    accountKind: row.accountKind,
    lifecycle: "active",
  });
  return record;
}

async function assertPublicAccountProjection(
  row: ProviderCase,
  scenario: ControlScenario,
  integrationAccountId: string,
): Promise<void> {
  const response = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${scenario.organisationId}/accounts`,
    { headers: controlReadHeaders(scenario.session) },
  );
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({
    ok: true,
    accounts: [
      {
        integrationAccountId,
        provider: row.provider,
        providerAccountId: row.providerAccountId,
        accountKind: row.accountKind,
        lifecycle: { kind: "active" },
      },
    ],
  });
  expect(body).not.toContain(providerCredential(row.provider));
}

async function assertUsableCapability(
  row: ProviderCase,
  scenario: ControlScenario,
  integrationAccountIdRaw: string,
): Promise<void> {
  const parsedIntegrationAccountId = parseIntegrationAccountId(
    integrationAccountIdRaw,
  );
  if (!parsedIntegrationAccountId.ok) {
    throw new Error("connected integration account ID is invalid");
  }
  const integrationAccountId = parsedIntegrationAccountId.value;
  switch (row.provider) {
    case "slack": {
      const response = await exports.default.fetch(
        `${PUBLIC_ORIGIN}/v1/control/organisations/${scenario.organisationId}/accounts/${integrationAccountId}/resources`,
        { headers: controlReadHeaders(scenario.session) },
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        kind: "success",
        page: {
          resources: [
            {
              canonical_resource_id: "C12345678",
              display_label: "#orders",
              access_state: "accessible",
            },
          ],
        },
      });
      return;
    }
    case "gmail":
      expect(
        JSON.parse(
          (await readConnectedAccount(row, scenario.organisationId))
            .capabilitySet,
        ),
      ).toEqual(["mailbox.ingress", "email.operational.propose"]);
      return;
    case "whatsapp":
      expect(
        JSON.parse(
          (await readConnectedAccount(row, scenario.organisationId))
            .capabilitySet,
        ),
      ).toEqual(["whatsapp.support.ingress"]);
      await assertWhatsAppSupportResource(scenario.organisationId);
      return;
    default:
      return assertNever(row, "unexpected provider row");
  }
}

async function assertWhatsAppSupportResource(
  organisationId: OrganisationId,
): Promise<void> {
  const resource = await fixtureDatabase()
    .prepare(
      `SELECT resource.canonical_resource_id AS canonicalResourceId,
            resource.display_label AS displayLabel,
            resource.access_state AS accessState,
            resource.resource_kind AS resourceKind
       FROM provider_discovered_resource AS resource
       JOIN provider_resource_snapshot AS snapshot
         ON snapshot.snapshot_revision = resource.snapshot_revision
      WHERE snapshot.organisation_id = ? AND snapshot.provider = 'whatsapp'`,
    )
    .bind(organisationId)
    .first<{
      canonicalResourceId: string;
      displayLabel: string;
      accessState: string;
      resourceKind: string;
    }>();
  expect(resource).toEqual({
    canonicalResourceId: "active_cases",
    displayLabel: "Active support Cases",
    accessState: "accessible",
    resourceKind: "active_support_cases",
  });
}

async function assertConnectionCardinality(
  row: ProviderCase,
  organisationId: OrganisationId,
): Promise<void> {
  const counts = await fixtureDatabase()
    .prepare(
      `SELECT
       (SELECT COUNT(*) FROM provider_connection_attempt
        WHERE organisation_id = ? AND provider = ?) AS attempts,
       (SELECT COUNT(*) FROM provider_connection
        WHERE organisation_id = ? AND provider = ?) AS connections,
       (SELECT COUNT(*) FROM integration_account
        WHERE organisation_id = ? AND provider = ?) AS accounts,
       (SELECT COUNT(*) FROM provider_credential_generation AS generation
        JOIN provider_connection AS connection
          ON connection.provider_connection_id = generation.provider_connection_id
        WHERE connection.organisation_id = ? AND connection.provider = ?) AS generations,
       (SELECT COUNT(*) FROM provider_webhook
        WHERE organisation_id = ? AND provider = ?) AS webhooks,
       (SELECT COUNT(*) FROM provider_discovered_resource AS resource
        JOIN provider_resource_snapshot AS snapshot
          ON snapshot.snapshot_revision = resource.snapshot_revision
        WHERE snapshot.organisation_id = ? AND snapshot.provider = ?) AS resources`,
    )
    .bind(
      organisationId,
      row.provider,
      organisationId,
      row.provider,
      organisationId,
      row.provider,
      organisationId,
      row.provider,
      organisationId,
      row.provider,
      organisationId,
      row.provider,
    )
    .first<{
      attempts: number;
      connections: number;
      accounts: number;
      generations: number;
      webhooks: number;
      resources: number;
    }>();
  expect(counts).toEqual({
    attempts: 1,
    connections: 1,
    accounts: 1,
    generations: row.expectedGenerationCount,
    webhooks: row.expectedWebhookCount,
    resources: row.expectedResourceCount,
  });
}

async function assertCredentialIsEncrypted(
  row: ProviderCase,
  organisationId: OrganisationId,
): Promise<void> {
  const credential = providerCredential(row.provider);
  const secrets = await fixtureDatabase()
    .prepare(
      `SELECT ciphertext_b64 AS ciphertext
     FROM vault_secret WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .all<{ ciphertext: string }>();
  if (!row.storesOrganisationCredential) {
    expect(secrets.results).toEqual([]);
    return;
  }
  expect(secrets.results.length).toBeGreaterThan(0);
  for (const secret of secrets.results) {
    expect(secret.ciphertext).not.toContain(credential);
  }
}

function providerCredential(provider: ProviderCase["provider"]): string {
  switch (provider) {
    case "slack":
      return "xoxb-provider-e2e";
    case "gmail":
      return "gmail-provider-e2e";
    case "whatsapp":
      return "whatsapp-signup-e2e";
  }
}

function controlMutationHeaders(
  session: IssuedControlSession,
  idempotencyKey: string,
): HeadersInit {
  return {
    ...controlReadHeaders(session),
    origin: PUBLIC_ORIGIN,
    "content-type": "application/json",
    "idempotency-key": idempotencyKey,
    "x-pantry-configuration-version": "1",
    "x-pantry-csrf": session.csrfToken,
  };
}

function callsForProvider(
  provider: ProviderCase["provider"],
): readonly ProviderCall[] {
  const calls: ProviderCall[] = [];
  for (const call of providerCalls) {
    if (call.provider === provider) calls.push(call);
  }
  return calls;
}

function recordProviderCall(
  provider: ProviderCase["provider"],
  operation: string,
  request: Readonly<{ method: string; url: string }>,
): void {
  providerCalls.push({
    provider,
    operation,
    method: request.method,
    url: request.url,
  });
}

const slackOAuthResolver: HttpResponseResolver = async ({ request }) => {
  recordProviderCall("slack", "oauth.exchange", request);
  const form = await request.formData();
  expect(form.get("client_id")).toBe("slack-e2e-client");
  expect(form.get("client_secret")).toBe("slack-e2e-secret");
  expect(form.get("redirect_uri")).toBe(
    `${PUBLIC_ORIGIN}/v1/control/providers/slack/callback`,
  );
  return HttpResponse.json({
    ok: true,
    app_id: "A12345678",
    access_token: providerCredential("slack"),
    scope: SLACK_SCOPES.join(","),
    bot_user_id: "U12345678",
    team: { id: "T12345678", name: "E2E Workspace" },
  });
};

const slackChannelsResolver: HttpResponseResolver = ({ request }) => {
  recordProviderCall("slack", "channels.list", request);
  expect(request.headers.get("authorization")).toBe(
    `Bearer ${providerCredential("slack")}`,
  );
  return HttpResponse.json({
    ok: true,
    channels: [
      {
        id: "C12345678",
        name: "orders",
        is_private: false,
        is_member: true,
        updated: 17,
      },
    ],
    response_metadata: { next_cursor: "" },
  });
};

const gmailOAuthResolver: HttpResponseResolver = async ({ request }) => {
  recordProviderCall("gmail", "oauth.exchange", request);
  const form = await request.formData();
  expect(form.get("client_id")).toBe("gmail-e2e-client");
  expect(form.get("client_secret")).toBe("gmail-e2e-secret");
  expect(form.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{40,}$/u);
  return HttpResponse.json({
    access_token: providerCredential("gmail"),
    refresh_token: "gmail-refresh-e2e",
    expires_in: 3_600,
    scope: GMAIL_GRANTED_SCOPES,
    id_token: gmailIdToken(),
  });
};

const whatsappOAuthResolver: HttpResponseResolver = ({ request }) => {
  recordProviderCall("whatsapp", "signup.exchange", request);
  return HttpResponse.json({ access_token: "whatsapp-signup-e2e" });
};

const whatsappDebugResolver: HttpResponseResolver = ({ request }) => {
  recordProviderCall("whatsapp", "signup.inspect", request);
  return HttpResponse.json({
    data: {
      is_valid: true,
      expires_at: 1_800_000_000,
      scopes: [
        "whatsapp_business_management",
        "whatsapp_business_messaging",
        "business_management",
      ],
      granular_scopes: [
        {
          scope: "whatsapp_business_management",
          target_ids: [WHATSAPP_WABA_ID],
        },
        { scope: "business_management", target_ids: ["6000000000000006"] },
      ],
    },
  });
};

const whatsappPhoneNumbersResolver: HttpResponseResolver = ({ request }) => {
  expect(request.headers.get("authorization")).toBe(
    "Bearer whatsapp-signup-e2e",
  );
  recordProviderCall("whatsapp", "phone-numbers.list", request);
  return HttpResponse.json({
    data: [
      {
        id: WHATSAPP_PHONE_NUMBER_ID,
        display_phone_number: "+15550001111",
        verified_name: "WhatsApp E2E",
      },
    ],
  });
};

const whatsappSubscribedAppsResolver: HttpResponseResolver = ({ request }) => {
  expect(request.headers.get("authorization")).toBe(
    "Bearer whatsapp-signup-e2e",
  );
  recordProviderCall(
    "whatsapp",
    request.method === "GET" ? "subscription.verify" : "subscription.create",
    request,
  );
  return request.method === "GET"
    ? HttpResponse.json({
        data: [{ whatsapp_business_api_data: { id: WHATSAPP_APP_ID } }],
      })
    : HttpResponse.json({ success: true });
};

const PROVIDER_HANDLERS = [
  http.post("https://slack.com/api/oauth.v2.access", slackOAuthResolver),
  http.get("https://slack.com/api/conversations.list", slackChannelsResolver),
  http.post("https://oauth2.googleapis.com/token", gmailOAuthResolver),
  http.get(
    "https://graph.facebook.com/v23.0/oauth/access_token",
    whatsappOAuthResolver,
  ),
  http.get(
    "https://graph.facebook.com/v23.0/debug_token",
    whatsappDebugResolver,
  ),
  http.get(
    `https://graph.facebook.com/v23.0/${WHATSAPP_WABA_ID}/phone_numbers`,
    whatsappPhoneNumbersResolver,
  ),
  http.all(
    `https://graph.facebook.com/v23.0/${WHATSAPP_WABA_ID}/subscribed_apps`,
    whatsappSubscribedAppsResolver,
  ),
];

function gmailIdToken(): string {
  const now = Math.floor(Date.now() / 1_000);
  return [
    base64UrlJson({ alg: "none", typ: "JWT" }),
    base64UrlJson({
      iss: "https://accounts.google.com",
      aud: "gmail-e2e-client",
      exp: now + 3_600,
      iat: now - 30,
      sub: GMAIL_SUBJECT,
      email: "gmail-e2e@example.com",
    }),
    "signature",
  ].join(".");
}

function base64UrlJson(value: unknown): string {
  return btoa(JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}
