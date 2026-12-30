import { env, exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import {
  issueControlSession,
  upsertUser,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { runScheduledOnboardingReconciliation } from "../../src/onboarding-reconciliation-runner";
import { commerceClient, commerceHeaders } from "./commerce-support";

declare module "vitest" {
  interface TaskMeta {
    organisationSetup?: Record<string, unknown>;
  }
}

it(
  "makes an organisation for a signed-in person, returns the same one for a repeat, refuses a sixth, and refuses a person without a verified Google email",
  setupJourney,
  120_000,
);

it(
  "makes a test organisation in the development environment for a listed owner, and refuses an owner who is not on the list",
  testOrganisationJourney,
  120_000,
);

it(
  "takes the same organisation names at creation and at a rename, and refuses a name that is too short or too long at both",
  nameRuleJourney,
  120_000,
);

it(
  "replays a rename under its key for one day, and takes the key as new after the scheduled run deletes the receipt",
  receiptLifetimeJourney,
  120_000,
);

it(
  "places a new organisation in the deployed cell nearest to the person who makes it",
  placementJourney,
  120_000,
);

type Created = Readonly<{
  status: number;
  organisationId: string | null;
  code: string | null;
}>;

async function setupJourney(context: TestContext): Promise<void> {
  const owner = await commerceClient(`setup-owner-${crypto.randomUUID()}`);

  const first = await create(owner.session, "setup_operation_1", "Rhubarb");
  expect(first.status, JSON.stringify(first)).toBe(200);
  expect(first.organisationId).not.toBeNull();
  const firstId = first.organisationId;
  expect(await ownedOrganisations(owner.session)).toEqual([firstId]);
  const read = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${String(firstId)}`,
    { headers: commerceHeaders(owner.session) },
  );
  expect(read.status).toBe(200);

  const repeat = await create(owner.session, "setup_operation_1", "Rhubarb");
  expect(repeat).toEqual({ status: 200, organisationId: firstId, code: null });
  const changed = await create(owner.session, "setup_operation_1", "Other");
  expect(changed).toMatchObject({
    status: 409,
    code: "idempotency_key_conflict",
  });
  expect(await ownedOrganisations(owner.session)).toHaveLength(1);

  const more: Created[] = [];
  for (const index of [2, 3, 4, 5])
    more.push(
      await create(owner.session, `setup_operation_${index}`, `Shop ${index}`),
    );
  expect(more.map((created) => created.status)).toEqual([200, 200, 200, 200]);
  const sixth = await create(owner.session, "setup_operation_6", "Shop 6");
  expect(sixth).toMatchObject({
    status: 409,
    code: "organisation_limit_reached",
  });
  const fifthAgain = await create(owner.session, "setup_operation_5", "Shop 5");
  expect(fifthAgain).toEqual({
    status: 200,
    organisationId: more[3]?.organisationId,
    code: null,
  });
  const owned = await ownedOrganisations(owner.session);
  expect(owned).toHaveLength(5);

  const now = Date.now();
  const outsider = await upsertUser({
    db: env.DB,
    identity: {
      issuer: "https://login.example.test",
      subject: `setup-outsider-${crypto.randomUUID()}`,
      email: "outsider@example.test",
      displayName: "Outsider",
      emailVerified: true,
    },
    now,
  });
  const outsiderSession = await issueControlSession({
    db: env.DB,
    userId: outsider.userId,
    now,
    ttlMs: 600_000,
  });
  const unverified = await create(
    outsiderSession,
    "setup_operation_outsider",
    "Outsider shop",
  );
  expect(unverified).toMatchObject({
    status: 403,
    code: "organisation_owner_unverified",
  });
  expect(await ownedOrganisations(outsiderSession)).toEqual([]);

  context.task.meta.organisationSetup = {
    first: first.status,
    repeatSameOrganisation: repeat.organisationId === firstId,
    changedRepeat: changed,
    sixth,
    fifthRepeatSameOrganisation:
      fifthAgain.organisationId === more[3]?.organisationId,
    ownedOrganisations: owned.length,
    unverified,
  };
}

async function placementJourney(context: TestContext): Promise<void> {
  const tokyo = await commerceClient(`placement-tokyo-${crypto.randomUUID()}`);
  const elsewhere = await commerceClient(
    `placement-elsewhere-${crypto.randomUUID()}`,
  );
  const inTokyo = {
    latitude: "35.6762",
    longitude: "139.6503",
    continent: "AS",
  };
  const east = await create(
    tokyo.session,
    "placement_operation_tokyo",
    "Tokyo bakery",
    undefined,
    inTokyo,
  );
  expect(east.status, JSON.stringify(east)).toBe(200);
  const west = await create(
    elsewhere.session,
    "placement_operation_elsewhere",
    "Bakery with no location",
  );
  expect(west.status, JSON.stringify(west)).toBe(200);
  const eastId = parseRequiredOrganisationId(String(east.organisationId));
  const westId = parseRequiredOrganisationId(String(west.organisationId));

  const cells = {
    tokyo: (await requireOrganisationExecutionScope(env, eastId)).placement
      .placementCellId,
    elsewhere: (await requireOrganisationExecutionScope(env, westId)).placement
      .placementCellId,
  };
  expect(cells).toEqual({ tokyo: "regional-apac", elsewhere: "regional-wnam" });
  const rows = async (database: D1Database | undefined) =>
    database
      ?.prepare(
        "SELECT COUNT(*) AS total FROM organisation WHERE organisation_id = ?",
      )
      .bind(eastId)
      .first<{ total: number }>();
  expect(await rows(env.ORGANISATION_DB_APAC)).toEqual({ total: 1 });
  expect(await rows(env.ORGANISATION_DB_WNAM)).toEqual({ total: 0 });
  expect(await ownedOrganisations(tokyo.session)).toEqual([eastId]);
  const read = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${eastId}`,
    { headers: commerceHeaders(tokyo.session) },
  );
  expect(read.status).toBe(200);

  const repeat = await create(
    tokyo.session,
    "placement_operation_tokyo",
    "Tokyo bakery",
    undefined,
    inTokyo,
  );
  expect(repeat).toEqual(east);

  context.task.meta.organisationSetup = { cells, repeat: repeat.status };
}

async function nameRuleJourney(context: TestContext): Promise<void> {
  const owner = await commerceClient(`name-owner-${crypto.randomUUID()}`);
  const longest = "Rhubarb and Rye Bakery ".repeat(6).slice(0, 120);
  const otherLongest = "Croissant and Coffee House ".repeat(5).slice(0, 120);
  expect([longest.trim().length, otherLongest.trim().length]).toEqual([
    120, 120,
  ]);

  const tooShort = await create(owner.session, "name_operation_short", "Q");
  const tooLong = await create(
    owner.session,
    "name_operation_long",
    `${longest}X`,
  );
  expect([tooShort, tooLong]).toEqual([
    { status: 422, organisationId: null, code: "organisation_create_invalid" },
    { status: 422, organisationId: null, code: "organisation_create_invalid" },
  ]);
  expect(await ownedOrganisations(owner.session)).toEqual([]);

  const made = await create(owner.session, "name_operation_made", longest);
  expect(made.status, JSON.stringify(made)).toBe(200);
  const organisationId = String(made.organisationId);

  const renamedLongest = await rename(
    owner.session,
    organisationId,
    otherLongest,
  );
  expect(renamedLongest).toEqual({ status: 200, code: null });
  expect(await organisationName(owner.session, organisationId)).toBe(
    otherLongest,
  );
  const renamedShortest = await rename(owner.session, organisationId, "Ox");
  expect(renamedShortest).toEqual({ status: 200, code: null });

  const renamedTooShort = await rename(owner.session, organisationId, "Q");
  const renamedTooLong = await rename(
    owner.session,
    organisationId,
    `${longest}X`,
  );
  expect([renamedTooShort, renamedTooLong]).toEqual([
    { status: 422, code: "organisation_rename_request_invalid" },
    { status: 422, code: "organisation_rename_request_invalid" },
  ]);
  expect(await organisationName(owner.session, organisationId)).toBe("Ox");

  context.task.meta.organisationSetup = {
    createdTooShort: tooShort,
    createdTooLong: tooLong,
    created: made.status,
    renamedLongest,
    renamedShortest,
    renamedTooShort,
    renamedTooLong,
  };
}

async function receiptLifetimeJourney(context: TestContext): Promise<void> {
  const owner = await commerceClient(`receipt-owner-${crypto.randomUUID()}`);
  const made = await create(owner.session, "receipt_operation_made", "Rye");
  expect(made.status, JSON.stringify(made)).toBe(200);
  const organisationId = String(made.organisationId);
  const key = `rename-${crypto.randomUUID()}`;
  const { configurationVersion } = await organisationProjection(
    owner.session,
    organisationId,
  );
  const retry = { idempotencyKey: key, configurationVersion };

  const first = await rename(
    owner.session,
    organisationId,
    "Rye Bakery",
    retry,
  );
  expect(first).toEqual({ status: 200, code: null });
  const replayed = await rename(
    owner.session,
    organisationId,
    "Rye Bakery",
    retry,
  );
  expect(replayed).toEqual({ status: 200, code: null });
  const conflict = await rename(
    owner.session,
    organisationId,
    "Rye Cafe",
    retry,
  );
  expect(conflict).toEqual({ status: 409, code: "idempotency_key_conflict" });
  expect(await organisationName(owner.session, organisationId)).toBe(
    "Rye Bakery",
  );
  const receiptsBefore = await renameReceipts(organisationId, key);
  expect(receiptsBefore).toBe(1);

  await runScheduledOnboardingReconciliation(
    env,
    Date.now() + 24 * 60 * 60 * 1_000 + 15 * 60 * 1_000,
  );
  const receiptsAfter = await renameReceipts(organisationId, key);
  expect(receiptsAfter).toBe(0);
  const later = await rename(owner.session, organisationId, "Rye Cafe", {
    idempotencyKey: key,
  });
  expect(later).toEqual({ status: 200, code: null });
  expect(await organisationName(owner.session, organisationId)).toBe(
    "Rye Cafe",
  );

  context.task.meta.organisationSetup = {
    first,
    replayed,
    conflict,
    receiptsBefore,
    receiptsAfter,
    later,
  };
}

async function renameReceipts(
  organisationId: string,
  key: string,
): Promise<number> {
  const scope = await requireOrganisationExecutionScope(
    env,
    parseRequiredOrganisationId(organisationId),
  );
  const row = await scope.database
    .prepare(
      "SELECT COUNT(*) AS count FROM control_mutation_receipt WHERE organisation_scope = ? AND idempotency_key = ?",
    )
    .bind(organisationId, key)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

function parseRequiredOrganisationId(raw: string): OrganisationId {
  const parsed = parseOrganisationId(raw);
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
}

async function testOrganisationJourney(context: TestContext): Promise<void> {
  const now = Date.now();
  const listed = await upsertUser({
    db: env.DB,
    identity: {
      issuer: "https://accounts.google.com",
      subject: `test-owner-${crypto.randomUUID()}`,
      email: "test-owner@pantry.test",
      displayName: "Test owner",
      emailVerified: true,
    },
    now,
  });
  const listedSession = await issueControlSession({
    db: env.DB,
    userId: listed.userId,
    now,
    ttlMs: 600_000,
  });
  const other = await commerceClient(`test-other-${crypto.randomUUID()}`);

  const refused = await create(
    other.session,
    "test_operation_other",
    "Not a test shop",
    "test",
  );
  expect(refused).toMatchObject({
    status: 403,
    code: "organisation_test_not_allowed",
  });
  expect(await ownedOrganisations(other.session)).toEqual([]);

  const unknownPurpose = await create(
    listedSession,
    "test_operation_unknown",
    "Live shop",
    "live",
  );
  expect(unknownPurpose).toMatchObject({
    status: 422,
    code: "organisation_create_invalid",
  });

  const made = await create(
    listedSession,
    "test_operation_listed",
    "Test shop",
    "test",
  );
  expect(made.status, JSON.stringify(made)).toBe(200);
  const environment = await organisationEnvironment(
    listedSession,
    String(made.organisationId),
  );
  expect(environment).toBe("development");
  const repeat = await create(
    listedSession,
    "test_operation_listed",
    "Test shop",
    "test",
  );
  expect(repeat).toEqual(made);
  const asBusiness = await create(
    listedSession,
    "test_operation_listed",
    "Test shop",
  );
  expect(asBusiness).toMatchObject({
    status: 409,
    code: "idempotency_key_conflict",
  });
  expect(await ownedOrganisations(listedSession)).toEqual([
    made.organisationId,
  ]);

  context.task.meta.organisationSetup = {
    refused,
    unknownPurpose,
    made: made.status,
    environment,
    repeatSameOrganisation: repeat.organisationId === made.organisationId,
    asBusiness,
  };
}

async function organisationEnvironment(
  session: IssuedControlSession,
  organisationId: string,
): Promise<unknown> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}`,
    { headers: commerceHeaders(session) },
  );
  const body: unknown = await response.json();
  const found: unknown[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isRecord(value))
      for (const [key, child] of Object.entries(value))
        if (key === "environment") found.push(child);
        else visit(child);
  };
  visit(body);
  if (response.status !== 200 || found.length === 0)
    throw new Error(`No environment in ${JSON.stringify(body).slice(0, 400)}`);
  return new Set(found).size === 1 ? found[0] : found;
}

async function organisationProjection(
  session: IssuedControlSession,
  organisationId: string,
): Promise<Readonly<{ configurationVersion: number; name: string }>> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}`,
    { headers: commerceHeaders(session) },
  );
  const body: unknown = await response.json();
  if (
    response.status !== 200 ||
    !isRecord(body) ||
    typeof body.configuration_version !== "number" ||
    !isRecord(body.organisation) ||
    typeof body.organisation.name !== "string"
  )
    throw new Error(`No projection in ${JSON.stringify(body).slice(0, 400)}`);
  return {
    configurationVersion: body.configuration_version,
    name: body.organisation.name,
  };
}

