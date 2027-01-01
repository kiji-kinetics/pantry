import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  newConversationId,
  type PendingDecisionList,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import {
  parseScreenPairing,
  type ScreenPairing,
} from "@kiji-kinetics/control-api/portal/screen-pairing";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";
import {
  resolveControlSession,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";

import { linesIn, NO_FILTER } from "./agent-action-record-support";
import {
  levelChange,
  openCounterShop,
  piecesAlone,
  readBoard,
  setLevel,
  writeArtifact,
} from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  closeSocket,
  openSocket,
  PUBLIC_ORIGIN,
} from "./hibernatable-socket-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  allowBySpeaking,
  decideOperation,
  discountDraft,
  grantToRoles,
  operate,
  speak,
  undoOperation,
} from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { installHourlySchedule, runDueSchedule } from "./schedule-support";

const LEVEL = "bake_level.set";
const PAIRINGS = "https://localhost/v1/control/shared-screen/pairings";
const DAY_MS = 24 * 60 * 60 * 1_000;

it(
  "pairs a tablet as a shared kitchen screen with no person signed in: each person in the kitchen answers the scheduled baking decisions on it, and nothing else of the shop opens there",
  { timeout: 420_000 },
  kitchenScreenJourney,
);

async function kitchenScreenJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
  const operator = await joinMember(organisationId, "wall-baker", "operator");
  const base = controlBase(organisationId);
  const model = new ChatSteps();
  model.install();
  const capabilities = [
    CAPABILITY_KEYS.bakePropose,
    CAPABILITY_KEYS.commerceDiscountManage,
  ];
  await grantToRoles(owner, capabilities);
  await openCounterShop(organisationId, owner.userId);
  const { products } = await readBoard(organisationId, owner.session);
  const [tapped, said, atTheDesk, late] = products.map(
    (product) => product.inventoryItemId,
  );
  if (
    tapped === undefined ||
    said === undefined ||
    atTheDesk === undefined ||
    late === undefined
  )
    throw new Error("The shop counts less than four products");
  const leveled = [tapped, said, atTheDesk, late];
  for (const inventoryItemId of leveled) {
    const set = await setLevel(
      organisationId,
      owner.session,
      levelChange({
        inventoryItemId,
        productName:
          products.find((each) => each.inventoryItemId === inventoryItemId)
            ?.name ?? "",
        levelPieces: 48,
        piecesPerGroup: 12,
        workflowId: null,
        kitchenLocation: null,
        expectedRevision: null,
      }),
    );
    expect(set.status, JSON.stringify(set.body)).toBe(200);
  }
  const made = await operate(
    fixture,
    owner,
    "discount.create",
    discountDraft("WALL10"),
  );
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  const discountId =
    isRecord(made.body) && isRecord(made.body.outcome)
      ? String(made.body.outcome.discountId)
      : "";
  const levels = async (): Promise<readonly (number | undefined)[]> => {
    const board = await readBoard(organisationId, operator.session);
    return leveled.map(
      (id) =>
        board.levels.find((each) => each.inventoryItemId === id)?.levelPieces,
    );
  };

  const tablet = await openPairing();
  const pair = (person: Member, code: string, name: string) =>
    operate(fixture, person, "kitchen_screen.pair", { code, name });
  expect(
    (await fetchPairing({ origin: "https://elsewhere.example" })).status,
  ).toBe(403);
  expect((await collect(tablet, "x".repeat(43))).status).toBe(401);
  const waiting = await collect(tablet);
  expect(await waiting.json()).toMatchObject({ state: "waiting" });
  for (const person of [operator, viewer])
    expect((await pair(person, tablet.code, "Oven wall")).body).toMatchObject({
      error: "organisation_role_insufficient",
    });
  expect((await pair(owner, "ZZZZZZ", "Oven wall")).body).toMatchObject({
    error: "kitchen_screen_code_unknown",
  });
  const paired = await pair(owner, tablet.code.toLowerCase(), " Oven wall ");
  expect(paired.status, JSON.stringify(paired.body)).toBe(200);
  expect((await pair(owner, tablet.code, "Second")).body).toMatchObject({
    error: "kitchen_screen_code_used",
  });
  const wall = screenSession(await collect(tablet), owner);
  expect((await collect(tablet)).status).toBe(404);
  const screen = { session: wall };

  const session = await send(
    "https://localhost/v1/control/session",
    wall,
    "GET",
  );
  expect(session.body).toMatchObject({
    sharedScreen: true,
    identity: { email: "", displayName: "Oven wall" },
    supportRole: null,
    memberships: [{ organisationId, role: "operator" }],
  });
  const until = sessionEnd(session.body);
  expect(until - Date.now()).toBeGreaterThan(29 * DAY_MS);
  expect(
    await resolveControlSession({
      db: env.DB,
      token: wall.token,
      now: Date.now(),
    }),
  ).toMatchObject({ ok: false });

  const closed = await closedDoors(base, wall, tapped, discountId);
  expect(
    closed.filter(
      ({ status, error }) =>
        status !== 403 || error !== "shared_screen_refused",
    ),
  ).toEqual([]);
  expect(
    (await speak(fixture, screen, "Stop the discount WALL10.")).body,
  ).toMatchObject({ error: "organisation_role_insufficient" });
  const open: Record<string, number> = {};
  for (const path of ["bakes", "commerce/inventory", "commerce/sold-out"])
    open[path] = (await send(`${base}/${path}`, wall, "GET")).status;
  expect(open).toEqual({
    bakes: 200,
    "commerce/inventory": 200,
    "commerce/sold-out": 200,
  });

  const chat = newConversationId();
  await createConversation(owner, chat, fixture.route);
  await model.turn(fixture, owner, chat, "Lower the level to 36.", [
    model.find("bake_level_set"),
    model.call("bake_level_set", { ...piecesAlone(tapped, 36) }),
    model.reply("The card waits for you."),
  ]);
  const own = await cardsOf(base, owner.session);
  expect(own).toHaveLength(1);
  expect(await decisionsOf(base, wall)).toEqual({
    decisions: [],
    elsewhere: 1,
  });
  const ownCard = required(own[0]);
  expect(
    (await decideOperation(fixture, screen, ownCard, "allow")).status,
  ).toBe(404);
  model.add(model.tell("I leave the level."));
  expect(
    (await decideOperation(fixture, owner, ownCard, "refuse")).status,
  ).toBe(200);
  await model.settled(owner, chat);

  await installHourlySchedule(organisationId, owner, {
    name: "bake_check",
    displayName: "Bake check",
    purpose: "Check the counter levels.",
    capabilityIds: capabilities,
    instructionBody: "Check the levels\nPropose a level for each product.",
  });
  const socket = await openSocket(`${base}/decisions/socket`, wall);
  const signals: unknown[] = [];
  socket.addEventListener("message", ({ data }) => signals.push(data));
  model.add(
    model.find("bake_level_set discount_turn_off"),
    ...leveled.map((id) =>
      model.call("bake_level_set", { ...piecesAlone(id, 60) }),
    ),
    model.call("discount_turn_off", { discountId }),
    model.reply("Five changes wait for a person."),
  );
  await runDueSchedule();
  await expect.poll(() => model.left(), { timeout: 60_000 }).toBe(0);
  await expect
    .poll(() => signals.length, { timeout: 30_000 })
    .toBeGreaterThan(0);

  const onTheDesk = await cardsOf(base, owner.session);
  expect(onTheDesk).toHaveLength(5);
  expect(await cardsOf(base, operator.session)).toEqual([]);
  const onTheWall = await decisionsOf(base, wall);
  expect(onTheWall.elsewhere).toBe(1);
  expect(onTheWall.decisions).toMatchObject(
    leveled.map(() => ({ kind: "operation", operation: LEVEL, level: 2 })),
  );
  const cardOf = (inventoryItemId: string): PendingOperation =>
    required(onTheDesk.find(({ subject }) => subject?.id === inventoryItemId));
  const card = cardOf(tapped);
  const offer = required(
    onTheDesk.find(({ operation }) => operation === "discount.turn_off"),
  );
  expect((await decideOperation(fixture, screen, offer, "allow")).status).toBe(
    404,
  );
  const allowed = await decideOperation(fixture, screen, card, "allow");
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  expect(allowed.body).toMatchObject({ undo: true });
  expect(await levels()).toEqual([60, 48, 48, 48]);
  expect(await undoOperation(fixture, admin, card)).toMatchObject({
    status: 409,
    body: { error: "operation_undo_ended" },
  });
  const undone = await undoOperation(fixture, screen, card);
  expect(undone.status, JSON.stringify(undone.body)).toBe(200);
  expect(await levels()).toEqual([48, 48, 48, 48]);

  const spoken = await allowBySpeaking(fixture, screen, cardOf(said));
  expect(spoken.status, JSON.stringify(spoken.body)).toBe(200);
  expect(await levels()).toEqual([48, 60, 48, 48]);
  const byTheOwner = cardOf(atTheDesk);
  expect(
    (await decideOperation(fixture, owner, byTheOwner, "allow")).status,
  ).toBe(200);
  expect(await undoOperation(fixture, screen, byTheOwner)).toMatchObject({
    status: 409,
    body: { error: "operation_undo_ended" },
  });

  await model.turn(fixture, owner, chat, "Who changed the level?", [
    model.find("activity_read"),
    model.call("activity_read", {
      ...NO_FILTER,
      scope: "organisation",
      subjectType: "bake_level",
      limit: 20,
    }),
    model.reply("Here is the list."),
  ]);
  const undoLine = linesIn(model.lastOutput()).find(
    ({ sharedScreen }) => sharedScreen !== null,
  );
  expect(undoLine).toMatchObject({
    by: "page",
    status: "done",
    sharedScreen: "Oven wall",
  });

  const list = await operateRead(model, fixture, owner, chat);
  expect(list).toContain("Oven wall");

  const stored = await organisationDatabase(organisationId)
    .prepare(
      `SELECT state, count(*) AS n FROM operation_decision
        WHERE organisation_id = ? AND decided_screen_id IS NOT NULL
        GROUP BY state`,
    )
    .bind(organisationId)
    .all();
  expect(stored.results).toEqual([{ state: "done", n: 2 }]);

  const screenId =
    isRecord(paired.body) && isRecord(paired.body.outcome)
      ? String(paired.body.outcome.screenId)
      : "";
  expect(
    (await operate(fixture, operator, "kitchen_screen.remove", { screenId }))
      .body,
  ).toMatchObject({ error: "organisation_role_insufficient" });
  const removed = await operate(fixture, admin, "kitchen_screen.remove", {
    screenId,
  });
  expect(removed.status, JSON.stringify(removed.body)).toBe(200);
  const after = await send("https://localhost/v1/control/session", wall, "GET");
  expect(after.status).toBe(401);
  expect((await send(`${base}/bakes`, wall, "GET")).status).toBe(401);
  await closeSocket(socket);

  const second = await openPairing();
  expect((await pair(admin, second.code, "Pass")).status).toBe(200);
  const pass = screenSession(await collect(second), admin);
  const lastCard = cardOf(late);
  expect((await cardsOf(base, pass)).map(({ id }) => id)).toEqual([
    lastCard.id,
  ]);
  const changeGrant = (change: string, ...values: (string | number)[]) =>
    organisationDatabase(organisationId)
      .prepare(
        `UPDATE service_role_grant SET ${change} WHERE organisation_id = ? AND user_id = ?`,
      )
      .bind(...values, organisationId, admin.userId)
      .run();
  await changeGrant("role = 'operator'");
  expect((await decisionsOf(base, pass)).decisions).toEqual([]);
  expect(
    (await decideOperation(fixture, { session: pass }, lastCard, "allow"))
      .status,
  ).not.toBe(200);
  expect(await levels()).toEqual([48, 60, 60, 48]);
  await changeGrant("status = 'revoked', revoked_at = ?", Date.now());
  const pairerLeft = await send(
    "https://localhost/v1/control/session",
    pass,
    "GET",
  );
  expect(pairerLeft).toMatchObject({
    status: 401,
    body: { error: "control_session_revoked" },
  });

  await writeArtifact("kitchen-mode/kitchen-screen.json", {
    session: session.body,
    closed,
    open,
    onTheWall,
    allowed: allowed.body,
    undone: undone.body,
    spoken: { phrase: spoken.phrase, body: spoken.body },
    undoLine,
    decidedOnAScreen: stored.results,
    removed: { body: removed.body, sessionAfter: after.status },
    pairerLeft,
  });
}

