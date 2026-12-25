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

/** A single save of Costs & margins: each one is an operation (FND-12). */
export type CostOperation =
  "supply_cost.save" | "lot_cost.save" | "costs_plan.save";

/** One single save for a person, as a page sends an operation. */
export async function saveCost(
  person: Member,
  organisationPath: string,
  operation: CostOperation,
  input: unknown,
  idempotencyKey?: string,
): Promise<Response> {
  const headers = commerceHeaders(person.session);
  headers.set("idempotency-key", idempotencyKey ?? crypto.randomUUID());
  return exports.default.fetch(
    `https://localhost${organisationPath}/operations/${operation}`,
    { method: "POST", headers, body: JSON.stringify({ input }) },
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

/** A standing pack price of an item on the Costs page, in grams. */
export async function standingPrice(
  fixture: Readonly<{ paths: { organisation: string } }>,
  owner: Member,
  inventoryItemId: string,
  packQuantity: number,
  packPriceMinor: number,
): Promise<void> {
  const priced = await saveCost(
    owner,
    fixture.paths.organisation,
    "supply_cost.save",
    {
      inventoryItemId,
      expectedEntryRevision: null,
      currency: "JPY",
      packQuantity,
      packUnit: "gram",
      packPriceMinor,
      supplierId: null,
      bulkTier: null,
      notes: "Standing price",
    },
  );
  expect(priced.status, await priced.clone().text()).toBe(200);
}
