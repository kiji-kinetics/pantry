import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";

import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";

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

/**
 * Adds one photo to a product, as the product page does. `tail` makes the
 * bytes of each photo distinct: Commerce names an image by its digest.
 */
export async function addProductPhoto(
  input: Readonly<{
    organisationId: OrganisationId;
    session: IssuedControlSession;
    productId: string;
    expectedPhotoRevision: number;
    tail: number;
  }>,
): Promise<void> {
  const form = new FormData();
  form.set("productId", input.productId);
  form.set("expectedPhotoRevision", String(input.expectedPhotoRevision));
  form.set("altText", `Photo ${String(input.tail)}`);
  form.set(
    "photo",
    new File(
      [
        new Uint8Array([
          0x89,
          0x50,
          0x4e,
          0x47,
          0x0d,
          0x0a,
          0x1a,
          0x0a,
          input.tail,
        ]),
      ],
      "photo",
      { type: "image/png" },
    ),
  );
  const headers = commerceHeaders(input.session);
  headers.delete("content-type");
  headers.set("idempotency-key", `portal-${crypto.randomUUID()}`);
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${input.organisationId}/commerce/products/photos/add`,
    { method: "POST", headers, body: form },
  );
  expect(response.status, await response.text()).toBe(200);
}
