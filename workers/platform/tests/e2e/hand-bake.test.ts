// Plan 24, hand bakes: a shop with no gateway, no oven and no cobot. An admin
// sets a level that names no kitchen, a sale lowers the counter stock, and a
// person records the bake, corrects it and undoes it through the Portal's
// routes. The real commerce engine holds the stock; the Organisation Actor
// runs each command. The only fault is a connection to Commerce that loses
// answers after Commerce made the change. The model is a fake that only
// answers.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import {
  calculateBakeryPlanVsActuals,
  parseCostsOverview,
  parseHandBakeAnswer,
  type BakeHandRecordView,
  type HandBakeInput,
} from "@kiji-kinetics/kitchen-control-api";
import {
  confirmOperatorConfigurationDraft,
  readOperatorDraft,
} from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import { previewCode } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  applyFinancierWorkflow,
  chatDirect,
  chatThrough,
  day,
  decide,
  lastOutput,
  levelOf,
  loseCommerceAnswers,
  onlyProposal,
  openCounterShop,
  productOf,
  levelChange,
  putLevel,
  readBoard,
  reconcileFeed,
  replyToModel,
  setLevel,
  toolValue,
  writeArtifact,
  type Artifact,
  type DayEvent,
  type Journey,
  type Script,
} from "./bake-support";
import { required } from "./cafe-order-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { allowWaitingOperation } from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";

const TRAY = 12;
const LEVEL = 48;

/** The day of a shop with a hand level of 48. */
const HAND_DAY: Readonly<{
  openingStock: number;
  events: readonly DayEvent[];
}> = {
  openingStock: LEVEL,
  events: [
    { at: "08:00", kind: "sale", quantity: 42 },
    { at: "08:30", kind: "checkpoint", name: "low" },
    { at: "10:00", kind: "sale", quantity: 10 },
    { at: "10:30", kind: "checkpoint", name: "sold" },
    { at: "11:00", kind: "restock", quantity: 20 },
    { at: "11:30", kind: "checkpoint", name: "restocked" },
    { at: "12:00", kind: "sale", quantity: 6 },
    { at: "12:30", kind: "checkpoint", name: "robot_fall" },
  ],
};

