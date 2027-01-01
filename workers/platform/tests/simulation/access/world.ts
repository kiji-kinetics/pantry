import { DatabaseSync } from "node:sqlite";

import { createActorActivationSchema } from "@kiji-kinetics/actor-runtime/actors/actor-activation";
import { activateOrganisationPolicy } from "@kiji-kinetics/agent/actors/organisation/organisation-policy";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  prepareReadAndProposeAccessDefaults,
  prepareSlackConversationBaselineGrants,
  slackConversationBaselineGrantId,
} from "@kiji-kinetics/authority/data/capability-policy";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type {
  OrganisationDatabase,
  SingleDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  SimulatedWorker,
  Simulation,
  WorkerCall,
} from "@kiji-kinetics/std/simulation";

import { createOrganisationSchema } from "../../../src/actors/organisation/schema";
import "../../../src/worker-ports";
import { TEST_ORGANISATION_PLACEMENT_PROFILE } from "../../fixtures/organisation-placement";
import "../../provide-organisation-lifecycle-parts";
import { d1Database } from "../../sqlite-d1";
import { TestSqlStorage, sqlStorage } from "../../sqlite-storage";
import {
  requireChannelId,
  requireIntegrationAccountId,
  requireOrganisationId,
  requireUserId,
} from "../../test-ids";
import {
  MINUTE,
  PLATFORM_SCHEMA,
  databaseOf,
  insertRow,
  simulatedWorker,
  type Row,
} from "../support";

export const ROLES = ["owner", "admin", "operator", "viewer"] as const;
export type Person = Readonly<{
  name: string;
  userId: UserId;
  personId: string;
}>;

export const PEOPLE: readonly Person[] = [1, 2, 3, 4, 5].map((number) => ({
  name: `person${number}`,
  userId: requireUserId(
    `user_${String(number).repeat(8)}-0000-4000-8000-000000000000`,
  ),
  personId: `person_${number}`,
}));

export const CONVERSATIONS = ["C_kitchen", "C_office"] as const;
export const PUBLIC_CONVERSATION = CONVERSATIONS[1];
export const FILES = ["file_prices", "file_wages"] as const;
export const LABELS = ["label_orders", "label_staff", "*"] as const;
export const WORKFLOWS = ["cue_restock", "cue_report"] as const;
export const CONTROLLED_CAPABILITIES = [
  CAPABILITY_KEYS.contextCaseRead,
  CAPABILITY_KEYS.integrationDiscoveryRead,
  CAPABILITY_KEYS.messageLinkRead,
  CAPABILITY_KEYS.portalPagesRead,
  CAPABILITY_KEYS.commerceMenuDraftEdit,
  CAPABILITY_KEYS.emailMailboxRead,
  CAPABILITY_KEYS.fileRead,
] as const;

export type Shop = Readonly<{
  name: string;
  organisationId: OrganisationId;
  accounts: Readonly<{ slack: string; gmail: string; google_drive: string }>;
  object: DatabaseSync;
}>;

export type AccessWorld = Readonly<{
  simulation: Simulation;
  database: DatabaseSync;
  worker: SimulatedWorker;
  shops: readonly [Shop, Shop];
}>;

const PROVIDERS = ["slack", "gmail", "google_drive"] as const;
export const KEY_VALUE_LATE_MS = MINUTE;

export async function openAccessWorld(
  simulation: Simulation,
): Promise<AccessWorld> {
  const database = new DatabaseSync(":memory:");
  database.exec(PLATFORM_SCHEMA);
  database.exec(`CREATE TABLE simulated_key_value (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, earlier TEXT, written_at INTEGER NOT NULL
  )`);
  for (const { userId, name } of PEOPLE)
    insertRow(database, "app_user", {
      user_id: userId,
      issuer: "https://accounts.google.com",
      subject: name,
      email: `${name}@shop.test`,
      display_name: name,
      email_verified: 1,
      created_at: 1,
      last_authenticated_at: 1,
    });
  const world: AccessWorld = {
    simulation,
    database,
    worker: simulatedWorker(simulation, database),
    shops: [openShop("east"), openShop("west")],
  };
  for (const shop of world.shops) await seedShop(world, shop);
  copyToNewShops(world);
  return world;
}

