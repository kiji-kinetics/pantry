import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import { decodeBase64, encodeBase64Url, isRecord } from "@kiji-kinetics/std";
import {
  mailboxModelConsentRequest,
  parseMailboxSetupPlan,
  type MailboxModelReview,
  type MailboxSetupPlan,
} from "@kiji-kinetics/control-api";
import { resolveActiveConnectorActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { ConnectorDO } from "../../src/actors/connector";
import {
  readEmailRuntime,
  type EmailProcessingState,
} from "@kiji-kinetics/area-inbox/server/actors/connector-email";
import { runConnectorEmailEvaluation } from "@kiji-kinetics/area-inbox/server/actors/connector-email-evaluation";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
  EMAIL_OPERATIONAL_RESOURCE_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { storeVaultSecret } from "@kiji-kinetics/authority/credential-vault/index";
import { parseVaultHandle } from "@kiji-kinetics/authority/credential-vault/domain";
import { registerEmailMailboxAccount } from "@kiji-kinetics/area-inbox/server/data/email-mailbox";
import { gmailConnectorId } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { createActiveConnectedIntegration } from "@kiji-kinetics/connections/data/integration-account";
import { persistProviderResourceSnapshot } from "@kiji-kinetics/connections/data/provider-resource";
import { GMAIL_FULL_MAILBOX_SCOPES } from "@kiji-kinetics/connections/mail/gmail-authorization";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { operate } from "./operation-support";
import { operateSignedIn } from "./passkey-support";
import { commerceHeaders } from "./commerce-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import type { Member } from "./memory-support";
import { network } from "./network";
import { openRouterText, openRouterToolCall } from "./slack-journey-support";
import { modelToolResults } from "./chat-journey-support";
import { fixtureDatabase } from "./organisation-database";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

export type MailboxConnector = DurableObjectStub<ConnectorDO>;

export async function connectGmailMailbox(
  organisationId: OrganisationId,
  owner: Pick<Member, "userId">,
  mailbox: Readonly<{
    label: string;
    address: string;
    capabilities?: readonly string[];
    accessExpiresAt?: number;
  }>,
): Promise<IntegrationAccountId> {
  const now = Date.now();
  const { label, address } = mailbox;
  const handle = parseVaultHandle(
    `vault:${organisationId.toLowerCase()}:gmail:${label}:oauth:g1`,
  );
  if (!handle.ok) throw new Error("Vault handle invalid");
  const stored = await storeVaultSecret({
    db: fixtureDatabase(),
    keys: env,
    organisationId,
    handle: handle.value,
    now,
    secret: {
      kind: "oauth_tokens",
      accessToken: `${label}-e2e-token`,
      refreshToken: `${label}-e2e-refresh`,
      expiry: {
        kind: "expires",
        expiresAt: mailbox.accessExpiresAt ?? now + 3_600_000,
      },
    },
  });
  if (!stored.ok) throw new Error(stored.error.code);
  const connected = await createActiveConnectedIntegration(fixtureDatabase(), {
    organisationId,
    provider: "gmail",
    authorizationProduct: "full_mailbox_pilot",
    providerSubjectId: label,
    environment: "development",
    authMode: "shared_pantry_app",
    authority: { kind: "connection_credential", credentialRef: handle.value },
    grantedScopes: GMAIL_FULL_MAILBOX_SCOPES,
    createdByUserId: owner.userId,
    providerAccountId: label,
    accountKind: "mailbox",
    displayName: address,
    capabilities: mailbox.capabilities ?? [CAPABILITY_KEYS.emailMailboxRead],
    audiencePolicy: { kind: "operator" },
    retentionPolicy: { kind: "organisation_default" },
    now,
  });
  const account = parseIntegrationAccountId(
    connected.account.integrationAccountId,
  );
  if (!account.ok) throw new Error(account.error.code);
  await persistProviderResourceSnapshot({
    db: fixtureDatabase(),
    organisationId,
    integrationAccountId: account.value,
    provider: "gmail",
    environment: "development",
    resources: [
      {
        canonicalResourceId: EMAIL_MAILBOX_RESOURCE_SCOPE,
        providerResourceId: label,
        providerAccountId: label,
        displayLabel: address,
        accessState: "accessible",
        providerRevision: "credential:1",
        resourceKind: "gmail_mailbox",
      },
      {
        canonicalResourceId: EMAIL_OPERATIONAL_RESOURCE_SCOPE,
        providerResourceId: label,
        providerAccountId: label,
        displayLabel: "Operational email proposals",
        accessState: "accessible",
        providerRevision: "credential:1",
        resourceKind: "gmail_operational",
      },
    ],
    now,
  });
  const registered = await registerEmailMailboxAccount({
    db: fixtureDatabase(),
    organisationId,
    integrationAccountId: account.value,
    environment: "development",
    googleSubject: label,
    observedAddress: address,
    now,
  });
  if (!registered.ok) throw new Error(registered.error.code);
  return account.value;
}

type Answer = Readonly<{ status: number; body: unknown }>;

export function turnOnMailbox(
  person: Pick<Member, "session">,
  organisationId: OrganisationId,
  account: IntegrationAccountId,
  accepted: MailboxModelReview | null,
  agent: string | null = null,
): Promise<Answer> {
  return operateSignedIn(organisationId, person, "agent_mailbox.turn_on", {
    accountId: account,
    agent,
    acceptedModel:
      accepted === null ? null : mailboxModelConsentRequest(accepted),
  });
}

export type MailboxLimitsGiven = Readonly<
  Partial<
    Record<
      | "activeCases"
      | "messagesEachHour"
      | "tokensEachDay"
      | "messageBytes"
      | "attachmentBytes",
      number
    >
  >
>;

export function limitMailbox(
  person: Pick<Member, "session">,
  organisationId: OrganisationId,
  account: IntegrationAccountId,
  limits: MailboxLimitsGiven,
): Promise<Answer> {
  return operateSignedIn(organisationId, person, "agent_mailbox.limits_set", {
    accountId: account,
    activeCases: null,
    messagesEachHour: null,
    tokensEachDay: null,
    messageBytes: null,
    attachmentBytes: null,
    ...limits,
  });
}

export async function setUpMailbox(
  person: Pick<Member, "session">,
  organisationId: OrganisationId,
  account: IntegrationAccountId,
  limits: MailboxLimitsGiven | null = null,
): Promise<void> {
  const { plan } = await readPlan(
    person,
    `/v1/control/organisations/${organisationId}/agent-mailboxes/${account}/setup`,
  );
  const on = await turnOnMailbox(
    person,
    organisationId,
    account,
    plan?.model.kind === "consent_needed" ? plan.model.review : null,
  );
  expect(on, JSON.stringify(on.body)).toMatchObject({
    status: 200,
    body: { outcome: { turnedOn: true } },
  });
  if (limits === null) return;
  const limited = await limitMailbox(person, organisationId, account, limits);
  expect(limited, JSON.stringify(limited.body)).toMatchObject({
    status: 200,
    body: { outcome: { changed: true } },
  });
}

export function linkMailSender(
  person: Pick<Member, "session">,
  organisationId: OrganisationId,
  account: string,
  address: string,
  supplierId: string | null,
): Promise<Answer> {
  return operate({ organisationId }, person, "mail_sender_supplier.set", {
    accountId: account,
    address,
    supplierId,
  });
}

export async function sendAs(
  person: Member,
  path: string,
  body: unknown,
  idempotencyKey: string = crypto.randomUUID(),
): Promise<Answer> {
  const headers = commerceHeaders(person.session);
  headers.set("idempotency-key", idempotencyKey);
  const response = await exports.default.fetch(`https://localhost${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function mailboxOfPath(
  mailboxPath: string,
): Readonly<{ organisationId: string; accountId: string }> {
  const [, organisationId, accountId] =
    /\/organisations\/([^/]+)\/agent-mailboxes\/([^/]+)$/u.exec(mailboxPath) ??
    [];
  if (organisationId === undefined || accountId === undefined)
    throw new Error(`Not a mailbox path: ${mailboxPath}`);
  return { organisationId, accountId };
}

export async function checkMailbox(
  person: Member,
  mailboxPath: string,
  idempotencyKey?: string,
): Promise<Answer> {
  const { organisationId, accountId } = mailboxOfPath(mailboxPath);
  const answer = await operate(
    { organisationId },
    person,
    "agent_mailbox.check",
    { accountId },
    idempotencyKey,
  );
  const outcome = isRecord(answer.body) ? answer.body.outcome : null;
  if (answer.status !== 200 || !isRecord(outcome)) return answer;
  return {
    status: 200,
    body:
      outcome.result === "scheduled" && typeof outcome.at === "string"
        ? { kind: "scheduled", at: Date.parse(outcome.at) }
        : { kind: "observed" },
  };
}

export function resumeMailbox(
  person: Member,
  mailboxPath: string,
): Promise<Answer> {
  const { organisationId, accountId } = mailboxOfPath(mailboxPath);
  return operate({ organisationId }, person, "agent_mailbox.resume", {
    accountId,
    skipMessageId: null,
  });
}

export function turnOffMailbox(
  person: Member,
  mailboxPath: string,
): Promise<Answer> {
  const { organisationId, accountId } = mailboxOfPath(mailboxPath);
  return operate({ organisationId }, person, "agent_mailbox.turn_off", {
    accountId,
  });
}

export async function mailboxConnector(
  organisationId: OrganisationId,
  account: IntegrationAccountId,
): Promise<MailboxConnector> {
  const connectorId = gmailConnectorId(account);
  if (!connectorId.ok) throw new Error("Invalid connector");
  const connector = await resolveActiveConnectorActor({
    env,
    namespace: env.CONNECTOR,
    organisationId,
    connectorId: connectorId.value,
    now: Date.now(),
  });
  if (!connector.ok) throw new Error(connector.error.code);
  return connector.value;
}

export async function mailRuntime(connector: MailboxConnector) {
  const stored = await runInDurableObject(connector, readRuntime);
  if (stored === null) throw new Error("The mailbox has no mail runtime");
  return stored;
}

export async function mailProcessing(
  connector: MailboxConnector,
): Promise<EmailProcessingState> {
  return (await mailRuntime(connector)).processing;
}

function readRuntime(_actor: unknown, state: DurableObjectState) {
  return readEmailRuntime(state.storage.sql);
}

export async function evaluateAt(
  organisationId: OrganisationId,
  now: number,
  _actor: unknown,
  state: DurableObjectState,
) {
  return runConnectorEmailEvaluation({
    scope: await requireOrganisationExecutionScope(env, organisationId),
    env,
    storage: state.storage,
    now,
    fetcher: fetch,
  });
}

export function scheduledAt(
  checked: Readonly<{ status: number; body: unknown }>,
): number {
  const body = checked.body;
  if (
    checked.status !== 200 ||
    !isRecord(body) ||
    body.kind !== "scheduled" ||
    typeof body.at !== "number"
  )
    throw new Error(`Not a scheduled check: ${JSON.stringify(checked)}`);
  return body.at;
}

export function readReplyTurns(_actor: unknown, state: DurableObjectState) {
  return state.storage.sql
    .exec<{ messageId: string; caseId: string }>(
      `SELECT provider_message_id AS messageId, case_id AS caseId
       FROM connector_email_reply_turn ORDER BY provider_message_id`,
    )
    .toArray();
}

export async function selfTestCount(
  organisationId: OrganisationId,
): Promise<number> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT COUNT(*) AS total FROM email_self_test WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export function decodeRaw(encoded: string): string {
  return new TextDecoder().decode(
    decodeBase64(encoded.replaceAll("-", "+").replaceAll("_", "/")) ??
      new Uint8Array(),
  );
}

export function header(encoded: string, name: string): string | null {
  const head = decodeRaw(encoded).split("\r\n\r\n")[0] ?? "";
  return (
    head
      .split("\r\n")
      .find((line) => line.startsWith(`${name}: `))
      ?.slice(name.length + 2) ?? null
  );
}

export function draftBody(encoded: string): string {
  return new TextDecoder().decode(
    decodeBase64(
      (decodeRaw(encoded).split("\r\n\r\n")[1] ?? "").replaceAll(/\s+/gu, ""),
    ) ?? new Uint8Array(),
  );
}

export function googleIdToken(subject: string, email: string): string {
  const now = Math.floor(Date.now() / 1_000);
  return [
    base64UrlJson({ alg: "none", typ: "JWT" }),
    base64UrlJson({
      iss: "https://accounts.google.com",
      aud: env.GMAIL_OAUTH_CLIENT_ID,
      exp: now + 3_600,
      iat: now - 30,
      sub: subject,
      email,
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

export async function runDueMailWork(
  connector: MailboxConnector,
): Promise<void> {
  await runInDurableObject(connector, (_actor, state) => {
    state.storage.sql.exec(
      "UPDATE connector_email_reply_turn SET available_at = 0",
    );
  });
  await runAlarmHandler(connector);
}

export type FakeGmailMail = Readonly<{
  address: string;
  sender: string;
  subject: string;
  text: string;
}>;

type FakeGmailAttachment = Readonly<{
  attachmentId: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}>;

export type FakeGmailArrival = Readonly<{
  sender?: string;
  attachments?: readonly FakeGmailAttachment[];
  date?: string;
}>;

export class FakeGmailMailbox {
  historyId = 1000;
  arrivals: {
    id: string;
    threadId: string;
    historyId: number;
    mail: FakeGmailArrival;
  }[] = [];
  drafts = new Map<string, { raw: string; threadId: string }>();
  sent = 0;
  unexpected: string[] = [];
  attachmentReads: string[] = [];

  constructor(private readonly mail: FakeGmailMail) {}

  arrive(id: string, threadId: string, mail: FakeGmailArrival = {}): void {
    this.historyId += 5;
    this.arrivals.push({ id, threadId, historyId: this.historyId, mail });
  }

  private message(arrival: (typeof this.arrivals)[number]) {
    const headers = [
      { name: "From", value: arrival.mail.sender ?? this.mail.sender },
      { name: "To", value: this.mail.address },
      { name: "Subject", value: this.mail.subject },
      { name: "Message-ID", value: `<${arrival.id}@example.test>` },
      ...(arrival.mail.date === undefined
        ? []
        : [{ name: "Date", value: arrival.mail.date }]),
    ];
    const body = {
      data: encodeBase64Url(new TextEncoder().encode(this.mail.text)),
    };
    const files = arrival.mail.attachments ?? [];
    return {
      id: arrival.id,
      threadId: arrival.threadId,
      labelIds: ["INBOX", "UNREAD"],
      sizeEstimate: 2_048,
      internalDate: String(Date.now() - 60_000),
      payload:
        files.length === 0
          ? { mimeType: "text/plain", headers, body }
          : {
              mimeType: "multipart/mixed",
              headers,
              parts: [
                { mimeType: "text/plain", body },
                ...files.map((file) => ({
                  mimeType: file.mimeType,
                  filename: file.filename,
                  body: {
                    attachmentId: file.attachmentId,
                    size: file.bytes.length,
                  },
                })),
              ],
            },
    };
  }

  serve(): void {
    network.use(
      http.get(`${GMAIL}/profile`, () =>
        HttpResponse.json({
          emailAddress: this.mail.address,
          historyId: String(this.historyId),
        }),
      ),
      http.post(`${GMAIL}/watch`, () =>
        HttpResponse.json({
          historyId: String(this.historyId),
          expiration: String(Date.now() + 2 * 86_400_000),
        }),
      ),
      http.post(`${GMAIL}/stop`, () => new HttpResponse(null, { status: 204 })),
      http.get(`${GMAIL}/history`, ({ request }) => {
        const start = Number(
          new URL(request.url).searchParams.get("startHistoryId"),
        );
        return HttpResponse.json({
          historyId: String(this.historyId),
          history: this.arrivals
            .filter((arrival) => arrival.historyId > start)
            .map((arrival) => ({
              id: String(arrival.historyId),
              messages: [{ id: arrival.id, threadId: arrival.threadId }],
              messagesAdded: [
                {
                  message: {
                    id: arrival.id,
                    threadId: arrival.threadId,
                    labelIds: ["INBOX", "UNREAD"],
                  },
                },
              ],
            })),
        });
      }),
      http.get(`${GMAIL}/messages`, () => HttpResponse.json({ messages: [] })),
      http.get(`${GMAIL}/messages/:messageId`, ({ params }) => {
        const arrival = this.arrivals.find(
          (candidate) => candidate.id === params.messageId,
        );
        if (arrival === undefined)
          return HttpResponse.json({ error: { code: 404 } }, { status: 404 });
        return HttpResponse.json(this.message(arrival));
      }),
      http.get(`${GMAIL}/threads/:threadId`, ({ params }) => {
        const messages = this.arrivals
          .filter(({ threadId }) => threadId === params.threadId)
          .map((arrival) => this.message(arrival));
        return messages.length === 0
          ? HttpResponse.json({ error: { code: 404 } }, { status: 404 })
          : HttpResponse.json({ id: params.threadId, messages });
      }),
      http.get(
        `${GMAIL}/messages/:messageId/attachments/:attachmentId`,
        ({ params }) => {
          const file = this.arrivals
            .find((candidate) => candidate.id === params.messageId)
            ?.mail.attachments?.find(
              (each) => each.attachmentId === params.attachmentId,
            );
          if (file === undefined)
            return HttpResponse.json({ error: { code: 404 } }, { status: 404 });
          this.attachmentReads.push(file.attachmentId);
          return HttpResponse.json({
            size: file.bytes.length,
            data: encodeBase64Url(file.bytes),
          });
        },
      ),
      http.get(`${GMAIL}/drafts`, ({ request }) => {
        const query = new URL(request.url).searchParams.get("q");
        const drafts: { id: string }[] = [];
        for (const [id, draft] of this.drafts)
          if (query === `rfc822msgid:${header(draft.raw, "Message-ID")}`)
            drafts.push({ id });
        return HttpResponse.json({ drafts });
      }),
      http.get(`${GMAIL}/drafts/:draftId`, ({ params }) => {
        const id = String(params.draftId);
        const draft = this.drafts.get(id);
        if (draft === undefined)
          return HttpResponse.json({ error: { code: 404 } }, { status: 404 });
        return HttpResponse.json({
          id,
          message: {
            id: `message_${id}`,
            threadId: draft.threadId,
            payload: {
              mimeType: "text/plain",
              headers: [
                { name: "From", value: this.mail.address },
                {
                  name: "To",
                  value: header(draft.raw, "To") ?? this.mail.sender,
                },
                {
                  name: "Subject",
                  value:
                    header(draft.raw, "Subject") ?? `Re: ${this.mail.subject}`,
                },
              ],
              body: {
                data: encodeBase64Url(
                  new TextEncoder().encode(draftBody(draft.raw)),
                ),
              },
            },
          },
        });
      }),
      http.post(`${GMAIL}/drafts`, async ({ request }) => {
        const raw: unknown = await request.json();
        if (
          !isRecord(raw) ||
          !isRecord(raw.message) ||
          typeof raw.message.raw !== "string"
        )
          throw new Error("Invalid Gmail draft");
        const id = `draft_${this.drafts.size + 1}`;
        const threadId =
          typeof raw.message.threadId === "string" ? raw.message.threadId : "";
        this.drafts.set(id, { raw: raw.message.raw, threadId });
        return HttpResponse.json({
          id,
          message: { id: `message_${id}`, threadId },
        });
      }),
      http.put(`${GMAIL}/drafts/:draftId`, async ({ request, params }) => {
        const id = String(params.draftId);
        const raw: unknown = await request.json();
        const draft = this.drafts.get(id);
        if (
          draft === undefined ||
          !isRecord(raw) ||
          !isRecord(raw.message) ||
          typeof raw.message.raw !== "string"
        )
          throw new Error("Invalid Gmail draft update");
        this.drafts.set(id, { ...draft, raw: raw.message.raw });
        return HttpResponse.json({
          id,
          message: { id: `message_${id}_${Date.now()}` },
        });
      }),
      http.delete(`${GMAIL}/drafts/:draftId`, ({ params }) => {
        this.drafts.delete(String(params.draftId));
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(`${GMAIL}/messages/send`, async ({ request }) => {
        const raw: unknown = await request.json();
        this.sent += 1;
        return HttpResponse.json({
          id: `sent_${this.sent}`,
          threadId:
            isRecord(raw) && typeof raw.threadId === "string"
              ? raw.threadId
              : "",
        });
      }),
      http.all(`${GMAIL}/*`, ({ request }) => {
        this.unexpected.push(`${request.method} ${request.url}`);
        return HttpResponse.json({ error: { code: 404 } }, { status: 404 });
      }),
    );
  }
}

export function draftReplyTurn(results: number, body: string): Response {
  if (results === 0)
    return openRouterToolCall("read_email_case", {}, "reply_case");
  return results === 1
    ? openRouterToolCall(
        "email_reply_for_approval",
        { body, sources: null },
        "reply_draft",
      )
    : openRouterText("Prepared for review.", "reply_done");
}

export async function arriveAndEvaluate(
  gmail: FakeGmailMailbox,
  owner: Member,
  organisationId: OrganisationId,
  mailboxPath: string,
  connector: MailboxConnector,
  threads: readonly string[],
) {
  for (const thread of threads) gmail.arrive(`${thread}_message`, thread);
  const checked = await checkMailbox(owner, mailboxPath);
  return runInDurableObject(
    connector,
    evaluateAt.bind(null, organisationId, scheduledAt(checked)),
  );
}

export async function finishReplyTurns(
  connector: MailboxConnector,
): Promise<void> {
  await expect
    .poll(
      async () => {
        await runDueMailWork(connector);
        return (await runInDurableObject(connector, readReplyTurns)).length;
      },
      { timeout: 60_000, interval: 200 },
    )
    .toBe(0);
}

export function reviewOf(plan: MailboxSetupPlan | null): MailboxModelReview {
  if (plan === null || plan.model.kind !== "consent_needed")
    throw new Error(`No review to accept: ${JSON.stringify(plan?.model)}`);
  return plan.model.review;
}

export async function readPlan(
  person: Pick<Member, "session">,
  path: string,
): Promise<Readonly<{ status: number; plan: MailboxSetupPlan | null }>> {
  const response = await exports.default.fetch(`https://localhost${path}`, {
    headers: commerceHeaders(person.session),
  });
  const body: unknown = await response.json();
  return {
    status: response.status,
    plan:
      response.ok && isRecord(body) ? parseMailboxSetupPlan(body.setup) : null,
  };
}

export class DraftingAgent {
  replyTurns = 0;
  readonly models: unknown[] = [];
  constructor(private readonly draft: string) {}
  async answer({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (isRecord(body)) this.models.push(body.model);
    const results = modelToolResults(body);
    if (results === 0) this.replyTurns += 1;
    return draftReplyTurn(results, this.draft);
  }
}