async function organisationName(
  session: IssuedControlSession,
  organisationId: string,
): Promise<string> {
  return (await organisationProjection(session, organisationId)).name;
}

async function rename(
  session: IssuedControlSession,
  organisationId: string,
  name: string,
  retry?: Readonly<{ idempotencyKey: string; configurationVersion?: number }>,
): Promise<Readonly<{ status: number; code: string | null }>> {
  const idempotencyKey = retry?.idempotencyKey ?? crypto.randomUUID();
  const configurationVersion =
    retry?.configurationVersion ??
    (await organisationProjection(session, organisationId))
      .configurationVersion;
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", idempotencyKey);
  headers.set("x-pantry-configuration-version", String(configurationVersion));
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}`,
    { method: "PATCH", headers, body: JSON.stringify({ name }) },
  );
  const body: unknown = await response.json();
  return {
    status: response.status,
    code: isRecord(body) && typeof body.error === "string" ? body.error : null,
  };
}

async function create(
  session: IssuedControlSession,
  operationId: string,
  name: string,
  purpose?: string,
  location?: Readonly<Record<string, string>>,
): Promise<Created> {
  const response = await exports.default.fetch(
    "https://localhost/v1/control/organisations",
    {
      method: "POST",
      headers: commerceHeaders(session),
      body: JSON.stringify(
        purpose === undefined
          ? { operationId, name }
          : { operationId, name, purpose },
      ),
      ...(location === undefined ? {} : { cf: location }),
    },
  );
  const body: unknown = await response.json();
  return {
    status: response.status,
    organisationId:
      isRecord(body) &&
      isRecord(body.organisation) &&
      typeof body.organisation.organisationId === "string"
        ? body.organisation.organisationId
        : null,
    code: isRecord(body) && typeof body.error === "string" ? body.error : null,
  };
}

async function ownedOrganisations(
  session: IssuedControlSession,
): Promise<readonly string[]> {
  const response = await exports.default.fetch(
    "https://localhost/v1/control/organisations",
    { headers: commerceHeaders(session) },
  );
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.memberships))
    throw new Error(`Invalid organisation list: ${JSON.stringify(body)}`);
  const owned = new Set<string>();
  for (const membership of body.memberships)
    if (
      isRecord(membership) &&
      membership.role === "owner" &&
      typeof membership.organisationId === "string"
    )
      owned.add(membership.organisationId);
  return [...owned];
}
