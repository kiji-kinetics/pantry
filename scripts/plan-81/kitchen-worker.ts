import { sha256Hex } from "../../packages/std/src/index";
import { parseRunSnapshot } from "../../packages/bakery-model/src/bakery-run-snapshot";
import interrupted from "../../assets/bakery-mujoco/combined-bakery/rust-evidence/shared-run-interrupted.json";
import gateway from "../../workers/platform/src/integration-gateway";
import { requireActiveOrganisationActor } from "../../foundation/actor-runtime/actors/actor-router";
import { CONTEXT_CASE_READ_CAPABILITY } from "../../foundation/authority/authorization/access-grants/turn-authority";
import { bakeryRunSnapshotPrefix } from "../../areas/kitchen/server/bakery/saved-runs";
import { applyAccessRequests } from "../../foundation/authority/access-control/access-requests";
import { createAccessGrant } from "../../foundation/authority/data/access-grants";
import { operationMutation } from "../../foundation/control/worker/admission/operation-mutation";
import type { Env } from "../../foundation/kernel/env";
import { compilePublishAndActivateOrganisationPolicy } from "../../foundation/authority/policy-snapshot";
import { OrganisationExecutionScope } from "../../foundation/tenancy/organisation-execution-scope";
import type { OrganisationId } from "../../foundation/kernel/ids";
import type { UserId } from "../../packages/control-api/src/ids";
import type { AccessChangeRequest } from "../../packages/control-api/src/portal/access-changes";
import { fixturePeople } from "../plan-42J/account-authority";

export {
  OrganisationDO,
  SessionDO,
  CaseDO,
  ConnectorDO,
  CodeModePlatformGovernorActor,
} from "../../workers/platform/src/integration-gateway";

const names = ["Owner", "Other", "Member"] as const;
const { admittedOrganisation, login } = fixturePeople(
  "kitchen-",
  "plan81-browser",
);

export default {
  queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    return gateway.queue(batch, env);
  },
  async fetch(
    request: Request,
    env: Env,
    context: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/test/health")
      return new Response(null, { status: 204 });
    if (url.pathname === "/test/setup" && request.method === "POST")
      return Response.json(await seed(env));
    if (url.pathname === "/test/setup-menu" && request.method === "POST")
      return Response.json(await seedMenu(env));
    if (url.pathname === "/test/access" && request.method === "POST")
      return Response.json(await changeAccess(env, await request.json()));
    if (url.pathname === "/test/session" && request.method === "POST")
      return login(env, names, url.searchParams.get("user"), true);
    if (url.pathname === "/test/model" && request.method === "GET")
      return fetch("https://kitchen-fixture.internal/state");
    if (url.pathname === "/test/model/release" && request.method === "POST")
      return fetch("https://kitchen-fixture.internal/release", {
        method: "POST",
      });
    return gateway.fetch(request, env, context);
  },
};

async function changeAccess(
  env: Env,
  {
    organisationId,
    userId,
    changes,
  }: Readonly<{
    organisationId: OrganisationId;
    userId: UserId;
    changes: readonly AccessChangeRequest[];
  }>,
) {
  const scope = await OrganisationExecutionScope.resolve(env, organisationId);
  if (!scope.ok) throw new Error(scope.error.code);
  const applied = await applyAccessRequests(
    env,
    scope.value,
    changes,
    await operationMutation(
      {
        env,
        scope: scope.value,
        actor: { member: { userId } },
        key: crypto.randomUUID(),
        now: Date.now(),
      },
      "access.change",
      { changes },
    ),
  );
  if (!applied.ok) throw new Error(JSON.stringify(applied.error));
  return applied.value;
}

async function seedMenu(env: Env) {
  const seeded = await seed(env);
  for (const capabilityId of [
    "commerce.menu_draft.edit",
    "commerce.menu_draft.read",
  ]) {
    const granted = await createAccessGrant({
      db: env.DB,
      organisationId: seeded.organisationId,
      grantId: `grant_${capabilityId.replaceAll(".", "_")}`,
      subject: { kind: "organisation_role", role: "owner" },
      target: {
        kind: "platform_capability",
        capabilityId,
        capabilityVersion: 1,
      },
      provenance: {
        kind: "baseline",
        profile: "read_and_propose",
        profileVersion: 1,
        materializationReceiptId: "plan81-browser",
      },
      now: Date.now(),
    });
    if (!granted.ok) throw new Error(granted.error.code);
  }
  await env.DB.prepare(
    "UPDATE service_role_grant SET role = 'viewer' WHERE organisation_id = ? AND user_id = ?",
  )
    .bind(seeded.organisationId, seeded.users.Member)
    .run();
  return seeded;
}

async function seed(env: Env) {
  const now = Date.now();
  const { organisationId, owner, other, member } = await admittedOrganisation(
    env,
    "Kitchen acceptance",
    { name: "Member", role: "operator" },
  );
  if (member === undefined) throw new Error("The fixture has no member");
  for (const [grantId, role] of [
    ["grant_kitchen_context", "owner"],
    ["grant_kitchen_context_operator", "operator"],
  ] as const) {
    const granted = await createAccessGrant({
      db: env.DB,
      organisationId,
      grantId,
      subject: { kind: "organisation_role", role },
      target: {
        kind: "platform_capability",
        capabilityId: CONTEXT_CASE_READ_CAPABILITY,
        capabilityVersion: 1,
      },
      provenance: {
        kind: "baseline",
        profile: "read_and_propose",
        profileVersion: 1,
        materializationReceiptId: "plan81-browser",
      },
      now,
    });
    if (!granted.ok) throw new Error(granted.error.code);
  }
  const snapshot = parseRunSnapshot({
    name: "Shift canvas",
    document: interrupted,
  });
  if (snapshot === null) throw new Error("Invalid appliance fixture");
  const snapshotId = await sha256Hex(snapshot.content);
  await env.ARCHIVE.put(
    `${bakeryRunSnapshotPrefix(organisationId)}${snapshotId}`,
    snapshot.content,
    { customMetadata: { name: snapshot.name, kind: "appliance" } },
  );
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now,
  });
  await organisation.ensureOrganisation({
    organisationId,
    name: "Kitchen acceptance",
    plan: "beta",
    status: "active",
    createdAt: now,
  });
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: env.DB, kv: env.POLICY_KV },
    organisationId,
    organisation,
    now,
  });
  if (!published.ok) throw new Error(published.error.code);
  return {
    organisationId,
    canvasDocumentId: `run:${snapshotId}`,
    users: {
      Owner: owner.userId,
      Other: other.userId,
      Member: member.userId,
    },
  };
}