function copyToNewShops({ database }: AccessWorld): void {
  database.exec(
    `INSERT INTO simulated_key_value (key, value, written_at)
     SELECT 'policy:' || organisation_id || ':latest', value, 0
       FROM organisation, simulated_key_value
      WHERE organisation_id NOT IN (SELECT organisation_id FROM policy_snapshot)`,
  );
}

export function closeAccessWorld({ database, shops }: AccessWorld): void {
  for (const { object } of shops) object.close();
  database.close();
}

function openShop(name: string): Shop {
  const object = new DatabaseSync(":memory:");
  const storage = new TestSqlStorage(object);
  const sql = sqlStorage(storage);
  createOrganisationSchema({
    sql,
    transactionSync: storage.transactionSync.bind(storage),
  } as unknown as DurableObjectStorage);
  createActorActivationSchema(sql);
  return {
    name,
    organisationId: requireOrganisationId(`organisation_${name}`),
    accounts: {
      slack: `slack_${name}`,
      gmail: `gmail_${name}`,
      google_drive: `drive_${name}`,
    },
    object,
  };
}

async function seedShop(world: AccessWorld, shop: Shop): Promise<void> {
  const { database, simulation } = world;
  const { organisationId } = shop;
  const random = simulation.random(`seed of ${shop.name}`);
  const insert = (table: string, values: Row) =>
    insertRow(database, table, { organisation_id: organisationId, ...values });
  insert("organisation", {
    name: organisationId,
    plan: "beta",
    created_at: 1,
    status: "active",
  });
  insert("organisation_onboarding", {
    environment: "development",
    lifecycle: "active",
    capability_profile: "read_and_propose",
    configuration_version: 1,
    projection_revision: 1,
    activation_receipt_id: "receipt_activation",
    activated_at: 1,
    updated_at: 1,
  });
  insert("organisation_placement", placementRow(1));
  for (const [index, { personId, userId, name }] of PEOPLE.entries()) {
    insert("person", { person_id: personId, display_name: name });
    insert("service_role_grant", {
      user_id: userId,
      person_id: personId,
      role: index === 0 ? "owner" : random.pick(ROLES),
      status: "active",
      created_at: 1,
      revoked_at: null,
    });
  }
  insert("person", { person_id: onlyPersonOf(shop), display_name: shop.name });
  for (const provider of PROVIDERS) seedAccount(insert, shop, provider);
  seedConversations(world, shop);
  for (const workflowId of WORKFLOWS)
    insert("cue_subscription", {
      subscription_id: workflowId,
      version: 1,
      surface_scope: "{}",
      source: "clock",
      event_type: "tick",
      action: "{}",
    });
  shop.object
    .prepare("INSERT INTO organisation_meta VALUES (?, ?, 'beta', 'active', 1)")
    .run(organisationId, organisationId);
  moveObject(shop, 1);
  const db = d1Database(database);
  const scope = await requireScope(db, shop);
  const defaults = {
    source: db,
    admission: { kind: "organisation_execution", scope },
    materializationReceiptId: "receipt_creation",
    now: simulation.nowMs(),
  } as const;
  await db.batch([
    ...prepareReadAndProposeAccessDefaults({
      ...defaults,
      destination: { kind: "organisation" },
    }),
    ...prepareSlackConversationBaselineGrants({
      ...defaults,
      ...(await channelOf(shop, CONVERSATIONS[0])),
    }),
  ]);
  database.exec(
    "UPDATE organisation_capability_policy SET mode = 'enabled' WHERE capability_id IN ('email.mailbox.read', 'file.read')",
  );
  if (random.chance(0.5)) forgetNewerDefaults(database, shop, random.unit());
  if (random.chance(0.15)) return;
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db, kv: keyValueOf(world, shop) },
    organisationId,
    organisation: { activatePolicy: activatorOf(shop, db) },
    now: simulation.nowMs(),
  });
  if (!published.ok) throw new Error(JSON.stringify(published.error));
}

