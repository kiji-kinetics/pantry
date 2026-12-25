// The counter stock level of a fresh product (Plan 200 wave 3) on the
// production Worker and Commerce. An operator and a viewer read the Bakes page
// and cannot set a level. The owner sets a level on the page with a deadline
// and a limit, and the same values again write nothing. A level with no parts,
// a tray above the level, a level above the limit and a page that read an
// older level are refused in words. The Portal chat agent changes the level
// with the product and the pieces alone: the change waits on a card for the
// admin who asked, and each other part of the level stays. It removes the
// limit and keeps the deadline. A new level without its parts gets the words
// that name them. Only the model answers from a script. The artifact is
// `output/operations/bake-level.json`.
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
  waitingOperations,
} from "./operation-support";

const TRAY = 12;
const LEVEL = 48;
const OPERATION = "bake_level.set";

/** One sale takes the counter from 48 pieces to 6. */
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
  /** The level of the financier, as an operator reads it on the Bakes page. */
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
    // 16:00 on the day before, and at most 60 pieces in one day.
    decideByMinute: -480,
    limitPieces: 60,
  };

  // 1. An operator and a viewer read the page and cannot set a level.
  for (const person of [operator, viewer])
    expect(
      (await setLevel(organisationId, person.session, levelChange(whole))).body,
    ).toMatchObject({ error: "organisation_role_insufficient" });
  expect(opening.access).toMatchObject({ mayEditLevels: false });
  expect(await level()).toBeUndefined();

  // 2. The product and the pieces alone do not make a new level: the refusal
  //    names each part that is missing, in both languages.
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

  // 3. The owner sets the level on the page. The same values again write
  //    nothing.
  const set = await setLevel(organisationId, owner.session, levelChange(whole));
  expect(set.status, JSON.stringify(set.body)).toBe(200);
  expect(set.body).toMatchObject({
    outcome: { baseLevelPieces: LEVEL, revision: 1, changed: true },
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
    outcome: { revision: 1, changed: false },
  });

  // 4. A level below one tray, a level above the limit, a page that read an
  //    older level and a second "new" level are refused. Nothing changes.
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

  // 5. The admin asks the agent for 36 pieces. The agent has no right yet: it
  //    asks once. It then names the product and the pieces alone. Nothing
  //    changes before the card, an operator gets no card, and the card shows
  //    the two values only.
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
  expect(card).toMatchObject({ operation: OPERATION, level: 2 });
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
  const lowered = await allowWaitingOperation(fixture, admin, lower);
  expect(lowered.status, JSON.stringify(lowered.body)).toBe(200);
  expect(lowered.body).toMatchObject({
    outcome: { baseLevelPieces: 36, revision: 2, changed: true },
  });
  // Each other part of the level is as the owner set it.
  expect(await level()).toMatchObject({
    levelPieces: 36,
    piecesPerGroup: TRAY,
    workflowId: null,
    kitchenLocation: null,
    decideByMinute: -480,
    limitPieces: 60,
    revision: 2,
  });
  // The page asks for whole trays up to the new level: 6 on the counter.
  await shop.runUntil("low");
  expect(await level()).toMatchObject({ counterPieces: 6, toBakePieces: 36 });

  // 6. The agent removes the limit. The card shows that part, and the
  //    deadline and the pieces stay.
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
  expect((await allowWaitingOperation(fixture, admin, unlimited)).status).toBe(
    200,
  );
  expect(await level()).toMatchObject({
    levelPieces: 36,
    decideByMinute: -480,
    limitPieces: null,
    revision: 3,
  });

  // 7. The agent asks for the level of a product that has none, with the
  //    pieces alone. It gets the words that name the missing parts, and no
  //    card waits.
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

  // 8. Each change has one line, and a refused step says that nothing
  //    changed. A refused role leaves no line.
  const lines = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };
  expect(lines).toEqual({
    page: [
      { operation: OPERATION, status: "done", n: 2 },
      { operation: OPERATION, status: "failed", n: 5 },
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