it(
  "a person bakes with no robot: one record raises the stock once through a lost answer, a correction and an undo move it exactly, the waste follows, and a viewer, a stale count, sold pieces and an open proposal are refused",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { organisationId, author, viewer } = fixture;
    const operator = await joinMember(organisationId, "baker", "operator");
    const shop = await openCounterShop(
      organisationId,
      author.userId,
      null,
      HAND_DAY,
    );
    const stock = (): Promise<number> => counterStock(shop.merchantId);
    const board = () => readBoard(organisationId, operator.session);
    const hand = (
      person: Member,
      recordId: string,
      input: HandBakeInput,
    ): ReturnType<typeof send> =>
      act(organisationId, person.session, recordId, input);
    const recordOf = async (recordId: string): Promise<BakeHandRecordView> => {
      const record = (await board()).handRecords.find(
        (item) => item.recordId === recordId,
      );
      if (record === undefined) throw new Error("No such hand record");
      return record;
    };
    const artifact: Artifact = { day: HAND_DAY };

    // 1. The shop has no gateway, so it has no kitchen. An admin sets a hand
    //    level. A level with a workflow and no kitchen is not a level.
    const opening = await board();
    expect(opening.kitchenLocations).toEqual([]);
    const { inventoryItemId } = productOf(opening);
    const half = await setLevel(organisationId, author.session, {
      ...levelChange(handLevel(inventoryItemId)),
      baker: {
        kind: "robots",
        workflowId: day.level.workflowId,
        kitchenLocation: null,
      },
    });
    expect(half.status).toBe(422);
    const set = await putLevel(
      organisationId,
      author.session,
      handLevel(inventoryItemId),
    );
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect((await board()).levels[0]).toMatchObject({
      workflowId: null,
      kitchenLocation: null,
      counterPieces: LEVEL,
      toBakePieces: 0,
      recipe: null,
    });

    // 2. A sale takes the stock far below the level. The board asks for whole
    //    trays, and no proposal opens: a person reads the number. An agent or
    //    a person cannot propose a robot bake of it.
    await shop.runUntil("low");
    const low = await board();
    expect(low.levels[0]).toMatchObject({
      counterPieces: 6,
      toBakePieces: 48,
    });
    expect(low.proposals).toEqual([]);
    const robotBake = await fixture.organisation.runBakeCommand({
      organisationId,
      command: {
        kind: "propose",
        inventoryItemId,
        pieces: null,
        requester: { userId: operator.userId, role: "operator" },
      },
    });
    expect(robotBake).toMatchObject({
      ok: false,
      error: { code: "bake_level_by_hand" },
    });

    // 3. A viewer reads the number and is refused the record, with the reason.
    const viewerBoard = await readBoard(organisationId, viewer.session);
    expect(viewerBoard.levels[0]?.toBakePieces).toBe(48);
    expect(viewerBoard.access.mayDecide).toBe(false);
    const first = handRecordId();
    const baked: HandBakeInput = {
      action: "record",
      inventoryItemId,
      plannedPieces: 48,
      goodPieces: 48,
    };
    const byViewer = await hand(viewer, first, baked);
    expect(byViewer.status, JSON.stringify(byViewer.body)).toBe(403);
    expect(byViewer.body).toMatchObject({
      error: "bake_role_insufficient",
      message: expect.stringContaining("operator"),
    });
    // The command checks the role itself, for a caller that is not the page.
    expect(
      await fixture.organisation.runBakeCommand({
        organisationId,
        command: {
          kind: "hand_record",
          recordId: first,
          inventoryItemId,
          productName: null,
          plannedPieces: 48,
          goodPieces: 48,
          person: { userId: viewer.userId, role: "viewer" },
        },
      }),
    ).toMatchObject({ ok: false, error: { code: "bake_role_insufficient" } });
    expect((await board()).handRecords).toEqual([]);
    expect(await stock()).toBe(6);

    // 4. An operator records 48. Commerce makes the change, and its answer is
    //    lost. Nobody knows, so the record is not "recorded". The same request
    //    again gives ONE increase. A second bake waits until then.
    const restore = await loseCommerceAnswers(fixture.organisation);
    const lost = await hand(operator, first, baked);
    expect(lost.status, JSON.stringify(lost.body)).toBe(409);
    expect(lost.body).toMatchObject({ error: "bake_stock_unavailable" });
    expect(restore.lost()).toBe(1);
    await restore.restore();
    expect(await stock()).toBe(54);
    expect(await recordOf(first)).toMatchObject({
      state: "recording",
      goodPieces: 0,
      targetPieces: 48,
      revision: 1,
    });
    const second = await hand(operator, handRecordId(), baked);
    expect(second.body).toMatchObject({ error: "bake_hand_record_unsettled" });
    const again = await hand(operator, first, baked);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(parseHandBakeAnswer(again.body)).toMatchObject({
      state: "recorded",
      goodPieces: 48,
      plannedPieces: 48,
      recordedBy: operator.userId,
      recordedRole: "operator",
      stockReceiptId: expect.any(String),
    });
    expect((await hand(operator, first, baked)).body).toMatchObject({
      changed: false,
    });
    expect(await stock()).toBe(54);
    expect(await changesOf(shop.merchantId, first)).toEqual([
      { kind: "increase", pieces: 48 },
    ]);
    await reconcileFeed();
    expect((await board()).levels[0]).toMatchObject({
      counterPieces: 54,
      toBakePieces: 0,
    });
    expect((await board()).proposals).toEqual([]);
    expect(await wasted(organisationId, author.session)).toEqual([0, 0]);

    // 5. Two pieces broke. The correction lowers the stock by 2, and Plan vs
    //    actuals shows 2 wasted of 48 made, in both windows.
    const corrected = await hand(operator, first, {
      action: "correct",
      revision: 1,
      goodPieces: 46,
    });
    expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
    expect(parseHandBakeAnswer(corrected.body)).toMatchObject({
      state: "recorded",
      goodPieces: 46,
      plannedPieces: 48,
      revision: 2,
    });
    expect(await stock()).toBe(52);
    expect(await wasted(organisationId, author.session)).toEqual([2, 2]);
    expect(await produced(organisationId, author.session)).toBe(48);

    // The same correction again changes nothing. A correction from a page
    // that read the first revision is refused, and it changes nothing.
    expect(
      (
        await hand(operator, first, {
          action: "correct",
          revision: 1,
          goodPieces: 46,
        })
      ).body,
    ).toMatchObject({ changed: false });
    const stale = await hand(author, first, {
      action: "correct",
      revision: 1,
      goodPieces: 40,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: "bake_hand_record_stale" });
    const staleUndo = await hand(author, first, {
      action: "undo",
      revision: 1,
    });
    expect(staleUndo.body).toMatchObject({ error: "bake_hand_record_stale" });
    expect(await recordOf(first)).toMatchObject({
      goodPieces: 46,
      revision: 2,
    });
    expect(await stock()).toBe(52);
    for (const input of [
      { action: "correct", revision: 2, goodPieces: 40 },
      { action: "undo", revision: 2 },
    ] as const)
      expect((await hand(viewer, first, input)).body).toMatchObject({
        error: "bake_role_insufficient",
      });
    expect(await stock()).toBe(52);

    // 6. Ten pieces sell. A count that takes them back is refused with the
    //    reason: the record keeps its count and the stock does not change.
    await shop.runUntil("sold");
    expect(await stock()).toBe(42);
    const sold = await hand(operator, first, {
      action: "correct",
      revision: 2,
      goodPieces: 1,
    });
    expect(sold.status).toBe(409);
    expect(sold.body).toMatchObject({
      error: "bake_stock_refused",
      message: expect.stringMatching(
        /are sold\. The bake keeps its count of 46/u,
      ),
    });
    const kept = await recordOf(first);
    expect(kept).toMatchObject({ state: "recorded", goodPieces: 46 });
    expect(await stock()).toBe(42);
    const soldUndo = await hand(operator, first, {
      action: "undo",
      revision: kept.revision,
    });
    expect(soldUndo.body).toMatchObject({ error: "bake_stock_refused" });
    const stillThere = await recordOf(first);
    expect(stillThere).toMatchObject({ state: "recorded", goodPieces: 46 });
    expect(await stock()).toBe(42);
    expect(await wasted(organisationId, author.session)).toEqual([2, 2]);

    // 7. The counter has the pieces again. The undo takes 46 out and removes
    //    the waste, also when its answer is lost. A second undo changes
    //    nothing.
    await shop.runUntil("restocked");
    expect(await stock()).toBe(62);
    const faultOnUndo = await loseCommerceAnswers(fixture.organisation);
    const undo: HandBakeInput = {
      action: "undo",
      revision: stillThere.revision,
    };
    expect((await hand(operator, first, undo)).body).toMatchObject({
      error: "bake_stock_unavailable",
    });
    await faultOnUndo.restore();
    expect((await recordOf(first)).state).toBe("undoing");
    const undone = await hand(operator, first, undo);
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect(parseHandBakeAnswer(undone.body)).toMatchObject({
      state: "undone",
      goodPieces: 0,
      undone: { by: operator.userId },
    });
    expect(await stock()).toBe(16);
    expect(await wasted(organisationId, author.session)).toEqual([0, 0]);
    const undoneAgain = await hand(operator, first, undo);
    expect(undoneAgain.body).toMatchObject({ ok: true, changed: false });
    expect(await stock()).toBe(16);
    expect(
      (
        await hand(operator, first, {
          action: "correct",
          revision: stillThere.revision + 1,
          goodPieces: 5,
        })
      ).body,
    ).toMatchObject({ error: "bake_hand_record_ended" });
    expect(await changesOf(shop.merchantId, first)).toEqual([
      { kind: "increase", pieces: 48 },
      { kind: "decrease", pieces: 2 },
      { kind: "decrease", pieces: 46 },
    ]);

    // 8. The product gets a robot level. A fall opens a proposal, and then a
    //    hand bake is refused: decide the proposal first. After a rejection a
    //    person may bake it by hand.
    await applyFinancierWorkflow(organisationId, author.session);
    await reconcileFeed();
    const robot = await putLevel(organisationId, author.session, {
      ...levelOf(inventoryItemId),
      expectedRevision: 1,
    });
    expect(robot.status, JSON.stringify(robot.body)).toBe(200);
    await shop.runUntil("robot_fall");
    const proposal = await onlyProposal(organisationId, author.session);
    expect(proposal.state).toBe("open");
    expect((await board()).levels[0]).toMatchObject({
      workflowId: day.level.workflowId,
      counterPieces: 10,
      toBakePieces: day.level.piecesPerGroup,
      recipe: { title: "Financier", bakeMinutes: 15 },
    });
    const robotHand = handRecordId();
    const oneTray: HandBakeInput = {
      action: "record",
      inventoryItemId,
      plannedPieces: 8,
      goodPieces: 8,
    };
    const blocked = await hand(operator, robotHand, oneTray);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ error: "bake_proposal_active" });
    expect(await stock()).toBe(10);
    expect(
      (
        await decide(organisationId, author.session, proposal, {
          decision: "reject",
          reason: "A person bakes it now.",
        })
      ).status,
    ).toBe(200);
    expect((await hand(operator, robotHand, oneTray)).status).toBe(200);
    expect(await stock()).toBe(18);

    // 9. Another tablet has not read that bake yet, and a person presses Baked
    //    there. It is the same bake: the stock rises one time. Two presses at
    //    the same time are one bake too. A minute later it is another bake.
    const fromTablet = await hand(author, handRecordId(), oneTray);
    expect(fromTablet.status).toBe(409);
    expect(fromTablet.body).toMatchObject({
      error: "bake_hand_record_recent",
      message: expect.stringMatching(/8 .* less than a minute ago/u),
    });
    expect(await stock()).toBe(18);
    await agePress(organisationId, robotHand);
    const presses = await Promise.all([
      hand(operator, handRecordId(), oneTray),
      hand(author, handRecordId(), oneTray),
    ]);
    expect(presses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await stock()).toBe(26);
    // A late count of the old bake keeps no new bake away.
    for (const record of (await board()).handRecords)
      if (record.state === "recorded")
        await agePress(organisationId, record.recordId);
    const late = await hand(operator, robotHand, {
      action: "correct",
      revision: 1,
      goodPieces: 7,
    });
    expect(late.status, JSON.stringify(late.body)).toBe(200);
    expect(await stock()).toBe(25);
    expect((await hand(operator, handRecordId(), oneTray)).status).toBe(200);
    expect(await stock()).toBe(33);

    const final = await board();
    expect(
      final.handRecords.map(({ recordId, state }) => ({ recordId, state })),
    ).toEqual(
      expect.arrayContaining([
        { recordId: first, state: "undone" },
        { recordId: robotHand, state: "recorded" },
      ]),
    );
    Object.assign(artifact, {
      handRecords: final.handRecords,
      stockChanges: await changesOf(shop.merchantId, first),
      refusals: {
        viewer: byViewer.body,
        lostAnswer: lost.body,
        stale: stale.body,
        sold: sold.body,
        soldUndo: soldUndo.body,
        openProposal: blocked.body,
        otherTablet: fromTablet.body,
      },
    });
    await writeArtifact("plan-24/hand-bake.json", artifact);
  },
);