export async function channelOf(
  { organisationId, accounts }: Shop,
  conversation: (typeof CONVERSATIONS)[number],
) {
  const integrationAccountId = requireIntegrationAccountId(accounts.slack);
  const conversationId = requireChannelId(conversation);
  return {
    integrationAccountId,
    conversationId,
    grantId: await slackConversationBaselineGrantId({
      organisationId,
      integrationAccountId,
      channelId: conversationId,
    }),
  };
}

export function onlyPersonOf({ name }: Shop): string {
  return `person_${name}`;
}

export function placementRow(epoch: number): Row {
  return {
    placement_epoch: epoch,
    placement_kind: "affinity",
    placement_cell_id: "multi-region-preview",
    location_hint: "wnam",
    status: "active",
    fence_token: `fence_${epoch}`,
    created_at: 1,
    activated_at: 1,
  };
}

export function moveObject({ object, organisationId }: Shop, epoch: number) {
  object.exec("DELETE FROM state_object_activation");
  insertRow(object, "state_object_activation", {
    singleton: 1,
    registry_id: "registry_1",
    activation_token: "token_1",
    organisation_id: organisationId,
    object_kind: "organisation",
    logical_object_id: organisationId,
    physical_object_name: organisationId,
    placement_kind: "affinity",
    placement_epoch: epoch,
    placement_cell_id: "multi-region-preview",
    location_hint: "wnam",
    schema_version: 1,
    state_version: 1,
    fence_token: `fence_${epoch}`,
    activated_at: 1,
  });
}

function seedAccount(
  insert: (table: string, values: Row) => void,
  { accounts }: Shop,
  provider: (typeof PROVIDERS)[number],
): void {
  const account = accounts[provider];
  const connection = {
    provider_connection_id: `connection_${account}`,
    provider,
    environment: "development",
    credential_generation: 1,
    credential_ref: `vault_${account}`,
    created_at: 1,
  };
  insert("provider_connection", {
    ...connection,
    auth_mode: "shared_pantry_app",
    authority_kind: "connection_credential",
    lifecycle: "active",
    granted_scopes: "[]",
    created_by_user_id: PEOPLE[0]?.userId ?? "",
    updated_at: 1,
  });
  insert("provider_credential_generation", {
    ...connection,
    lifecycle: "active",
    activated_at: 1,
  });
  insert("credential_ref", {
    provider,
    name: "default",
    vault_handle: `vault_${account}`,
    host_pattern: `${account}.test`,
    inject_as: '{"kind":"header","header":"authorization","scheme":"Bearer"}',
    created_at: 1,
  });
  insert("integration_account", {
    integration_account_id: account,
    provider_connection_id: `connection_${account}`,
    provider,
    provider_account_id: `provider_${account}`,
    account_kind: "workspace",
    display_name: account,
    lifecycle: "active",
    capability_set: "[]",
    audience_policy: "{}",
    retention_policy: "{}",
    created_at: 1,
    updated_at: 1,
    environment: "development",
  });
}

function seedConversations(
  { database }: AccessWorld,
  { name, organisationId, accounts }: Shop,
): void {
  const snapshot = { snapshot_revision: `snapshot_${name}` };
  insertRow(database, "provider_resource_snapshot", {
    ...snapshot,
    organisation_id: organisationId,
    integration_account_id: accounts.slack,
    provider: "slack",
    environment: "development",
    query_hash: "query",
    created_at: 1,
  });
  for (const conversationId of CONVERSATIONS)
    insertRow(database, "provider_discovered_resource", {
      ...snapshot,
      canonical_resource_id: conversationId,
      provider_resource_id: conversationId,
      provider_account_id: `provider_${accounts.slack}`,
      display_label: conversationId,
      access_state: "accessible",
      provider_revision: "1",
      resource_kind:
        conversationId === PUBLIC_CONVERSATION
          ? "public_channel"
          : "private_channel",
    });
}

