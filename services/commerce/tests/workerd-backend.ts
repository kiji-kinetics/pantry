import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  CommerceAdminClient,
  CommerceStorefrontClient,
} from "@kiji-kinetics/commerce-client";

import {
  FIXTURE_SERVICE_TOKEN,
  buildFixtureWorker,
  fixtureSigningKey,
  startFixtureMiniflare,
} from "../scripts/fixture-miniflare.ts";
import { seedLocalCommerce } from "../scripts/seed-local-commerce.ts";
import { BASE_URL, merchantId } from "./journey-support.ts";

const SIGNING_KEY = fixtureSigningKey();

export async function startWorkerdBackend(
  options: Readonly<{
    persistDirectory?: string;
    variables?: Readonly<Record<string, string>>;
  }> = {},
) {
  const artifact = mkdtempSync(join(tmpdir(), "commerce-workerd-"));
  buildFixtureWorker(artifact);
  const miniflare = await startFixtureMiniflare({
    artifact,
    signingKey: SIGNING_KEY,
    ...(options.persistDirectory === undefined
      ? {}
      : { persistDirectory: options.persistDirectory }),
    ...(options.variables === undefined
      ? {}
      : { variables: options.variables }),
  });
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const body =
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : await request.arrayBuffer();
    const response = await miniflare.dispatchFetch(
      `${miniflare.origin}${url.pathname}${url.search}`,
      {
        method: request.method,
        headers: [...request.headers.entries()],
        ...(body === undefined ? {} : { body }),
      },
    );
    return new Response(
      response.status === 204 ? null : await response.arrayBuffer(),
      { status: response.status, headers: [...response.headers.entries()] },
    );
  };
  const admin = new CommerceAdminClient({
    baseUrl: BASE_URL,
    serviceToken: FIXTURE_SERVICE_TOKEN,
    fetch,
  });
  const buyer = new CommerceStorefrontClient({ baseUrl: BASE_URL, fetch });
  const reopened =
    options.persistDirectory !== undefined &&
    (await admin.readSnapshot(merchantId)).ok;
  if (!reopened) await seedLocalCommerce(admin, buyer);
  const takeRequestCounts = async (): Promise<Record<string, number>> => {
    const response = await fetch(
      `${BASE_URL}/v1/admin/merchants/${encodeURIComponent(merchantId)}/test-request-counts`,
      {
        method: "DELETE",
        headers: { authorization: `Bearer ${FIXTURE_SERVICE_TOKEN}` },
      },
    );
    return (await response.json()) as Record<string, number>;
  };
  return {
    admin,
    buyer,
    fetch,
    takeRequestCounts,
    close: async () => {
      await miniflare.dispose();
      rmSync(artifact, { recursive: true, force: true });
    },
  };
}