function fetchPairing(
  headers: Readonly<Record<string, string>>,
  path = "",
): Promise<Response> {
  return exports.default.fetch(`${PAIRINGS}${path}`, {
    method: "POST",
    headers: { origin: PUBLIC_ORIGIN, ...headers },
  });
}

async function openPairing(): Promise<ScreenPairing> {
  const opened = await fetchPairing({});
  expect(opened.status).toBe(201);
  return required(parseScreenPairing(await opened.json()));
}

function collect(
  { pairingId, secret }: ScreenPairing,
  given: string = secret,
): Promise<Response> {
  return fetchPairing(
    { authorization: `Bearer ${given}` },
    `/${pairingId}/session`,
  );
}

function screenSession(
  response: Response,
  person: Member,
): IssuedControlSession {
  expect(response.status).toBe(200);
  const cookies = new Map(
    response.headers.getSetCookie().map((cookie) => {
      const [pair = ""] = cookie.split(";");
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );
  return {
    ...person.session,
    token: required(cookies.get("pantry_session")),
    csrfToken: required(cookies.get("pantry_csrf")),
  };
}

function sessionEnd(body: unknown): number {
  return isRecord(body) && isRecord(body.session)
    ? Number(body.session.expiresAt)
    : 0;
}

type Door = Readonly<{ door: string; status: number; error: unknown }>;

async function closedDoors(
  base: string,
  wall: IssuedControlSession,
  inventoryItemId: string,
  discountId: string,
): Promise<readonly Door[]> {
  const reads = [
    `${base}/commerce/discounts`,
    `${base}/members`,
    `${base}/chat`,
    `${base}/roster`,
    `${base}/books/open-items`,
    `${base}/commerce/costs`,
    `${base.replace(/organisations\/[^/]+/u, "organisations/org_another")}/bakes`,
    "https://localhost/v1/control/user/preferences/navigation",
  ];
  const changes: readonly (readonly [string, unknown])[] = [
    ["operations/bake_level.set", { input: piecesAlone(inventoryItemId, 24) }],
    ["operations/discount.turn_off", { input: { discountId } }],
    [
      "operations/kitchen_screen.pair",
      { input: { code: "ABCDEF", name: "x" } },
    ],
    ["commerce/graph", {}],
    ["reads/needs_me.read", { input: {} }],
  ];
  const answers: Door[] = [];
  const knock = (
    door: string,
    { status, body }: Awaited<ReturnType<typeof send>>,
  ): void => {
    answers.push({ door, status, error: isRecord(body) ? body.error : null });
  };
  for (const url of reads)
    knock(
      `GET ${new URL(url, "https://localhost").pathname}`,
      await send(url, wall, "GET"),
    );
  for (const [path, body] of changes)
    knock(`POST ${path}`, await send(`${base}/${path}`, wall, "POST", body));
  return answers;
}

async function decisionsOf(
  base: string,
  session: IssuedControlSession,
): Promise<PendingDecisionList> {
  const read = await send(`${base}/decisions`, session, "GET");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return read.body as PendingDecisionList;
}

async function cardsOf(
  base: string,
  session: IssuedControlSession,
): Promise<readonly PendingOperation[]> {
  return (await decisionsOf(base, session)).decisions.filter(isOperation);
}

function isOperation(
  decision: PendingDecisionList["decisions"][number],
): decision is PendingOperation {
  return decision.kind === "operation";
}

async function operateRead(
  model: ChatSteps,
  fixture: Awaited<ReturnType<typeof installMemoryFixture>>,
  owner: Member,
  chat: ReturnType<typeof newConversationId>,
): Promise<string> {
  await model.turn(fixture, owner, chat, "Which kitchen screens do we have?", [
    model.find("kitchen_screens_read"),
    model.call("kitchen_screens_read", {}),
    model.reply("One screen."),
  ]);
  return model.lastOutput();
}

function required<Value>(value: Value | null | undefined): Value {
  if (value === null || value === undefined)
    throw new Error("A value of the journey is missing");
  return value;
}
