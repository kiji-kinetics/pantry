// The changes of the kitchen simulator, as its docks send them: each one is
// an operation (FND-12). A journey that needs a saved floor, a scenario or a
// product link uses these, so that it runs the path of the page.
import { expect } from "vitest";
import { controlBase, send } from "./device-fleet-support";
import type { Member } from "./memory-support";
import { operate } from "./operation-support";

type Shop = Readonly<{ organisationId: string }>;
type Person = Pick<Member, "session">;
type Answer = Readonly<{ status: number; body: unknown }>;

/**
 * Saves a floor layout. `expectedRevision` is the revision that the page
 * read: 0 for a layout that is new, and null for the layout of now.
 */
export function saveLayout(
  shop: Shop,
  person: Person,
  document: unknown,
  expectedRevision: number | null = 0,
): Promise<Answer> {
  return operate(shop, person, "kitchen_floor_layout.save", {
    document,
    expectedRevision,
  });
}

export function deleteLayout(
  shop: Shop,
  person: Person,
  layoutId: string,
  expectedRevision: number | null,
): Promise<Answer> {
  return operate(shop, person, "kitchen_floor_layout.delete", {
    layoutId,
    expectedRevision,
  });
}

/** The summary of a saved layout, as the Simulator reads it. */
export async function layoutSummary(
  shop: Shop,
  person: Person,
  layoutId: string,
): Promise<
  Readonly<{ currentDigest: string; currentRevision: number; title: string }>
> {
  const read = await send(
    `${controlBase(shop.organisationId)}/kitchen/floor-layouts/${layoutId}`,
    person.session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return (
    read.body as {
      summary: {
        currentDigest: string;
        currentRevision: number;
        title: string;
      };
    }
  ).summary;
}

/** Saves a new floor layout and gives the digest that a scenario names. */
export async function savedLayoutDigest(
  shop: Shop,
  person: Person,
  document: Readonly<Record<string, unknown>> & Readonly<{ layoutId: string }>,
): Promise<string> {
  const saved = await saveLayout(shop, person, document);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  return (await layoutSummary(shop, person, document.layoutId)).currentDigest;
}

/** Saves a scenario: revision 0 for a scenario that is new. */
export function saveScenario(
  shop: Shop,
  person: Person,
  document: unknown,
  expectedRevision: number | null = 0,
): Promise<Answer> {
  return operate(shop, person, "kitchen_scenario.save", {
    document,
    expectedRevision,
  });
}

export function deleteScenario(
  shop: Shop,
  person: Person,
  scenarioId: string,
  expectedRevision: number | null,
): Promise<Answer> {
  return operate(shop, person, "kitchen_scenario.delete", {
    scenarioId,
    expectedRevision,
  });
}

export function restoreScenario(
  shop: Shop,
  person: Person,
  scenarioId: string,
  version: number,
  expectedRevision: number | null,
): Promise<Answer> {
  return operate(shop, person, "kitchen_scenario.restore", {
    scenarioId,
    version,
    expectedRevision,
  });
}

type Link = Readonly<{
  locationId: string;
  inventoryItemId: string;
  workflowId: string;
  outputDestinationId: string | null;
  expectedRevision: number | null;
}>;

/** Links a product to a recipe workflow: revision 0 for a first link. */
export function bindProductWorkflow(
  shop: Shop,
  person: Person,
  link: Link,
): Promise<Answer> {
  return operate(shop, person, "kitchen_product_workflow.bind", link);
}

export function unbindProductWorkflow(
  shop: Shop,
  person: Person,
  link: Pick<Link, "locationId" | "inventoryItemId" | "expectedRevision">,
): Promise<Answer> {
  return operate(shop, person, "kitchen_product_workflow.unbind", link);
}
