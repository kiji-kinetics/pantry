// The Worker that the sheet multiplayer journeys run against (Plan 111).
// Every /v1 request uses production routing. The /test routes build the
// fixture and sign a person in, which a browser cannot do on its own.
import gateway from "../../workers/platform/src/integration-gateway";
import { requireActiveOrganisationActor } from "../../foundation/actor-runtime/actors/actor-router";
import type { Env } from "../../foundation/kernel/env";
import { compilePublishAndActivateOrganisationPolicy } from "../../foundation/authority/policy-snapshot";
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
  "sheet-",
  "plan111-browser",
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
    if (url.pathname === "/test/session" && request.method === "POST")
      return login(env, names, url.searchParams.get("user"), true);
    return gateway.fetch(request, env, context);
  },
};

/**
 * One active Organisation with an owner ("Owner"), a second administrator
 * ("Other") and a viewer ("Member"), who reads a sheet and edits nothing.
 */
async function seed(env: Env) {
  const now = Date.now();
  const { organisationId, owner, other, member } = await admittedOrganisation(
    env,
    "Sheet acceptance",
    { name: "Member", role: "viewer" },
  );
  if (member === undefined) throw new Error("The fixture has no member");
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now,
  });
  await organisation.ensureOrganisation({
    organisationId,
    name: "Sheet acceptance",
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
    users: {
      Owner: owner.userId,
      Other: other.userId,
      Member: member.userId,
    },
  };
}
