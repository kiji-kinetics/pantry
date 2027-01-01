import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { PendingOperation } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { toolValue, writeArtifact } from "./bake-support";
import {
  commerceClient,
  commerceHeaders,
  connectCommerceFixture,
} from "./commerce-support";
import { controlBase } from "./device-fleet-support";
import {
  chatFixture,
  installMemoryFixture,
  storedConversation,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import {
  activityCounts,
  agentKnowsTheEnd,
  decideOperation,
  grantToRoles,
  operate,
  waitingOperations,
} from "./operation-support";
import { allowWithPasskey, operateSignedIn } from "./passkey-support";
import { readOnPage } from "./read-journey-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import {
  CHANNEL_ID,
  discoverSlackChannel,
  forgetSetupChannel,
  installSlackActorFixture,
  ORGANISATION_ID,
  WORKSPACE_ID,
} from "./slack-journey-support";
import { slackAuthTestHandler } from "./slack-workspace-support";
import { runCronMinutes } from "./write-meter";

const MANAGE = [CAPABILITY_KEYS.organisationManage];
const NEW_NAME = "Sleepy Fox Bakery";
const PEOPLE_ONLY = [
  "organisation_setup_save",
  "organisation_activate",
  "organisation_restore",
  "payment_page_open",
];
const QUARTER_MS = 15 * 60_000;
const SETUP = { workspaceId: WORKSPACE_ID, channelId: CHANNEL_ID };

it(
  "lets an agent propose a new name, the end of a logo and the archive of the shop, leaves each answer to its person, and does each step once",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    await grantToRoles(owner, MANAGE);
    const journey = installScriptedModel({
      READSHOP: { tool: "organisation_read", args: {}, ask: [] },
      ADMINNAME: {
        tool: "organisation_rename",
        args: { name: "Admin Bakery" },
        ask: MANAGE,
      },
      RENAME: {
        tool: "organisation_rename",
        args: { name: NEW_NAME },
        ask: MANAGE,
      },
      DROPLOGO: {
        tool: "organisation_logo_remove",
        args: { workspaceId: null },
        ask: MANAGE,
      },
      CLOSESHOP: { tool: "organisation_archive", args: {}, ask: MANAGE },
    });

    for (const [operation, input] of [
      ["organisation.rename", { name: NEW_NAME }],
      ["organisation.archive", {}],
      ["organisation.delete", {}],
      ["organisation_logo.remove", { workspaceId: null }],
      [
        "payment_page.open",
        { page: { kind: "setup" }, returnPath: "/portal/a" },
      ],
    ] as const)
      expect(
        (await operate(fixture, viewer, operation, input)).status,
        operation,
      ).toBe(404);

    await scriptedChat(fixture, admin, "ADMINNAME");
    const adminRefusal = lastScriptedOutput(journey, "ADMINNAME");
    expect(adminRefusal).toMatch(/owner/u);
    expect(await waitingOperations(fixture, owner)).toEqual([]);

    const naming = await scriptedChat(fixture, owner, "RENAME");
    const nameCard = await onlyCard(fixture, owner);
    expect(JSON.stringify(nameCard)).toContain("Memory journeys");
    expect(JSON.stringify(nameCard)).toContain(NEW_NAME);
    expect(
      (await decideOperation(fixture, admin, nameCard, "allow")).status,
    ).not.toBe(200);
    expect(await shopOf(viewer)).toMatchObject({ name: "Memory journeys" });
    const named = await decideOperation(fixture, owner, nameCard, "allow");
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    await agentKnowsTheEnd(owner, naming);
    expect(await shopOf(viewer)).toMatchObject({ name: NEW_NAME });
    const version = await configurationVersion(organisationId);
    expect(
      await operate(fixture, owner, "organisation.rename", { name: NEW_NAME }),
    ).toMatchObject({ status: 200, body: { outcome: { changed: false } } });
    expect(await configurationVersion(organisationId)).toBe(version);

    await uploadLogo(owner);
    await scriptedChat(fixture, admin, "READSHOP");
    const withLogo = toolValue(lastScriptedOutput(journey, "READSHOP"));
    expect(withLogo).toMatchObject({
      name: NEW_NAME,
      logo: true,
      workspaces: { list: [{ logo: false }], more: false },
    });
    const removing = await scriptedChat(fixture, owner, "DROPLOGO");
    const logoCard = await onlyCard(fixture, owner);
    expect(JSON.stringify(logoCard)).toContain(NEW_NAME);
    const gone = await decideOperation(fixture, owner, logoCard, "allow");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    await agentKnowsTheEnd(owner, removing);
    expect(await logoStatus(viewer)).toBe(404);
    expect(
      await operate(fixture, owner, "organisation_logo.remove", {
        workspaceId: null,
      }),
    ).toMatchObject({ status: 200, body: { outcome: { changed: false } } });

    const closing = await scriptedChat(fixture, admin, "CLOSESHOP");
    const closeCard = await onlyCard(fixture, admin);
    expect(closeCard).toMatchObject({ level: 4 });
    expect(
      await decideOperation(fixture, admin, closeCard, "allow"),
    ).toMatchObject({
      status: 401,
      body: { error: "approval_step_up_required" },
    });
    expect(await shopOf(viewer)).toMatchObject({ state: "active" });
    const closed = await allowWithPasskey(organisationId, admin, closeCard);
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(await shopOf(viewer)).toMatchObject({ state: "archived" });
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    expect(
      await operate(fixture, owner, "organisation.archive", {}),
    ).toMatchObject({
      status: 200,
      body: { outcome: { state: "archived", before: "archived" } },
    });

    expect(
      (await operate(fixture, viewer, "organisation.restore", {})).status,
    ).toBe(404);
    const restored = await operateSignedIn(
      organisationId,
      owner,
      "organisation.restore",
      {},
    );
    expect(restored, JSON.stringify(restored.body)).toMatchObject({
      status: 200,
      body: { outcome: { state: "configuring", changed: true } },
    });
    const left = await storedConversation(admin, closing);
    expect(left?.conversation).toMatchObject({
      work: { kind: "ready" },
      pendingInputs: [],
    });
    expect(
      await operate(fixture, owner, "organisation.restore", {}),
    ).toMatchObject({
      status: 200,
      body: { outcome: { state: "configuring", changed: false } },
    });
    for (const tool of PEOPLE_ONLY)
      expect([...journey.offered]).not.toContain(tool);

    await writeArtifact("organisation/agent-and-page.json", {
      adminRefusal,
      cards: [nameCard, logoCard, closeCard].map(({ title, facts }) => ({
        title,
        facts,
      })),
      followUps: journey.followUps,
      byAgent: await activityCounts(fixture, "agent"),
      byPage: await activityCounts(fixture, "page"),
    });
  },
);

