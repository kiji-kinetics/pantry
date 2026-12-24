// Organisation fixtures of the E2E journeys. Pantry keeps its own members
// (Plan 95), so a member joins through the same invitation routes that a
// person uses in the Portal.
import { env, exports } from "cloudflare:workers";
import { isRecord } from "@kiji-kinetics/std";
import type { ModelRoute } from "@kiji-kinetics/contracts";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  parseModelApiKey,
  storeOrganisationModelCredential,
} from "@kiji-kinetics/authority/credential-vault/index";
import {
  issueControlSession,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  readOrganisationInferenceSelection,
  selectOrganisationInferenceSelection,
} from "@kiji-kinetics/agent/data/organisation-inference-selection";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { resolveOrganisationModelRouteForSelection } from "@kiji-kinetics/agent/models/route";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import { CONTEXT_CASE_READ_CAPABILITY } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { commerceHeaders, type commerceClient } from "./commerce-support";

/** A signed-in person of a journey. */
export type OrganisationClient = Awaited<ReturnType<typeof commerceClient>>;

/** A control request with the person's session and CSRF cookies. */
export function controlRequest(
  client: Readonly<{ session: IssuedControlSession }>,
  path: string,
  body: unknown | null,
  method: "POST" | "PUT" = "POST",
): Promise<Response> {
  if (body === null)
    return exports.default.fetch(`https://localhost${path}`, {
      headers: commerceHeaders(client.session),
    });
  return exports.default.fetch(`https://localhost${path}`, {
    method,
    headers: commerceHeaders(client.session),
    body: JSON.stringify(body),
  });
}