it(
  "the Portal chat agent reads the hand bakes and proposes a hand level and a record; the person who asked confirms on the card, the stock rises once, and a viewer cannot",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { organisationId, author, reviewer, viewer } = fixture;
    const journey: Journey = {
      outputs: {},
      offered: new Set(),
      inventoryItemId: "",
      proposalId: "",
    };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        replyToModel.bind(null, journey, scripts.bind(null, journey)),
      ),
    );
    const shop = await openCounterShop(
      organisationId,
      author.userId,
      null,
      HAND_DAY,
    );
    const stock = (): Promise<number> => counterStock(shop.merchantId);
    journey.inventoryItemId = productOf(
      await readBoard(organisationId, author.session),
    ).inventoryItemId;

    // 1. The agent asks for a hand level, which the admin who asked confirms
    //    on its card.
    const levelChat = await chatThrough(fixture, reviewer, "HANDLEVEL");
    expect((await readBoard(organisationId, reviewer.session)).levels).toEqual(
      [],
    );
    expect(
      (await allowWaitingOperation(fixture, reviewer, levelChat)).status,
    ).toBe(200);
    await shop.runUntil("low");
    expect(
      (await readBoard(organisationId, reviewer.session)).levels[0],
    ).toMatchObject({ workflowId: null, toBakePieces: 48 });

    // 2. The agent reads the number that the page shows.
    await chatThrough(fixture, reviewer, "READHAND");
    const read = toolValue(lastOutput(journey, "READHAND"));
    expect(read).toMatchObject({
      levels: [{ toBakePieces: 48, counterPieces: 6 }],
      handRecords: [],
    });

    // 3. The agent proposes the record. Nothing changes before the card. The
    //    card names the product of the level and both counts.
    const chat = await chatDirect(fixture, reviewer, "BAKED");
    const draft = await onlyDraft(fixture, reviewer, chat);
    expect(draft).toMatchObject({
      state: "pending",
      actionLabel: "Record bake",
      staffMayConfirm: true,
      summary: `Record a bake of 48 ${day.product.name}: 46 good, 2 wasted.`,
    });
    expect(await stock()).toBe(6);

    // 4. Another viewer cannot confirm it, and neither can the person who
    //    asked, once their role is viewer. The stock does not change.
    const byViewer = await draftAction(fixture, viewer, chat, draft, "confirm");
    expect(byViewer.status).toBe(404);
    await setRole(organisationId, reviewer, "viewer");
    const demoted = await draftAction(
      fixture,
      reviewer,
      chat,
      draft,
      "confirm",
    );
    expect(demoted.status).toBe(404);
    expect(await stock()).toBe(6);
    expect(
      (await readBoard(organisationId, reviewer.session)).handRecords,
    ).toEqual([]);

    // 5. As an operator the person confirms. The answer of Commerce is lost:
    //    the card does not say that nothing changed, and the next press gives
    //    ONE increase. A third press changes nothing.
    await setRole(organisationId, reviewer, "operator");
    const fault = await loseCommerceAnswers(fixture.organisation);
    const lost = await draftAction(fixture, reviewer, chat, draft, "confirm");
    expect(lost.status).toBe(409);
    expect(await lost.json()).toMatchObject({
      error: "bake_stock_unavailable",
    });
    await fault.restore();
    expect(await stock()).toBe(52);
    const confirmed = await draftAction(
      fixture,
      reviewer,
      chat,
      draft,
      "confirm",
    );
    expect(confirmed.status, await confirmed.clone().text()).toBe(200);
    expect(await confirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });
    expect(await stock()).toBe(52);
    await draftAction(fixture, reviewer, chat, draft, "confirm");
    expect(await stock()).toBe(52);
    const records = (await readBoard(organisationId, reviewer.session))
      .handRecords;
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      state: "recorded",
      plannedPieces: 48,
      goodPieces: 46,
      recordedBy: reviewer.userId,
      recordedRole: "operator",
    });
    expect(
      await changesOf(shop.merchantId, records[0]?.recordId ?? ""),
    ).toEqual([{ kind: "increase", pieces: 46 }]);

    // 6. A confirmation that does not come from the Portal, such as a reply
    //    in Slack, has the same check of the role that the person has now.
    await setRole(organisationId, reviewer, "admin");
    const again = await chatDirect(fixture, reviewer, "BAKEDAGAIN");
    const second = await onlyDraft(fixture, reviewer, again);
    const stored = await readOperatorDraft(
      fixtureDatabase(),
      organisationId,
      second.draftId,
    );
    if (stored === null) throw new Error("No stored draft");
    expect(
      await confirmOperatorConfigurationDraft({
        db: fixtureDatabase(),
        env,
        organisationId,
        draftId: second.draftId,
        actorUserId: reviewer.userId,
        actorRole: "viewer",
        previewCode: previewCode(stored.commandDigest),
        now: Date.now(),
      }),
    ).toEqual({ ok: false, error: { code: "bake_role_insufficient" } });
    expect(await stock()).toBe(52);
    for (const name of journey.offered)
      expect(name).not.toMatch(/bake_hand.*(correct|undo|confirm)/u);

    await writeArtifact("plan-24/hand-bake-agent.json", {
      card: draft,
      read,
      records,
      offeredTools: [...journey.offered].sort(),
    });
  },
);

