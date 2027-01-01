import { parseInventory } from "@kiji-kinetics/commerce-contracts";
import { expect, it, type TestContext } from "vitest";

import {
  commerceClient,
  commerceWorkspace,
  drainCommerceFeed,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { joinMember, type Member } from "./memory-support";
import { activityCounts, operate } from "./operation-support";

declare module "vitest" {
  interface TaskMeta {
    commerceSetup?: Record<string, unknown>;
  }
}

it(
  "an owner gives a new shop its example goods with one press, and a second press changes nothing",
  commerceSetupJourney,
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