it(
  "lets a person finish the setup of a shop and start it, and deletes the shop that an agent names only after the owner signs in again",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const { ownerSession } = await installSlackActorFixture();
    const starter = { organisationId: ORGANISATION_ID, session: ownerSession };
    await discoverSlackChannel("public_channel");
    await forgetSetupChannel();
    await connectCommerceFixture(
      ORGANISATION_ID,
      ownerSession.session.userId,
      `merchant_setup_${crypto.randomUUID()}`,
    );
    await checkTheSlackConnection();
    const press = (operation: string, input: unknown) =>
      operate(starter, starter, operation, input);
    const before = await shopOf(starter);
    expect(before).toMatchObject({
      state: "configuring",
      setup: { ready: false, slackChannel: null },
    });
    const early = await press("organisation.activate", {});
    expect(early).toMatchObject({
      status: 409,
      body: { error: "activation_readiness_stale" },
    });
    const elsewhere = await press("organisation_setup.save", {
      ...SETUP,
      channelId: "C0NOTHERE",
    });
    expect(elsewhere).toMatchObject({
      status: 409,
      body: { error: "provider_resource_not_accessible" },
    });
    for (const changed of [true, false])
      expect(await press("organisation_setup.save", SETUP)).toMatchObject({
        status: 200,
        body: { outcome: { changed } },
      });
    const ready = await shopOf(starter);
    expect(ready).toMatchObject({
      state: "configuring",
      setup: { slackChannel: SETUP },
    });
    for (const changed of [true, false])
      expect(await press("organisation.activate", {})).toMatchObject({
        status: 200,
        body: { outcome: { state: "active", changed } },
      });
    expect(await shopOf(starter)).toMatchObject({
      state: "active",
      setup: { ready: true },
    });

    const fixture = await chatFixture(
      ORGANISATION_ID,
      await commerceClient("e2e-slack-owner"),
    );
    const { author: owner, reviewer: admin, viewer } = fixture;
    await grantToRoles(owner, MANAGE);
    const journey = installScriptedModel({
      DELETESHOP: { tool: "organisation_delete", args: {}, ask: MANAGE },
    });
    await scriptedChat(fixture, owner, "DELETESHOP");
    const card = await onlyCard(fixture, owner);
    expect(card).toMatchObject({ level: 4 });
    const byAdmin = await decideOperation(fixture, admin, card, "allow");
    expect(byAdmin.status).not.toBe(200);
    expect(await shopOf(viewer)).toMatchObject({ state: "active" });
    const deleted = await allowWithPasskey(ORGANISATION_ID, owner, card);
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect((await readOnPage(viewer, "organisation.read", {})).status).toBe(
      404,
    );
    expect(await shopsOf(owner)).not.toContain(ORGANISATION_ID);
    expect(
      (await operate(fixture, owner, "organisation.delete", {})).status,
    ).toBe(404);
    for (const tool of PEOPLE_ONLY)
      expect([...journey.offered]).not.toContain(tool);

    await writeArtifact("organisation/setup-start-delete.json", {
      early: early.body,
      elsewhere: elsewhere.body,
      setup: { before: before.setup, after: ready.setup },
      card: { title: card.title, facts: card.facts },
      refusedAdmin: byAdmin.body,
      deleted: deleted.body,
      byPage: await activityCounts(fixture, "page"),
      byAgent: await activityCounts(fixture, "agent"),
    });
  },
);

