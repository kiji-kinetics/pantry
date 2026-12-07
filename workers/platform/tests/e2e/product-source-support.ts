import { env } from "cloudflare:workers";
import { expect } from "vitest";

import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { connectCommerceFixture } from "./commerce-support";

/**
 * Pantry Commerce with one product, as a connected shop has it: the Commerce
 * merchant with the product at its first revision, and the Organisation's
 * commerce system. No grant reads its records.
 */
export async function installProductSource(
  input: Readonly<{
    organisationId: OrganisationId;
    ownerUserId: string;
    merchantId: string;
    productId: string;
    description: string;
  }>,
): Promise<void> {
  await connectCommerceFixture(
    input.organisationId,
    input.ownerUserId,
    input.merchantId,
  );
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${input.merchantId}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: "write_commerce_records",
        advanceRevision: true,
        records: [
          {
            kind: "product",
            record: {
              id: input.productId,
              revision: 1,
              title: "E2E Croissant",
              description: input.description,
              occurredAt: new Date(Date.now() - 1_000).toISOString(),
            },
          },
        ],
      }),
    },
  );
  expect(response.status, await response.text()).toBe(200);
}