function forgetNewerDefaults(
  database: DatabaseSync,
  { organisationId }: Shop,
  portion: number,
): void {
  const newest = CAPABILITY_CATALOGUE.filter(
    ({ capabilityId }) =>
      !(CONTROLLED_CAPABILITIES as readonly string[]).includes(capabilityId),
  ).slice(0, Math.ceil(portion * 12));
  for (const { capabilityId } of newest)
    database
      .prepare(
        "DELETE FROM organisation_capability_policy WHERE organisation_id = ? AND capability_id = ?",
      )
      .run(organisationId, capabilityId);
  for (const role of ["owner", "operator"])
    database
      .prepare(
        "DELETE FROM access_grant WHERE organisation_id = ? AND grant_id = ?",
      )
      .run(organisationId, `grant_baseline_${role}_shop_day_close`);
}

async function requireScope(
  db: SingleDatabase,
  { organisationId }: Shop,
): Promise<OrganisationExecutionScope> {
  const scope = await resolveScope(db, organisationId);
  if (!scope.ok) throw new Error(scope.error.code);
  return scope.value;
}

export const resolveScope = (
  db: SingleDatabase,
  organisationId: OrganisationId,
) =>
  OrganisationExecutionScope.resolve(
    {
      DB: db,
      PANTRY_ORGANISATION_PLACEMENT_PROFILE:
        TEST_ORGANISATION_PLACEMENT_PROFILE,
    },
    organisationId,
  );

type Activator = Parameters<
  typeof compilePublishAndActivateOrganisationPolicy
>[0]["organisation"]["activatePolicy"];

function activatorOf(
  { object }: Shop,
  db: OrganisationDatabase,
): (
  input: Parameters<Activator>[0],
) => ReturnType<typeof activateOrganisationPolicy> {
  const sql = sqlStorage(new TestSqlStorage(object));
  return (input) =>
    activateOrganisationPolicy(
      { env: { DB: db }, storage: { sql } } as never,
      input,
    );
}

export function policyParts(world: AccessWorld, shop: Shop, call: WorkerCall) {
  return {
    bindings: { db: databaseOf(call), kv: keyValueOf(world, shop, call) },
    organisationId: shop.organisationId,
    organisation: {
      activatePolicy: ((input) =>
        call.outside(`object of ${shop.name}`, () =>
          world.worker.run(`object ${shop.name}`, (inner) =>
            activatorOf(shop, databaseOf(inner))(input),
          ),
        )) satisfies Activator,
    },
    now: world.simulation.nowMs(),
  };
}

function keyValueOf(
  { database, simulation }: AccessWorld,
  { name }: Shop,
  call?: WorkerCall,
): KVNamespace {
  const deliver = <Answer>(act: () => Answer) =>
    call === undefined
      ? Promise.resolve(act())
      : call.outside(`key value store ${name}`, () => Promise.resolve(act()));
  return {
    get: (key: string) =>
      deliver(() => {
        const row = database
          .prepare("SELECT * FROM simulated_key_value WHERE key = ?")
          .get(key) as Row | undefined;
        if (row === undefined) return null;
        const isLate =
          call !== undefined &&
          simulation.nowMs() - Number(row.written_at) < KEY_VALUE_LATE_MS &&
          simulation.random(simulation.nextId(`late ${key}`)).chance(0.3);
        return isLate ? row.earlier : row.value;
      }),
    put: (key: string, value: string) =>
      deliver(() => {
        database
          .prepare(
            `INSERT INTO simulated_key_value VALUES (?, ?, NULL, ?)
             ON CONFLICT (key) DO UPDATE SET
               earlier = value, value = excluded.value, written_at = excluded.written_at`,
          )
          .run(key, value, simulation.nowMs());
      }),
  } as unknown as KVNamespace;
}
