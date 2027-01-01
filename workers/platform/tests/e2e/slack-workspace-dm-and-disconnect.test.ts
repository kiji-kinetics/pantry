import { env, exports } from "cloudflare:workers";
import { HttpResponse, http } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import {
  parseVaultHandle,
  storeVaultSecret,
  type VaultHandle,
} from "@kiji-kinetics/authority/credential-vault/index";
import {
  createActiveConnectedIntegration,
  upsertSurfaceInstallation,
} from "@kiji-kinetics/connections/data/integration-account";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { commerceClient, commerceWorkspace } from "./commerce-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import { operate } from "./operation-support";
import { readHeaders } from "./purge-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import { type OrganisationClient } from "./organisation-fixture";

declare module "vitest" {
  interface TaskMeta {
    slackWorkspaceDmAndDisconnect?: Record<string, unknown>;
  }
}

const PUBLIC_ORIGIN = "https://localhost";
const APP_ID = "A12345678";
const TEAM_ID = "T0DMSELECT1";
const INSTALLATION_ID = "installation_e2e_dm_and_disconnect";
const SLACK_USER_ID = "U0DMOWNER1";
const BOT_TOKEN = "xoxb-dm-and-disconnect";
const BOT_TOKEN_REF = "vault:slack:bot:dm-and-disconnect";
const SLACK_SCOPES = ["app_mentions:read", "chat:write", "im:history"] as const;

type Owner = Readonly<{
  client: OrganisationClient;
  organisationId: OrganisationId;
}>;

it(
  "lets an owner find the Slack workspace in the Access options, take its direct messages and disconnect it once, and refuses a person of another Organisation",
  slackWorkspaceDmAndDisconnectJourney,
  120_000,
);

async function slackWorkspaceDmAndDisconnectJourney({ task }: TestContext) {
  const uninstalls: string[] = [];
  network.use(
    http.post("https://slack.com/api/apps.uninstall", async ({ request }) => {
      const form = new URLSearchParams(await request.text());
      uninstalls.push(form.get("token") ?? "");
      return HttpResponse.json({ ok: true });
    }),
  );
  const owner = await nativeOwner("owner");
  const outsider = await nativeOwner("outsider");
  const connectionId = await seedWorkspace(owner);
  expect(await routingConnections(owner)).toEqual([
    { connectionId, lifecycle: "active" },
  ]);

  const roles = await options(owner, "subjects", "owner");
  expect(roles.status, JSON.stringify(roles.body)).toBe(200);
  expect(labels(roles.body)).toContain("Owner role");
  expect(labels(roles.body)).not.toContain("Viewer role");
  const accounts = await options(owner, "resources", "cafe");
  expect(accounts.status).toBe(200);
  expect(labels(accounts.body)).toEqual(["Cafe Slack Workspace"]);
  const none = await options(owner, "resources", "bakery");
  expect(labels(none.body)).toEqual([]);

  const choose = (person: Owner, shop: Owner = person) =>
    operate(shop, person.client, "slack_dm.choose", { workspaceId: TEAM_ID });
  expect(await directMessagesGoTo(owner)).toBe("here");
  const second: Owner = {
    client: owner.client,
    organisationId: await commerceWorkspace(owner.client, "second cafe"),
  };
  await connectOrganisation(second, "connection_e2e_dm_second");
  expect(await directMessagesGoTo(owner)).toBe("not_chosen");
  const selected = await choose(owner);
  expect(selected.status, JSON.stringify(selected.body)).toBe(200);
  expect(selected.body).toMatchObject({
    outcome: { workspaceId: TEAM_ID, changed: true },
  });
  expect((await choose(owner)).body).toMatchObject({
    outcome: { workspaceId: TEAM_ID, changed: false },
  });
  expect(await directMessagesGoTo(owner)).toBe("here");
  expect(await directMessagesGoTo(second)).toBe("another_organisation");

  const foreignSelect = await choose(outsider, owner);
  expect(foreignSelect.status, JSON.stringify(foreignSelect.body)).toBe(404);
  const foreignDisconnect = await disconnect(
    outsider,
    "foreign-disconnect",
    owner,
  );
  expect(foreignDisconnect.status, JSON.stringify(foreignDisconnect.body)).toBe(
    404,
  );
  expect(uninstalls).toEqual([]);

  const disconnected = await disconnect(owner, "disconnect");
  expect(disconnected.status, JSON.stringify(disconnected.body)).toBe(200);
  expect(disconnected.body).toMatchObject({
    kind: "success",
    installationId: INSTALLATION_ID,
    disconnectedConnectionCount: 2,
  });
  const retried = await disconnect(owner, "disconnect");
  expect(retried).toEqual(disconnected);
  expect(uninstalls).toEqual([BOT_TOKEN]);
  expect(await routingConnections(owner)).toEqual([]);

  const afterDisconnect = await choose(owner);
  expect(afterDisconnect.status).toBe(409);
  expect(afterDisconnect.body).toMatchObject({
    error: "slack_installation_not_found",
  });

  task.meta.slackWorkspaceDmAndDisconnect = {
    accessOptions: {
      roles: labels(roles.body),
      accounts: labels(accounts.body),
    },
    dmSelection: selected.body,
    refusals: {
      select: foreignSelect.status,
      disconnect: foreignDisconnect.status,
    },
    disconnect: disconnected.body,
    uninstallCalls: uninstalls.length,
    afterDisconnect: afterDisconnect.status,
  };
}

