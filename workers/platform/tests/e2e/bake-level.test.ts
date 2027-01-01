import { http } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import {
  chatDirect,
  chatThrough,
  day,
  lastOutput,
  levelChange,
  openCounterShop,
  piecesAlone,
  productOf,
  readBoard,
  replyToModel,
  setLevel,
  writeArtifact,
  type DayEvent,
  type Journey,
  type JourneyLevel,
  type Script,
} from "./bake-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  allowWaitingOperation,
  undoOperation,
  waitingOperations,
} from "./operation-support";

const TRAY = 12;
const LEVEL = 48;
const OPERATION = "bake_level.set";

const COUNTER_DAY: Readonly<{
  openingStock: number;
  events: readonly DayEvent[];
}> = {
  openingStock: LEVEL,
  events: [
    { at: "08:00", kind: "sale", quantity: 42 },
    { at: "08:30", kind: "checkpoint", name: "low" },
  ],
};

it(
  "sets a counter stock level from the page and through the chat agent, with the product and the pieces alone, and keeps each other part of the level",
  { timeout: 300_000 },
  bakeLevelJourney,
);

async function bakeLevelJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, reviewer: admin, viewer } = fixture;
  const operator = await joinMember(organisationId, "level-baker", "operator");
  const journey: Journey = {
    outputs: {},
    offered: new Set(),
    inventoryItemId: "",
    proposalId: "",
  };
  const scripts: Record<string, Script> = {};
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, () => scripts),
    ),
  );
  const shop = await openCounterShop(
    organisationId,
    owner.userId,
    null,
    COUNTER_DAY,
  );
  const opening = await readBoard(organisationId, operator.session);
  const { inventoryItemId } = productOf(opening);
  const other = opening.products.find(
    (product) => product.inventoryItemId !== inventoryItemId,
  );
  if (other === undefined) throw new Error("The shop counts one product");
  const level = async () =>
    (await readBoard(organisationId, operator.session)).levels.find(
      (each) => each.inventoryItemId === inventoryItemId,
    );
  const whole: JourneyLevel = {
    inventoryItemId,
    productName: day.product.name,
    levelPieces: LEVEL,
    piecesPerGroup: TRAY,
    workflowId: null,
    kitchenLocation: null,
    expectedRevision: null,
    decideByMinute: -480,
    limitPieces: 60,
  };

  for (const person of [operator, viewer])
    expect(
      (await setLevel(organisationId, person.session, levelChange(whole))).body,
    ).toMatchObject({ error: "organisation_role_insufficient" });
  expect(opening.access).toMatchObject({ mayEditLevels: false });
  expect(await level()).toBeUndefined();

  const noParts = await setLevel(
    organisationId,
    owner.session,
    piecesAlone(inventoryItemId, LEVEL),
  );
  expect(noParts.status).toBe(422);
  expect(noParts.body).toMatchObject({
    error: "bake_level_parts_missing",
    words: { en: expect.stringMatching(/A new level needs/u), ja: /\S/u },
    detail: { missing: ["productName", "piecesPerGroup", "baker"] },
  });

  const set = await setLevel(organisationId, owner.session, levelChange(whole));
  expect(set.status, JSON.stringify(set.body)).toBe(200);
  expect(set.body).toMatchObject({
    outcome: {
      baseLevelPieces: LEVEL,
      revision: 1,
      changed: true,
      replaced: null,
    },
    said: { en: `The counter level is ${String(LEVEL)} pieces now.` },
  });
  const first = await level();
  expect(first).toMatchObject({
    levelPieces: LEVEL,
    piecesPerGroup: TRAY,
    workflowId: null,
    decideByMinute: -480,
    limitPieces: 60,
    revision: 1,
  });
  const again = await setLevel(organisationId, owner.session, {
    ...levelChange(whole),
    expectedRevision: 1,
  });
  expect(again.body).toMatchObject({
    outcome: { revision: 1, changed: false, replaced: null },
  });

  const refusals = {
    belowOneTray: await setLevel(
      organisationId,
      owner.session,
      piecesAlone(inventoryItemId, TRAY / 2),
    ),
    aboveTheLimit: await setLevel(
      organisationId,
      owner.session,
      piecesAlone(inventoryItemId, 72),
    ),
    olderPage: await setLevel(organisationId, owner.session, {
      ...levelChange({ ...whole, levelPieces: 24 }),
      expectedRevision: 7,
    }),
    secondNewLevel: await setLevel(
      organisationId,
      admin.session,
      levelChange({ ...whole, levelPieces: 24 }),
    ),
  };
  expect(
    Object.fromEntries(
      Object.entries(refusals).map(([name, { status, body }]) => [
        name,
        [status, isRecord(body) ? body.error : null],
      ]),
    ),
  ).toEqual({
    belowOneTray: [422, "bake_level_tray_too_large"],
    aboveTheLimit: [422, "bake_level_limit_too_low"],
    olderPage: [409, "bake_level_stale"],
    secondNewLevel: [409, "bake_level_stale"],
  });
  expect(await level()).toEqual(first);

  scripts.LOWERLEVEL = {
    tool: "bake_level_set",
    args: () => piecesAlone(inventoryItemId, 36),
    ask: ["kitchen.bake.propose"],
  };
  await chatThrough(fixture, admin, "GETREADY");
  const lower = await chatThrough(fixture, admin, "LOWERLEVEL");
  expect(lastOutput(journey, "LOWERLEVEL")).toContain("operation_staged");
  expect(await level()).toEqual(first);
  const [card] = await waitingOperations(fixture, admin);
  expect(card).toMatchObject({
    operation: OPERATION,
    level: 2,
    subject: { type: "bake_level", id: inventoryItemId },
  });
  expect(card?.facts).toMatchObject([
    { label: { en: "Product" } },
    {
      label: { en: "Counter level" },
      before: { en: "48 pieces" },
      after: { en: "36 pieces" },
    },
  ]);
  expect(card?.facts).toHaveLength(2);
  expect(await waitingOperations(fixture, operator)).toEqual([]);
  await shop.runUntil("low");
  expect(await level()).toMatchObject({ counterPieces: 6 });
  const lowered = await allowWaitingOperation(fixture, admin, lower);
  expect(lowered.status, JSON.stringify(lowered.body)).toBe(200);
  expect(lowered.body).toMatchObject({
    outcome: { baseLevelPieces: 36, revision: 2, changed: true },
    undo: true,
  });
  expect(await level()).toMatchObject({
    levelPieces: 36,
    piecesPerGroup: TRAY,
    workflowId: null,
    kitchenLocation: null,
    decideByMinute: -480,
    limitPieces: 60,
    revision: 2,
  });
  expect(await level()).toMatchObject({ counterPieces: 6, toBakePieces: 36 });
  if (card === undefined) throw new Error("The level had no card");
  const putBack = await undoOperation(fixture, admin, card);
  expect(putBack.status, JSON.stringify(putBack.body)).toBe(200);
  expect(putBack.body).toMatchObject({
    ok: true,
    said: { en: `The counter level is ${String(LEVEL)} pieces now.` },
  });
  expect(await undoOperation(fixture, admin, card)).toEqual(putBack);
  const restored = await level();
  expect(restored).toMatchObject({
    levelPieces: LEVEL,
    piecesPerGroup: TRAY,
    workflowId: null,
    kitchenLocation: null,
    decideByMinute: -480,
    limitPieces: 60,
    revision: 3,
    counterPieces: 6,
    toBakePieces: 48,
  });
  const lowerAgain = await setLevel(
    organisationId,
    admin.session,
    piecesAlone(inventoryItemId, 36),
  );
  expect(lowerAgain.body).toMatchObject({ outcome: { revision: 4 } });

  scripts.NOLIMIT = {
    tool: "bake_level_set",
    args: () => ({
      ...piecesAlone(inventoryItemId, 36),
      limit: { pieces: null },
    }),
  };
  const unlimited = await chatDirect(fixture, admin, "NOLIMIT");
  const [limitCard] = await waitingOperations(fixture, admin);
  expect(limitCard?.facts.at(-1)).toMatchObject({
    label: { en: "Most pieces in one day" },
    before: { en: "60 pieces" },
    after: null,
  });
  const noLimit = await allowWaitingOperation(fixture, admin, unlimited);
  expect(noLimit.status).toBe(200);
  expect(noLimit.body).toMatchObject({
    undo: true,
    outcome: {
      revision: 5,
      replaced: {
        levelPieces: 36,
        piecesPerGroup: TRAY,
        baker: null,
        decideByMinute: -480,
        limitPieces: 60,
      },
    },
  });
  expect(await level()).toMatchObject({
    levelPieces: 36,
    decideByMinute: -480,
    limitPieces: null,
    revision: 5,
  });
  const byOwner = await setLevel(
    organisationId,
    owner.session,
    piecesAlone(inventoryItemId, 24),
  );
  expect(byOwner.body).toMatchObject({ outcome: { revision: 6 } });
  const kept = await level();
  if (limitCard === undefined) throw new Error("The limit had no card");
  const tooLate = await undoOperation(fixture, admin, limitCard);
  expect(tooLate).toMatchObject({
    status: 409,
    body: {
      error: "bake_level_stale",
      words: { en: expect.stringMatching(/Someone changed this level/u) },
    },
  });
  expect(await level()).toEqual(kept);

  scripts.NEWLEVEL = {
    tool: "bake_level_set",
    args: () => piecesAlone(other.inventoryItemId, 24),
  };
  await chatDirect(fixture, admin, "NEWLEVEL");
  const refusedWords = lastOutput(journey, "NEWLEVEL");
  expect(refusedWords).toContain("A new level needs the name of the product");
  expect(refusedWords).toContain("productName");
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(
    (await readBoard(organisationId, operator.session)).levels,
  ).toHaveLength(1);

  const lines = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };
  expect(lines).toEqual({
    page: [
      { operation: OPERATION, status: "done", n: 5 },
      { operation: OPERATION, status: "failed", n: 6 },
    ],
    agent: [
      { operation: OPERATION, status: "done", n: 2 },
      { operation: OPERATION, status: "failed", n: 1 },
    ],
  });

  await writeArtifact("operations/bake-level.json", {
    levels: {
      page: first,
      afterTheAgentLowered: lowered.body,
      afterUndo: { answer: putBack.body, level: restored },
      undoAfterALaterChange: tooLate.body,
      onTheBakesPage: await level(),
    },
    refusals: {
      roles: "organisation_role_insufficient",
      noParts: noParts.body,
      ...Object.fromEntries(
        Object.entries(refusals).map(([name, { body }]) => [name, body]),
      ),
      agentNewLevel: refusedWords,
    },
    cards: { lower: card, noLimit: limitCard },
    lines,
  });
}
