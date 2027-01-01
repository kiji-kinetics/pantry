import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  pauseWhatsAppRuntime,
  readWhatsAppRuntime,
} from "@kiji-kinetics/area-inbox/server/actors/connector-whatsapp";
import { isRecord } from "@kiji-kinetics/std";

import { commerceClient, commerceHeaders } from "./commerce-support";
import { controlBase } from "./device-fleet-support";
import {
  connectGmailMailbox,
  FakeGmailMailbox,
  limitMailbox,
  linkMailSender,
  turnOffMailbox,
} from "./gmail-mailbox-support";
import { seedMailSuppliers } from "./mail-purchasing-support";
import { chatFixture, joinMember, type Member } from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  operate,
  undoOperation,
  waitingOperations,
} from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { operateSignedIn } from "./passkey-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import {
  allowAgentStep,
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { ORGANISATION_ID, slackSimulator } from "./slack-journey-support";
import { installFixture } from "./whatsapp-connector-support";

const CONTROL = [CAPABILITY_KEYS.channelAgentControl];
const ADDRESS = "orders@example.test";
const SENDER = "butter@example.test";
const SUPPLIER = "supplier_packaging";
const KEPT = {
  agentMode: null,
  alwaysWaitTopics: null,
  relevantTopics: null,
  acknowledgement: null,
  activeChats: null,
  messagesEachHour: null,
  tokensEachDay: null,
  messageBytes: null,
  messagesEachChat: null,
  bytesEachChat: null,
  waitSeconds: null,
};

