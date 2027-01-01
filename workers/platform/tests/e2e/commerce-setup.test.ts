import { parseInventory } from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";
import { expect, it, type TestContext } from "vitest";

import {
  commerceClient,
  commerceWorkspace,
  drainCommerceFeed,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  activityCounts,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";
import { allowWithPasskey } from "./passkey-support";
import { rowsOf } from "./read-journey-support";

declare module "vitest" {
  interface TaskMeta {
    commerceSetup?: Record<string, unknown>;
    exportTools?: Record<string, unknown>;
  }
}

it(
  "an owner gives a new shop its example goods with one press, and a second press changes nothing",
  commerceSetupJourney,
  120_000,
);

it(
  "an admin adds the export tools with one passkey tap: an agent with its area, its lists and its permissions, and a second press changes nothing",
  exportToolsJourney,
  120_000,
);

async function commerceSetupJourney(context: TestContext): Promise<void> {
  const owner = await commerceClient("commerce-setup-owner");
  const organisationId = await commerceWorkspace(owner, "A new pâtisserie");
  const shop = { organisationId };
  const viewer = await joinMember(organisationId, "setup-viewer", "viewer");
  const setUp = (person: Pick<Member, "session">, key?: string) =>
    operate(shop, person, "builtin_commerce.set_up", {}, key);
  const read = async (path: string): Promise<unknown> => {
    const answer = await send(
      `${controlBase(organisationId)}/${path}`,
      owner.session,
      "GET",
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body;
  };

  expect(await read("commerce-system")).toMatchObject({ commerceSystem: null });
  expect((await setUp(viewer)).status).toBe(404);
  expect(await read("commerce-system")).toMatchObject({ commerceSystem: null });

  const first = await setUp(owner, "setup-first-press");
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body).toMatchObject({ outcome: { changed: true } });
  const repeated = await setUp(owner, "setup-first-press");
  expect(repeated.body).toMatchObject({ outcome: { changed: true } });

  const system = await read("commerce-system");
  expect(system).toMatchObject({
    commerceSystem: { kind: "builtin_commerce" },
  });
  expect((await drainCommerceFeed(organisationId)).kind).not.toBe("rejected");
  const goods = async () =>
    parseInventory(await read("commerce/inventory")).rows.map(
      ({ name }) => name,
    );
  const firstGoods = await goods();
  expect(firstGoods.length).toBeGreaterThan(5);

  const second = await setUp(owner);
  expect(second.status, JSON.stringify(second.body)).toBe(200);
  expect(second.body).toMatchObject({ outcome: { changed: false } });
  expect(await goods()).toEqual(firstGoods);
  expect(await read("commerce-system")).toMatchObject({
    commerceSystem: (system as { commerceSystem: unknown }).commerceSystem,
  });

  context.task.meta.commerceSetup = {
    first: first.body,
    second: second.body,
    goods: firstGoods,
    byPage: await activityCounts(shop, "page"),
  };
}

async function exportToolsJourney(context: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, organisationId } = fixture;
  const baker = await joinMember(organisationId, "export-baker", "operator");
  const add = (person: Pick<Member, "session">) =>
    operate(fixture, person, "export_tools.add", {});
  const exportAgents = async () => {
    const { status, body } = await send(
      `${controlBase(organisationId)}/operations`,
      owner.session,
      "GET",
    );
    expect(status, JSON.stringify(body)).toBe(200);
    const shop = isRecord(body) ? body.operations : null;
    return rowsOf(shop, "installations").map((row) =>
      isRecord(row) ? [row.installationId, row.status] : row,
    );
  };

  expect((await add(baker)).status).toBe(404);
  const early = await add(admin);
  const [tooEarly] = await waitingOperations(fixture, admin);
  if (tooEarly === undefined) throw new Error(JSON.stringify(early.body));
  expect(
    (await allowWithPasskey(organisationId, admin, tooEarly)).body,
  ).toMatchObject({ error: "commerce_not_set_up" });
  expect(await exportAgents()).toEqual([]);

  await openDemoShop(owner, "merchant_export_tools");
  const pressed = await add(admin);
  expect(pressed.status, JSON.stringify(pressed.body)).toBe(202);
  const [card] = await waitingOperations(fixture, admin);
  if (card === undefined) throw new Error(JSON.stringify(pressed.body));
  expect(await exportAgents()).toEqual([]);
  const added = await allowWithPasskey(organisationId, admin, card);
  expect(added.status, JSON.stringify(added.body)).toBe(200);
  const agents = await exportAgents();
  expect(agents).toHaveLength(1);

  const second = await add(admin);
  expect(second.body).toMatchObject({ outcome: { changed: false } });
  expect(await exportAgents()).toEqual(agents);

  context.task.meta.exportTools = {
    card,
    added: added.body,
    agents,
    second: second.body,
  };
}