async function nativeOwner(label: string): Promise<Owner> {
  const client = await commerceClient(`slack-dm-disconnect-${label}`);
  const organisationId = await commerceWorkspace(client, `${label} cafe`);
  return { client, organisationId };
}

async function seedWorkspace(owner: Owner): Promise<string> {
  const now = Date.now() - 10_000;
  const database = organisationDatabase(owner.organisationId);
  const stored = await storeVaultSecret({
    db: database,
    keys: env,
    organisationId: owner.organisationId,
    handle: requiredHandle(BOT_TOKEN_REF),
    secret: { kind: "bearer", value: BOT_TOKEN },
    now,
  });
  if (!stored.ok) throw new Error(stored.error.code);
  await env.DB.prepare(
    `INSERT INTO slack_installation (
       installation_id, environment, app_id, workspace_id,
       credential_organisation_id, bot_token_ref, install_model, scopes_json,
       lifecycle, installed_at, updated_at, disabled_at, revoked_at
     ) VALUES (?, 'development', ?, ?, ?, ?, 'unlisted', ?, 'active', ?, ?, NULL, NULL)`,
  )
    .bind(
      INSTALLATION_ID,
      APP_ID,
      TEAM_ID,
      owner.organisationId,
      BOT_TOKEN_REF,
      JSON.stringify(SLACK_SCOPES),
      now,
      now,
    )
    .run();
  const connectionId = "connection_e2e_dm_and_disconnect";
  await connectOrganisation(owner, connectionId);
  return connectionId;
}