it(
  "puts an agent to work on a mailbox and a WhatsApp number after the sign-in of a person, in chat and on the page, and keeps the other mailbox and the earlier settings as they were",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const whatsapp = await installFixture({ inbox: true });
    const fixture = await chatFixture(
      ORGANISATION_ID,
      await commerceClient("e2e-slack-owner"),
    );
    const { author: owner, reviewer: admin, viewer } = fixture;
    const staff = await joinMember(ORGANISATION_ID, "inbox-staff", "operator");
    await seedMailSuppliers(ORGANISATION_ID, owner.userId);
    new FakeGmailMailbox({
      address: ADDRESS,
      sender: `Supplier <${SENDER}>`,
      subject: "Butter",
      text: "We can bring the butter on Friday.",
    }).serve();
    const account = await connectGmailMailbox(ORGANISATION_ID, owner, {
      label: "orders",
      address: ADDRESS,
    });
    const quiet = await connectGmailMailbox(ORGANISATION_ID, owner, {
      label: "quiet",
      address: "hello@example.test",
    });
    const number = whatsapp.integrationAccountId;
    const slack = slackSimulator();
    network.use(slack.handler);
    const turnOn: Record<string, unknown> = {
      accountId: account,
      agent: null,
      acceptedModel: null,
    };
    const agent = installScriptedModel({
      MAILON: { tool: "agent_mailbox_turn_on", args: turnOn, ask: CONTROL },
      LINKBUTTER: {
        tool: "mail_sender_supplier_set",
        args: { accountId: account, address: SENDER, supplierId: SUPPLIER },
        ask: CONTROL,
      },
      CHATSON: {
        tool: "whatsapp_account_turn_on",
        args: {
          accountId: number,
          agent: null,
          settings: { ...KEPT, agentMode: "draft" },
        },
        ask: CONTROL,
      },
      CHATSAGAIN: {
        tool: "whatsapp_account_resume",
        args: { accountId: number, skipMessageId: null },
        ask: CONTROL,
      },
    });

    await scriptedChat(fixture, owner, "MAILON");
    expect(lastScriptedOutput(agent, "MAILON")).toContain(
      "A person must read and accept the terms of the AI model for email first.",
    );
    expect(await waitingOperations(fixture, owner)).toEqual([]);

    const offered = await mailbox(owner, account);
    expect(offered).toMatchObject({
      on: false,
      agent: null,
      model: "consent_needed",
      termsToAccept: { recipients: "OpenRouter and Google Vertex AI" },
    });
    const { recipients, ...terms } = requireRecord(offered.termsToAccept);
    turnOn.acceptedModel = terms;
    expect(
      await operate(fixture, staff, "agent_mailbox.turn_on", turnOn),
    ).toMatchObject({
      status: 404,
      body: { error: "organisation_role_insufficient" },
    });

    const mailOn = await allowAgentStep(fixture, owner, "MAILON");
    expect(mailOn.card).toMatchObject({
      operation: "agent_mailbox.turn_on",
      level: 4,
      facts: expect.arrayContaining([
        expect.objectContaining({ after: ADDRESS, written: true }),
        expect.objectContaining({
          label: { en: "Agent", ja: "エージェント" },
          after: "Support",
        }),
        expect.objectContaining({ after: recipients }),
        expect.objectContaining({ after: terms.termsUrl }),
      ]),
    });
    expect(mailOn.answer).toMatchObject({
      outcome: { accountId: account, changed: true, turnedOn: true },
    });
    expect(agent.followUps.at(-1)).toMatch(
      /agent_mailbox\.turn_on.*the change happened.*mailboxes_read/su,
    );
    expect(await mailbox(owner, account)).toMatchObject({
      on: true,
      agent: { name: "Support" },
      model: "approved",
      termsToAccept: null,
      limits: { activeCases: 3, messagesEachHour: 20 },
    });
    expect(await mailbox(owner, quiet)).toMatchObject({
      on: false,
      agent: null,
    });

    const settled = await policyRows(account);
    const again = await operate(fixture, admin, "agent_mailbox.turn_on", {
      ...turnOn,
      acceptedModel: null,
    });
    expect(again).toMatchObject({
      status: 200,
      body: { outcome: { changed: false, turnedOn: false } },
    });
    expect(await policyRows(account)).toBe(settled);

    const limited = await limitMailbox(owner, ORGANISATION_ID, account, {
      messagesEachHour: 40,
    });
    expect(limited).toMatchObject({
      status: 200,
      body: { outcome: { changed: true, before: { messagesEachHour: 20 } } },
    });
    const mailboxPath = `/v1/control/organisations/${ORGANISATION_ID}/agent-mailboxes/${account}`;
    expect(await turnOffMailbox(admin, mailboxPath)).toMatchObject({
      status: 200,
    });
    const stopped = await mailbox(owner, account);
    expect(stopped).toMatchObject({ on: false, model: "consent_needed" });
    const restarted = await operateSignedIn(
      ORGANISATION_ID,
      owner,
      "agent_mailbox.turn_on",
      turnOn,
    );
    expect(restarted, JSON.stringify(restarted.body)).toMatchObject({
      status: 200,
      body: { outcome: { turnedOn: true } },
    });
    expect(await mailbox(owner, account)).toMatchObject({
      on: true,
      limits: { activeCases: 3, messagesEachHour: 40 },
    });

    const linked = await allowAgentStep(fixture, owner, "LINKBUTTER");
    expect(linked.card.level).toBe(2);
    expect(await supplierOf(owner, account)).toBe(SUPPLIER);
    expect(
      await linkMailSender(viewer, ORGANISATION_ID, account, SENDER, null),
    ).toMatchObject({ status: 404 });
    const undone = await undoOperation(fixture, owner, linked.card);
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect(await supplierOf(owner, account)).toBeNull();

    expect(
      await operate(fixture, admin, "whatsapp_account.turn_off", {
        accountId: number,
      }),
    ).toMatchObject({ status: 200, body: { outcome: { changed: true } } });
    await organisationDatabase(ORGANISATION_ID)
      .prepare(
        "UPDATE whatsapp_phone_number_account SET selected_at = NULL WHERE integration_account_id = ?",
      )
      .bind(number)
      .run();
    expect(await chatNumber(owner, number)).toMatchObject({
      policy: "off",
      agentWork: "off",
      selectedAt: null,
    });
    const chatsOn = await allowAgentStep(fixture, owner, "CHATSON");
    expect(chatsOn.card).toMatchObject({
      operation: "whatsapp_account.turn_on",
      level: 4,
      facts: expect.arrayContaining([
        expect.objectContaining({
          label: { en: "What the agent does", ja: "エージェントの役割" },
          after: expect.objectContaining({
            en: "drafts that a person approves",
          }),
        }),
      ]),
    });
    const drafting = await chatNumber(owner, number);
    expect(drafting).toMatchObject({
      policy: "on",
      agentMode: "draft",
      agentWork: "waiting",
      selectedAt: expect.any(String),
      relevantTopics: "Bakery orders",
      agent: { name: "Support" },
    });

    const change = (person: Member, settings: object) =>
      operateSignedIn(
        ORGANISATION_ID,
        person,
        "whatsapp_account.settings_set",
        {
          accountId: number,
          agent: null,
          settings: { ...KEPT, ...settings },
        },
      );
    expect(await change(viewer, { agentMode: "answer" })).toMatchObject({
      status: 404,
    });
    expect(await change(admin, { messagesEachHour: 90 })).toMatchObject({
      status: 200,
      body: { outcome: { changed: true, textChanged: false } },
    });
    expect(await change(admin, { messagesEachHour: 90 })).toMatchObject({
      status: 200,
      body: { outcome: { changed: false } },
    });
    expect(await chatNumber(owner, number)).toMatchObject({
      agentMode: "draft",
      relevantTopics: "Bakery orders",
      limits: { ...requireRecord(drafting.limits), messagesEachHour: 90 },
    });

    const resume = { accountId: number, skipMessageId: null };
    expect(
      await operate(fixture, owner, "whatsapp_account.resume", resume),
    ).toMatchObject({
      status: 409,
      body: { error: "whatsapp_account_not_paused" },
    });
    await runInDurableObject(whatsapp.connector, (_actor, { storage }) => {
      pauseWhatsAppRuntime(storage.sql, {
        reason: {
          kind: "unsupported_message_type",
          providerMessageId: "wamid.STICKER",
          messageType: "sticker",
        },
        now: Date.now(),
      });
    });
    expect(await chatNumber(owner, number)).toMatchObject({
      agentWork: "paused",
      pausedBecause: "unsupported_message_type",
    });
    const resumed = await allowAgentStep(fixture, owner, "CHATSAGAIN");
    expect(resumed.card.level).toBe(2);
    expect(
      await runInDurableObject(
        whatsapp.connector,
        (_actor, { storage }) =>
          readWhatsAppRuntime(storage.sql)?.processing.kind,
      ),
    ).toBe("waiting");

    const revoked: string[] = [];
    network.use(
      http.post("https://oauth2.googleapis.com/revoke", async ({ request }) => {
        revoked.push(await request.text());
        return HttpResponse.json({});
      }),
      http.post("https://gmail.googleapis.com/gmail/v1/users/me/stop", () =>
        HttpResponse.json({}),
      ),
    );
    const configurationVersion = await organisationDatabase(ORGANISATION_ID)
      .prepare(
        "SELECT configuration_version FROM organisation_onboarding WHERE organisation_id = ?",
      )
      .bind(ORGANISATION_ID)
      .first("configuration_version");
    const revoke = (version: unknown) => revokeMailbox(owner, account, version);
    expect((await revoke(999)).status).toBe(409);
    expect(revoked).toEqual([]);
    expect(await mailbox(owner, account)).toMatchObject({ on: true });
    const removed = await revoke(configurationVersion);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(revoked).toHaveLength(1);
    expect(
      rowsOf(await view(owner, "mailboxes.read"), "mailboxes")
        .filter(isRecord)
        .map(({ accountId }) => accountId),
    ).toEqual([quiet]);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/channel-agent-setup.json",
      {
        method: "PUT",
        body: JSON.stringify({
          offered,
          mailOn,
          stopped,
          restarted: restarted.body,
          linked,
          chatsOn,
          drafting,
          resumed,
          byAgent: await activityCounts(fixture, "agent"),
          onThePage: await activityCounts(fixture, "page"),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

async function revokeMailbox(
  person: Member,
  accountId: string,
  configurationVersion: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(person.session);
  headers.set("idempotency-key", crypto.randomUUID());
  headers.set("x-pantry-configuration-version", String(configurationVersion));
  const response = await exports.default.fetch(
    `${controlBase(ORGANISATION_ID)}/agent-mailboxes/${accountId}/revoke`,
    { method: "POST", headers, body: "{}" },
  );
  return { status: response.status, body: await response.json() };
}

function requireRecord(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) throw new Error(`No record: ${JSON.stringify(raw)}`);
  return raw;
}

async function view(
  person: Member,
  id: string,
  input: object = {},
): Promise<Record<string, unknown>> {
  const { status, body } = await readOnPage(person, id, input);
  expect(status, JSON.stringify(body)).toBe(200);
  return requireRecord(requireRecord(body).view);
}

async function oneOf(
  person: Member,
  id: string,
  list: string,
  accountId: string,
): Promise<Record<string, unknown>> {
  return requireRecord(
    rowsOf(await view(person, id), list)
      .filter(isRecord)
      .find((row) => row.accountId === accountId),
  );
}

function mailbox(person: Member, accountId: string) {
  return oneOf(person, "mailboxes.read", "mailboxes", accountId);
}

function chatNumber(person: Member, accountId: string) {
  return oneOf(person, "whatsapp_accounts.read", "numbers", accountId);
}

async function supplierOf(person: Member, accountId: string) {
  const { supplierId } = await view(person, "mail_sender_supplier.read", {
    accountId,
    address: SENDER,
  });
  return supplierId;
}

async function policyRows(accountId: string): Promise<number | undefined> {
  const row = await organisationDatabase(ORGANISATION_ID)
    .prepare(
      "SELECT COUNT(*) AS count FROM mailbox_ingress_policy_revision WHERE integration_account_id = ?",
    )
    .bind(accountId)
    .first<{ count: number }>();
  return row?.count;
}
