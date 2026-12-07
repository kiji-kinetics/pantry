import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  COMMERCE_API_SCOPES,
  parseListEntryReadRequest,
} from "@kiji-kinetics/commerce-client";
import { createCommerceEntityPlaneClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { PRODUCTION, PlanJourney } from "./production-plan-support";

declare module "vitest" {
  interface TaskMeta {
    commerceAppAccess?: Record<string, unknown>;
  }
}

const OPERATOR = "Bearer commerce-e2e-token";

it(
  "runs Pantry's commerce commands on its own app installation, for its own organisation's merchant only",
  { timeout: 180_000 },
  appAccessJourney,
);

/**
 * Plan 76 phase 2. An operator plans production for a café through the
 * Portal. Pantry sends each command to Commerce with its installation token
 * for that merchant, and the first command installs Pantry there. A Pantry
 * client that acts for this organisation cannot reach a second shop's
 * merchant. When the operator of Commerce uninstalls Pantry, the next
 * command fails and Pantry does not install itself again; after a new
 * install the same command succeeds.
 */
async function appAccessJourney({ task }: TestContext): Promise<void> {
  const owner = await commerceClient(`app-access-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, "App access café");
  const merchantId = `merchant_app_access_${crypto.randomUUID().replaceAll("-", "")}`;
  // A merchant from before Plan 76 phase 2: Pantry is not installed yet.
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
    { installPantry: false },
  );
  const shop = new PlanJourney(organisationId, merchantId, owner.session);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);

  // 1. No installation exists before Pantry's first command.
  expect(await pantryInstallation(merchantId, organisationId)).toBeNull();
  await shop.write(PRODUCTION, { kind: "setup" });
  const [firstRequest] = await shop.createRequests(1);
  expect(firstRequest).toBeDefined();
  const installed = await pantryInstallation(merchantId, organisationId);
  expect(installed).toEqual({
    kind: "app_installation",
    appId: "pantry",
    label: "Pantry",
    scopes: [...COMMERCE_API_SCOPES],
    state: "active",
  });

  // 2. A second shop of another organisation, on its own merchant.
  const neighbour = await commerceClient(
    `app-access-neighbour-${crypto.randomUUID()}`,
  );
  const neighbourOrganisation = await commerceWorkspace(
    neighbour,
    "Neighbour shop",
  );
  const neighbourMerchant = `merchant_app_access_neighbour_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(
    neighbourOrganisation,
    neighbour.identity.userId,
    neighbourMerchant,
    { installPantry: false },
  );
  const crossClient = createCommerceEntityPlaneClient(env, undefined, {
    kind: "organisation",
    organisationId,
  });
  if (crossClient === null) throw new Error("Commerce client missing");
  const cross = await crossClient.readListEntry(
    parseListEntryReadRequest({
      merchantId: neighbourMerchant,
      listId: "production_requests",
      entryId: firstRequest ?? "",
    }),
  );
  expect(cross.ok).toBe(false);
  const crossStatus =
    !cross.ok && cross.error.kind === "http" ? cross.error.status : null;
  expect(crossStatus).toBe(401);
  expect(
    await pantryInstallation(neighbourMerchant, neighbourOrganisation),
  ).toBeNull();

  // 3. Uninstalled, Pantry's next command fails and Pantry stays out.
  const uninstall = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/app-installations/pantry/revocation`,
    { method: "POST", headers: { authorization: OPERATOR } },
  );
  expect(uninstall.status).toBe(200);
  const blocked = await shop.send(PRODUCTION);
  expect(blocked.status).not.toBe(200);
  // A revoked installation reads as none.
  expect(await pantryInstallation(merchantId, organisationId)).toBeNull();

  // 4. A new install by the operator lets the same read through again.
  const reinstall = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/app-installations/pantry`,
    {
      method: "PUT",
      headers: { authorization: OPERATOR, "content-type": "application/json" },
      body: JSON.stringify({
        scopes: [...COMMERCE_API_SCOPES],
        externalReference: organisationId,
        label: "Pantry",
      }),
    },
  );
  expect(reinstall.status).toBe(200);
  const [secondRequest] = await shop.createRequests(1);
  expect(secondRequest).toBeDefined();

  task.meta.commerceAppAccess = {
    beforeFirstCommand: [],
    afterFirstCommand: installed,
    otherOrganisationMerchant: { status: crossStatus, installations: 0 },
    afterUninstall: { portalStatus: blocked.status },
    afterReinstall: { requestCreated: secondRequest !== undefined },
  };
}

/**
 * Pantry's active installation on a merchant, as the operator reads it,
 * without its id, token or times; null when Pantry has none.
 */
async function pantryInstallation(
  merchantId: string,
  organisationId: string,
): Promise<Readonly<Record<string, unknown>> | null> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/app-installations/pantry?externalReference=${encodeURIComponent(organisationId)}`,
    { headers: { authorization: OPERATOR } },
  );
  const body: unknown = await response.json();
  if (response.status === 404) return null;
  if (response.status !== 200 || !isRecord(body))
    throw new Error(`Installation read failed: ${JSON.stringify(body)}`);
  return {
    kind: body.kind,
    appId: body.appId,
    label: body.label,
    scopes: body.scopes,
    state: body.state,
  };
}
