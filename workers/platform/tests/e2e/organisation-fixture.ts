import { env, exports } from "cloudflare:workers";
import type { ModelRoute } from "@kiji-kinetics/contracts";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  parseModelApiKey,
  storeOrganisationModelCredential,
} from "@kiji-kinetics/authority/credential-vault/index";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  issueInvitation,
  renewInvitationLink,
} from "@kiji-kinetics/tenancy/organisation-access/invitations";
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
import { mutationHeaders } from "./access-route-support";
import { commerceHeaders, type commerceClient } from "./commerce-support";

export type OrganisationClient = Awaited<ReturnType<typeof commerceClient>>;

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

type InvitedRole = "admin" | "operator" | "viewer";

export async function inviteAsOwner(
  organisationId: OrganisationId,
  email: string,
  role: InvitedRole,
): Promise<Readonly<{ invitationId: string; token: string }>> {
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
  const now = Date.now();
  const mutation = (operation: string) =>
    operationMutation(
      {
        env,
        scope,
        actor: { member: { userId: ownerId.value } },
        key: crypto.randomUUID(),
        now,
      },
      operation,
      { role },
    );
  const invited = await issueInvitation(scope, {
    email,
    role,
    invitedBy: ownerId.value,
    now,
    mutation: await mutation("member.invite"),
  });
  if (!invited.ok) throw new Error(invited.error.code);
  const invitationId = invited.value.invitation.organisationInvitationId;
  const token = await renewInvitationLink(scope, {
    invitationId,
    renewedBy: ownerId.value,
    now,
    mutation: await mutation("organisation.invitation.link"),
  });
  if (!token.ok) throw new Error(token.error.code);
  return { invitationId, token: token.value };
}

export async function addOrganisationMember(
  organisationId: OrganisationId,
  client: OrganisationClient,
  role: InvitedRole,
): Promise<void> {
  const { invitationId, token } = await inviteAsOwner(
    organisationId,
    client.identity.email,
    role,
  );
  const accepted = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}/invitations/${invitationId}/accept`,
    {
      method: "POST",
      headers: mutationHeaders(client.session),
      body: JSON.stringify({ token }),
    },
  );
  if (accepted.status !== 200)
    throw new Error(
      `Acceptance failed: ${accepted.status} ${await accepted.text()}`,
    );
}

export async function activateOrganisation(
  organisationId: OrganisationId,
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const now = Date.now();
  const attemptId = `attempt_fixture_${organisationId}`;
  const receiptId = fixtureActivationReceiptId(organisationId);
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

function fixtureActivationReceiptId(organisationId: OrganisationId): string {
  return `receipt_fixture_${organisationId}`;
}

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