async function connectOrganisation(
  owner: Owner,
  connectionId: string,
): Promise<void> {
  const now = Date.now() - 10_000;
  const tokenRef = requiredHandle(BOT_TOKEN_REF);
  const database = organisationDatabase(owner.organisationId);
  const connected = await createActiveConnectedIntegration(database, {
    organisationId: owner.organisationId,
    provider: "slack",
    providerSubjectId: TEAM_ID,
    environment: "development",
    authMode: "shared_pantry_app",
    authority: { kind: "connection_credential", credentialRef: tokenRef },
    grantedScopes: [...SLACK_SCOPES],
    createdByUserId: owner.client.identity.userId,
    providerAccountId: TEAM_ID,
    accountKind: "workspace",
    displayName: "Cafe Slack Workspace",
    capabilities: ["conversation.ingress", "conversation.egress"],
    audiencePolicy: { kind: "operator" },
    retentionPolicy: { kind: "organisation_default" },
    now,
  });
  await env.DB.prepare(
    `INSERT INTO slack_organisation_connection (
       connection_id, installation_id, organisation_id, integration_account_id,
       lifecycle, revision, connected_at, updated_at, disabled_at, revoked_at
     ) VALUES (?, ?, ?, ?, 'active', 1, ?, ?, NULL, NULL)`,
  )
    .bind(
      connectionId,
      INSTALLATION_ID,
      owner.organisationId,
      connected.account.integrationAccountId,
      now,
      now,
    )
    .run();
  const scope = await requireOrganisationExecutionScope(
    env,
    owner.organisationId,
  );
  await upsertSurfaceInstallation({
    db: scope.database,
    account: connected.account,
    surfaceKind: "slack",
    workspaceId: TEAM_ID,
    installModel: "unlisted",
    botTokenRef: tokenRef,
    scopes: [...SLACK_SCOPES],
    installedAt: now,
  });
  await scope.database
    .prepare(
      `INSERT INTO external_identity_link (
         organisation_id, workspace_connection_id, workspace_id, external_user_id,
         user_id, verified_at, verified_by
       ) VALUES (?, ?, ?, ?, ?, ?, 'google')`,
    )
    .bind(
      owner.organisationId,
      connected.connection.providerConnectionId,
      TEAM_ID,
      SLACK_USER_ID,
      owner.client.identity.userId,
      now,
    )
    .run();
}

async function directMessagesGoTo(owner: Owner): Promise<unknown> {
  const read = await readOnPage(
    { organisationId: owner.organisationId, session: owner.client.session },
    "slack_direct_messages.read",
    {},
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const view = isRecord(read.body) ? read.body.view : null;
  const [workspace] = rowsOf(view, "workspaces");
  return isRecord(workspace) ? workspace.goTo : null;
}

function requiredHandle(raw: string): VaultHandle {
  const handle = parseVaultHandle(raw);
  if (!handle.ok) throw new Error("The Slack token handle is invalid");
  return handle.value;
}

async function options(
  owner: Owner,
  kind: "subjects" | "resources",
  query: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const url = new URL(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${owner.organisationId}/access-control/options`,
  );
  url.searchParams.set("kind", kind);
  url.searchParams.set("query", query);
  const response = await exports.default.fetch(url.toString(), {
    headers: readHeaders(owner),
  });
  return { status: response.status, body: await response.json() };
}

function labels(body: unknown): readonly string[] {
  const page = isRecord(body) && isRecord(body.options) ? body.options : body;
  const items = isRecord(page) && Array.isArray(page.items) ? page.items : [];
  return items.flatMap(function label(item) {
    return isRecord(item) && typeof item.label === "string" ? [item.label] : [];
  });
}

async function disconnect(
  actor: Owner,
  idempotencyKey: string,
  target: Owner = actor,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${target.organisationId}/slack-routing/installations/${INSTALLATION_ID}/disconnect`,
    {
      method: "POST",
      headers: {
        ...readHeaders(actor),
        origin: PUBLIC_ORIGIN,
        "content-type": "application/json",
        "idempotency-key": `slack-dm-disconnect-${idempotencyKey}`,
        "x-pantry-csrf": actor.client.session.csrfToken,
      },
      body: "{}",
    },
  );
  return { status: response.status, body: await response.json() };
}

async function routingConnections(
  owner: Owner,
): Promise<readonly Readonly<{ connectionId: string; lifecycle: string }>[]> {
  const response = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${owner.organisationId}/slack-routing`,
    { headers: readHeaders(owner) },
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const body = await response.json();
  const connections =
    isRecord(body) && Array.isArray(body.connections) ? body.connections : [];
  return connections.filter(isRecord).map(function connection(raw) {
    return {
      connectionId: String(raw.connectionId),
      lifecycle: String(raw.lifecycle),
    };
  });
}