/** An invitation change, which names its own idempotency key. */
function invitationRequest(
  session: IssuedControlSession,
  path: string,
  body: unknown,
): Promise<Response> {
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", `invitation-${crypto.randomUUID()}`);
  return exports.default.fetch(`https://localhost${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/**
 * The person joins the organisation with `role`: the owner invites the
 * person's email, and the person accepts with the token of the link.
 */
export async function addOrganisationMember(
  organisationId: OrganisationId,
  client: OrganisationClient,
  role: "admin" | "operator" | "viewer",
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const owner = await scope.database
    .prepare(
      "SELECT user_id AS userId FROM service_role_grant WHERE organisation_id = ? AND role = 'owner' AND status = 'active' ORDER BY created_at, user_id LIMIT 1",
    )
    .bind(organisationId)
    .first<{ userId: string }>();
  if (owner === null) throw new Error("The organisation has no owner");
  const ownerId = parseUserId(owner.userId);
  if (!ownerId.ok) throw new Error(ownerId.error.code);
  const ownerSession = await issueControlSession({
    db: env.DB,
    userId: ownerId.value,
    now: Date.now(),
    ttlMs: 600_000,
  });
  const base = `/v1/control/organisations/${organisationId}/invitations`;
  const invited = await invitationRequest(ownerSession, base, {
    email: client.identity.email,
    role,
  });
  const invitation: unknown = await invited.json();
  if (
    invited.status !== 201 ||
    !isRecord(invitation) ||
    !isRecord(invitation.invitation) ||
    typeof invitation.invitation.organisationInvitationId !== "string" ||
    typeof invitation.token !== "string"
  )
    throw new Error(
      `Invitation failed: ${invited.status} ${JSON.stringify(invitation)}`,
    );
  const accepted = await invitationRequest(
    client.session,
    `${base}/${invitation.invitation.organisationInvitationId}/accept`,
    { token: invitation.token },
  );
  if (accepted.status !== 200)
    throw new Error(
      `Acceptance failed: ${accepted.status} ${await accepted.text()}`,
    );
}

/** The organisation becomes active with a published policy, as activation leaves it. */
export async function activateOrganisation(
  organisationId: OrganisationId,
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const now = Date.now();
  const attemptId = `attempt_fixture_${organisationId}`;
  const receiptId = fixtureActivationReceiptId(organisationId);
  // The receipt that the onboarding projection and a person's Commerce
  // proposal read, as activation writes it.
  await scope.database.batch([
    scope.database
      .prepare(
        `INSERT OR IGNORE INTO organisation_activation_attempt (
       activation_attempt_id, organisation_id, readiness_version, readiness_hash,
       status, started_at, updated_at, completed_at
     ) VALUES (?, ?, 1, 'fixture-ready', 'completed', ?, ?, ?)`,
      )
      .bind(attemptId, organisationId, now, now, now),
    scope.database
      .prepare(
        `INSERT OR IGNORE INTO organisation_activation_receipt (
       activation_receipt_id, activation_attempt_id, organisation_id, readiness_hash,
       policy_snapshot_id, cue_snapshot_id, capability_profile, activated_at
     ) VALUES (?, ?, ?, 'fixture-ready', ?, ?, 'read_and_propose', ?)`,
      )
      .bind(
        receiptId,
        attemptId,
        organisationId,
        `policy_fixture_${organisationId}`,
        `cue_fixture_${organisationId}`,
        now,
      ),
    scope.database
      .prepare(
        "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = ?, activated_at = ? WHERE organisation_id = ?",
      )
      .bind(receiptId, now, organisationId),
  ]);
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const native = await scope.database
    .prepare(
      "SELECT name, created_at AS createdAt FROM organisation WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ name: string; createdAt: number }>();
  if (native === null) throw new Error("The organisation is missing");
  await organisation.ensureOrganisation({
    organisationId,
    name: native.name,
    plan: "beta",
    status: "active",
    createdAt: native.createdAt,
  });
  await publishOrganisationPolicy(organisationId);
}

/** The activation receipt that `activateOrganisation` writes. */
function fixtureActivationReceiptId(organisationId: OrganisationId): string {
  return `receipt_fixture_${organisationId}`;
}

/** Compiles the policy of the Organisation from its grants, and activates it. */
export async function publishOrganisationPolicy(
  organisationId: OrganisationId,
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const policy = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: scope.database, kv: env.POLICY_KV },
    organisationId,
    organisation: await requireActiveOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    }),
    now: Date.now(),
  });
  if (!policy.ok) throw new Error(JSON.stringify(policy.error));
}

/**
 * Lets each person read the chat history of the Organisation, as the
 * baseline profile `read_and_propose` grants it after the activation receipt.
 * Each member of a shared chat needs it, or no answer of the chat reaches
 * every member. Publish the policy after the grants.
 */
export async function grantChatHistoryRead(
  organisationId: OrganisationId,
  people: readonly Readonly<{ userId: string; personId: string }>[],
  activationReceiptId = fixtureActivationReceiptId(organisationId),
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  for (const person of people) {
    const granted = await createAccessGrant({
      db: scope.database,
      organisationId,
      grantId: `grant_${person.userId}`,
      subject: { kind: "person", personId: person.personId },
      target: {
        kind: "platform_capability",
        capabilityId: CONTEXT_CASE_READ_CAPABILITY,
        capabilityVersion: 1,
      },
      provenance: {
        kind: "baseline",
        profile: "read_and_propose",
        profileVersion: 1,
        materializationReceiptId: activationReceiptId,
      },
      now: Date.now(),
    });
    if (!granted.ok) throw new Error(granted.error.code);
  }
}

/** Selects the organisation's model route and returns it. */
export async function selectModelRoute(
  organisationId: OrganisationId,
  client: OrganisationClient,
  selection: "pantry_platform" | "organisation_openai_api_key",
): Promise<ModelRoute> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  if (selection === "organisation_openai_api_key") {
    const key = parseModelApiKey(
      "openai",
      "sk-project-fixture-acceptance-1234567890",
    );
    if (!key.ok) throw new Error(key.error.code);
    const stored = await storeOrganisationModelCredential({
      provider: "openai",
      db: scope.database,
      keys: env,
      organisationId,
      apiKey: key.value,
      now: Date.now(),
    });
    if (!stored.ok) throw new Error(stored.error.code);
  }
  const current = await readOrganisationInferenceSelection({
    db: scope.database,
    organisationId,
  });
  if (current === null) throw new Error("Native inference selection missing");
  const selected = await selectOrganisationInferenceSelection({
    db: scope.database,
    organisationId,
    selection:
      selection === "pantry_platform"
        ? { kind: "pantry_platform" }
        : { kind: "organisation_openai_api_key" },
    expectedConfigurationVersion: current.configurationVersion,
    selectedByUserId: client.identity.userId,
    now: Date.now(),
  });
  if (!selected.ok) throw new Error(selected.error.code);
  const route = await resolveOrganisationModelRouteForSelection({
    env,
    scope,
    now: Date.now(),
    selection: selected.value.selection,
  });
  if (!route.ok) throw new Error(route.error.code);
  return route.value;
}

/** A role change (PATCH) or a removal (DELETE) of a member by a manager. */
export async function memberMutation(
  organisationId: OrganisationId,
  manager: OrganisationClient,
  target: OrganisationClient,
  method: "PATCH" | "DELETE",
  body: unknown,
): Promise<Response> {
  const headers = commerceHeaders(manager.session);
  headers.set("idempotency-key", crypto.randomUUID());
  headers.set(
    "x-pantry-configuration-version",
    await configurationVersion(organisationId),
  );
  return exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}/members/${target.identity.userId}`,
    { method, headers, body: JSON.stringify(body) },
  );
}

/** The archive or the restore of an Organisation, as its owner does it. */
export async function lifecycleCommand(
  organisationId: OrganisationId,
  owner: IssuedControlSession,
  command: "archive" | "restore",
): Promise<Response> {
  const headers = commerceHeaders(owner);
  headers.set("idempotency-key", crypto.randomUUID());
  headers.set(
    "x-pantry-configuration-version",
    await configurationVersion(organisationId),
  );
  return exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}/${command}`,
    { method: "POST", headers, body: "{}" },
  );
}

async function configurationVersion(
  organisationId: OrganisationId,
): Promise<string> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const version = await scope.database
    .prepare(
      "SELECT configuration_version FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<number>("configuration_version");
  if (version === null) throw new Error("The organisation has no onboarding");
  return String(version);
}
