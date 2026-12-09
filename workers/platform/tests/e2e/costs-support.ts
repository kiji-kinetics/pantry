// The Costs & margins control route as the Portal calls it, for the journeys
// of KIT-04.
import { exports } from "cloudflare:workers";
import { expect } from "vitest";
import {
  parseCostsOverview,
  type CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";

import { commerceHeaders } from "./commerce-support";
import type { Member } from "./memory-support";

/** One request to the costs route, with a new idempotency key for a POST. */
export async function fetchCosts(
  person: Member,
  organisationPath: string,
  method: "GET" | "POST",
  body?: unknown,
  idempotencyKey?: string,
): Promise<Response> {
  const headers = commerceHeaders(person.session);
  if (method === "POST") {
    headers.set("idempotency-key", idempotencyKey ?? crypto.randomUUID());
  }
  return exports.default.fetch(
    `https://localhost${organisationPath}/commerce/costs`,
    {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
  );
}

/** The overview that the page reads. */
export async function readPortalCosts(
  person: Member,
  organisationPath: string,
): Promise<CostsOverview> {
  const response = await fetchCosts(person, organisationPath, "GET");
  expect(response.status, await response.clone().text()).toBe(200);
  return parseCostsOverview(await response.json());
}
