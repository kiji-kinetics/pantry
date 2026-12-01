// Plan 98 Slice 3, item 6: the Home page counts the payments that failed
// today. A declined Kiji Checkout payment places no order and makes no
// payment record, so the count must come from the declined attempts that the
// Payments page reads. Staff see the count; a viewer, who may not read
// payments, sees no payment row and no "could not be checked" row.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { runScheduledCommerceOutboxReconciliation } from "@kiji-kinetics/area-commerce/server/outbox-worker";
import {
  readCommerceProblemCounts,
  type CommerceGraphFetch,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  declineCafeOrder,
  placeCafeOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { organisationDatabase } from "./organisation-database";

it(
  "counts today's declined Kiji Checkout payment on Home for staff, and shows a viewer no payment row",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const owner = await commerceClient(`home-owner-${crypto.randomUUID()}`);
    const staff = await commerceClient(`home-staff-${crypto.randomUUID()}`);
    const viewer = await commerceClient(`home-viewer-${crypto.randomUUID()}`);
    const organisationId = await commerceWorkspace(owner, "Home count café");
    await ensureCreatedOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const merchantId = `merchant_home_${crypto.randomUUID().replaceAll("-", "")}`;
    await connectCommerceFixture(
      organisationId,
      owner.identity.userId,
      merchantId,
    );
    await organisationDatabase(organisationId).batch([
      ...member(organisationId, staff.identity.userId, "operator"),
      ...member(organisationId, viewer.identity.userId, "viewer"),
    ]);
    const admin = new CommerceAdminClient({
      baseUrl: "http://commerce.test",
      serviceToken: "commerce-e2e-token",
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });
    await required(
      admin.provisionDemo({
        schemaVersion: "commerce.provision-demo.v2",
        externalReference: organisationId,
        merchantId,
        profile: "cafe_patisserie",
        createdAt: new Date().toISOString(),
      }),
    );
    await publishCafeMenu(merchantId);

    // Before any sale, Home shows no failed payment.
    expect(await paymentFailures(organisationId, owner.session)).toBe(0);

    // A buyer's card is declined, and another buyer pays.
    const declined = await declineCafeOrder(merchantId);
    await placeCafeOrder(merchantId, ["item_cookie"]);
    await runScheduledCommerceOutboxReconciliation(env, Date.now());

    const ownerCounts = await readCommerceProblemCounts(
      organisationId,
      portalFetch(owner.session),
    );
    const staffCounts = await readCommerceProblemCounts(
      organisationId,
      portalFetch(staff.session),
    );
    const viewerCounts = await readCommerceProblemCounts(
      organisationId,
      portalFetch(viewer.session),
    );
    const evidence = {
      declinedAttempt: declined,
      owner: ownerCounts,
      staff: staffCounts,
      viewer: viewerCounts,
    };
    await writeArtifact(evidence);
    expect(ownerCounts, JSON.stringify(evidence)).toContainEqual({
      name: "payment_failures",
      count: 1,
    });
    expect(staffCounts).toContainEqual({ name: "payment_failures", count: 1 });
    // A viewer may not read payments: no payment row, and the shipment count
    // still reads.
    expect(viewerCounts).toEqual([{ name: "delayed_shipments", count: 0 }]);
  },
);

async function paymentFailures(
  organisationId: string,
  session: IssuedControlSession,
): Promise<number | null | undefined> {
  const counts = await readCommerceProblemCounts(
    organisationId,
    portalFetch(session),
  );
  return counts.find((count) => count.name === "payment_failures")?.count;
}

/** The Portal's own fetch: a relative path, with the person's cookie. */
function portalFetch(session: IssuedControlSession): CommerceGraphFetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(
      "cookie",
      `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
    );
    headers.set("origin", "https://localhost");
    return exports.default.fetch(`https://localhost${String(input)}`, {
      ...init,
      headers,
    });
  };
}

async function writeArtifact(evidence: unknown): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-98/home-payment-failures.json",
    { method: "PUT", body: JSON.stringify(evidence, null, 2) },
  );
  expect(written.status).toBe(200);
}

function member(
  organisationId: string,
  userId: string,
  role: "operator" | "viewer",
): D1PreparedStatement[] {
  const personId = `person_home_${role}`;
  const db = organisationDatabase(organisationId);
  return [
    db
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, personId, role),
    db
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, ?, 'active', ?, NULL)",
      )
      .bind(organisationId, userId, personId, role, Date.now()),
  ];
}