function handLevel(inventoryItemId: string) {
  return {
    inventoryItemId,
    productName: day.product.name,
    levelPieces: LEVEL,
    piecesPerGroup: TRAY,
    workflowId: null,
    kitchenLocation: null,
    expectedRevision: null,
  } as const;
}

function handRecordId(): string {
  return `hand_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

/** Makes a press 61 seconds older, as if the person waited a minute. */
async function agePress(
  organisationId: string,
  recordId: string,
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      `UPDATE bake_hand_record SET recorded_at = recorded_at - 61000,
              changed_at = changed_at - 61000
        WHERE organisation_id = ? AND record_id = ?`,
    )
    .bind(organisationId, recordId)
    .run();
}

function act(
  organisationId: string,
  session: IssuedControlSession,
  recordId: string,
  input: HandBakeInput,
) {
  return send(
    `${controlBase(organisationId)}/bakes/hand-records/${recordId}`,
    session,
    "POST",
    input,
  );
}

/** The stock that Commerce can sell from the counter now. */
async function counterStock(merchantId: string): Promise<number> {
  const snapshot = await required(
    providerClient().readStockSnapshot(merchantId),
  );
  const position = snapshot.commerce.resources.inventoryPositions.find(
    (candidate) => candidate.id === day.product.positionId,
  );
  if (position?.balance.kind !== "accounted")
    throw new Error("No counted financier position");
  return position.balance.available.amount;
}

/** Each change that Commerce made for one hand record, in order. */
async function changesOf(merchantId: string, recordId: string) {
  const snapshot = await required(
    providerClient().readStockSnapshot(merchantId),
  );
  return snapshot.movements
    .filter((movement) => movement.idempotencyKey.includes(recordId))
    .sort((left, right) =>
      left.idempotencyKey.localeCompare(right.idempotencyKey),
    )
    .map((movement) => ({
      kind: movement.change.kind,
      pieces: movement.change.quantity.amount,
    }));
}

async function planVsActuals(
  organisationId: string,
  session: IssuedControlSession,
  windowDays: 7 | 30,
) {
  const read = await send(
    `${controlBase(organisationId)}/commerce/costs`,
    session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body).slice(0, 400)).toBe(200);
  const row = calculateBakeryPlanVsActuals({
    overview: parseCostsOverview(read.body),
    windowDays,
  }).products.find((product) => product.productId === day.product.productId);
  if (row === undefined) throw new Error("No financier in Plan vs actuals");
  return row;
}

/** The wasted units of the financier in both windows of Plan vs actuals. */
async function wasted(
  organisationId: string,
  session: IssuedControlSession,
): Promise<readonly number[]> {
  const rows = [
    await planVsActuals(organisationId, session, 7),
    await planVsActuals(organisationId, session, 30),
  ];
  return rows.map((row) => row.stockedUnitsWasted);
}

async function produced(
  organisationId: string,
  session: IssuedControlSession,
): Promise<number> {
  return (await planVsActuals(organisationId, session, 7)).stockedUnitsProduced;
}

async function setRole(
  organisationId: string,
  person: Member,
  role: "admin" | "operator" | "viewer",
): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, organisationId, person.userId)
    .run();
}

function scripts(journey: Journey): Readonly<Record<string, Script>> {
  const ask = ["kitchen.bake.propose"];
  const bake = {
    tool: "bake_hand_record_propose",
    args: () => ({
      inventoryItemId: journey.inventoryItemId,
      plannedPieces: 48,
      goodPieces: 46,
    }),
    ask,
  };
  return {
    HANDLEVEL: {
      tool: "bake_level_set",
      args: () => ({
        ...levelChange(handLevel(journey.inventoryItemId)),
        expectedRevision: null,
      }),
      ask,
    },
    READHAND: {
      tool: "bake_read",
      args: () => ({}),
      ask: ["kitchen.bake.read"],
    },
    BAKED: bake,
    BAKEDAGAIN: bake,
  };
}