async function checkTheSlackConnection(): Promise<void> {
  network.use(slackAuthTestHandler(WORKSPACE_ID, []));
  await runCronMinutes({
    env,
    crons: env.TEST_PRODUCTION_CRONS.filter((cron) => cron.startsWith("*/15 ")),
    from: Math.ceil(Date.now() / QUARTER_MS) * QUARTER_MS,
    minutes: 1,
  });
}

async function onlyCard(
  fixture: MemoryFixture,
  person: Member,
): Promise<PendingOperation> {
  const [card, ...others] = await waitingOperations(fixture, person);
  expect(others).toEqual([]);
  if (card === undefined) throw new Error("No card waits for this person");
  return card;
}

async function shopOf(
  person: Pick<Member, "organisationId" | "session">,
): Promise<Record<string, unknown>> {
  const { status, body } = await readOnPage(person, "organisation.read", {});
  expect(status, JSON.stringify(body)).toBe(200);
  if (!isRecord(body) || !isRecord(body.view))
    throw new Error("No organisation on the page");
  return body.view;
}

async function shopsOf(person: Member): Promise<readonly unknown[]> {
  const response = await exports.default.fetch(
    "https://localhost/v1/control/session",
    { headers: commerceHeaders(person.session) },
  );
  const body: unknown = await response.json();
  return isRecord(body) && Array.isArray(body.memberships)
    ? body.memberships.filter(isRecord).map((each) => each.organisationId)
    : [];
}

async function configurationVersion(organisationId: string): Promise<unknown> {
  return organisationDatabase(organisationId)
    .prepare(
      "SELECT configuration_version FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first("configuration_version");
}

const LOGO_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function uploadLogo(person: Member): Promise<void> {
  const form = new FormData();
  const bytes = Uint8Array.from(atob(LOGO_PNG), (each) => each.charCodeAt(0));
  form.set("logo", new File([bytes], "logo", { type: "image/png" }));
  const headers = commerceHeaders(person.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `${controlBase(person.organisationId)}/logo`,
    { method: "POST", headers, body: form },
  );
  expect(response.status, await response.clone().text()).toBe(200);
}

async function logoStatus(person: Member): Promise<number> {
  const response = await exports.default.fetch(
    `${controlBase(person.organisationId)}/logo`,
    { headers: commerceHeaders(person.session) },
  );
  return response.status;
}
