import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  isDecisionSignal,
  newConversationId,
  parseShopDiscounts,
  type ConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";

import type { OrganisationDO } from "../../src/actors/organisation";
import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  closeSocket,
  controlReadHeaders,
  openSocket,
} from "./hibernatable-socket-support";
import {
  createConversation,
  installMemoryFixture,
  type Member,
} from "./memory-support";
import {
  activityCounts,
  decideOperation,
  discountDraft,
  grantToRoles,
  openDemoShop,
  waitingOperations,
} from "./operation-support";
import { WriteMeter } from "./write-meter";

const QUIET_MS = 4_000;
const TARGET_MS = 3_000;

it(
  "tells each open screen at once when a decision is staged or answered, gives the card only to the person who decides, takes an allowed step back with Undo and tells the chat, and writes nothing for a signal",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const base = controlBase(organisationId);
    const socketPath = `${base}/decisions/socket`;
    await openDemoShop(owner, "merchant_kitchen_mode");
    await grantToRoles(owner, [CAPABILITY_KEYS.commerceDiscountManage]);
    const model = new ChatSteps();
    model.install();
    const chat: ConversationId = newConversationId();
    await createConversation(owner, chat, fixture.route);

    const refused = async (headers: Record<string, string>): Promise<number> =>
      (await exports.default.fetch(socketPath, { headers })).status;
    expect(
      await refused({
        ...controlReadHeaders(owner.session),
        Upgrade: "websocket",
        Origin: "https://elsewhere.example",
      }),
    ).toBe(403);
    expect(await refused(controlReadHeaders(owner.session))).toBe(426);

    const wall = new SignalLog(await openSocket(socketPath, owner.session));
    const desk = new SignalLog(await openSocket(socketPath, admin.session));
    const screens = [wall, desk];
    const heardByBoth = async (): Promise<void> => {
      await Promise.all(screens.map((screen) => screen.next()));
    };

    expect(await waitingOperations(fixture, owner)).toEqual([]);
    await new Promise((done) => setTimeout(done, QUIET_MS));
    expect(screens.map((screen) => screen.heard)).toEqual([0, 0]);

    const stage = async (code: string): Promise<PendingOperation> => {
      await model.turn(fixture, owner, chat, `Make the offer ${code}.`, [
        model.find("discount_create"),
        model.call("discount_create", discountDraft(code)),
        model.reply("The card waits for you."),
      ]);
      await heardByBoth();
      const [card, ...others] = await waitingOperations(fixture, owner);
      if (card === undefined || others.length > 0)
        throw new Error(`${String(others.length + 1)} cards wait`);
      return card;
    };
    const first = await stage("WALL10");
    expect(first).toMatchObject({ operation: "discount.create", level: 2 });
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    expect(await discountStates(owner)).toEqual({});

    const answer = async (
      card: PendingOperation,
      decision: "allow" | "refuse",
    ): Promise<Readonly<{ status: number; body: unknown; ms: number }>> => {
      await quiet(screens);
      model.add(model.tell("I read the end of the card."));
      const sentAt = Date.now();
      const end = await decideOperation(fixture, owner, card, decision);
      await heardByBoth();
      const ms = wall.lastAt - sentAt;
      await model.settled(owner, chat);
      return { ...end, ms };
    };
    const allowed = await answer(first, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect(await discountStates(owner)).toEqual({ WALL10: "active" });

    const second = await stage("WALL20");
    const refusedCard = await answer(second, "refuse");
    expect(refusedCard.status, JSON.stringify(refusedCard.body)).toBe(200);
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect(await discountStates(owner)).toEqual({ WALL10: "active" });

    const undo = (person: Member, card: PendingOperation) =>
      send(
        `${base}/operation-decisions/${card.id}/undo`,
        person.session,
        "POST",
        {},
      );
    expect(allowed.body).toMatchObject({ undo: true });
    const ended = { status: 409, body: { error: "operation_undo_ended" } };
    expect(await undo(admin, first)).toMatchObject(ended);
    expect(await undo(owner, second)).toMatchObject(ended);
    expect(await discountStates(owner)).toEqual({ WALL10: "active" });

    const third = await stage("WALL30");
    await quiet(screens);
    let finishTurn = (): void => undefined;
    const undoSent = new Promise<void>((done) => {
      finishTurn = done;
    });
    const says = model.tell("The offer works.");
    model.add(async (body) => {
      await undoSent;
      return says(body);
    });
    const allowedThird = await decideOperation(fixture, owner, third, "allow");
    expect(allowedThird.body).toMatchObject({ ok: true, undo: true });
    await expect.poll(() => model.left(), { timeout: 60_000 }).toBe(0);
    model.add(model.tell("The offer is off again."));
    const undone = await undo(owner, third);
    finishTurn();
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect(undone.body).toMatchObject({
      ok: true,
      said: { en: "The discount is off." },
    });
    await model.settled(owner, chat);
    expect(model.requests.at(-1)).toContain("took it back with Undo");
    expect(await undo(owner, third)).toEqual(undone);
    expect(await discountStates(owner)).toEqual({
      WALL10: "active",
      WALL30: "off",
    });
    expect(await activityCounts(fixture, "page")).toEqual([
      { operation: "discount.turn_off", status: "done", n: 1 },
    ]);

    const answeredMs = [allowed.ms, refusedCard.ms];
    expect(Math.max(...answeredMs)).toBeLessThan(TARGET_MS);

    const organisation = await requireActiveOrganisationActor<OrganisationDO>({
      env,
      organisationId,
      now: Date.now(),
    });
    await quiet(screens);
    const written = await new WriteMeter({
      commerceMerchantId: "merchant_kitchen_mode",
    }).during(async () => {
      await organisation.signalDecisions({ organisationId });
      await heardByBoth();
    });
    expect(written, "writes of one signal to two screens").toEqual({});

    await writeArtifact("kitchen-mode/decision-signal.json", {
      refusals: { otherSite: 403, noUpgrade: 426 },
      card: first,
      allowed: allowed.body,
      refused: refusedCard.body,
      undone: undone.body,
      signalMs: { answered: answeredMs, target: TARGET_MS },
      writesOfOneSignal: written,
      shop: await discountStates(owner),
    });
    await Promise.all(screens.map((screen) => closeSocket(screen.socket)));

    async function discountStates(
      person: Member,
    ): Promise<Readonly<Record<string, string>>> {
      const read = await send(
        `${base}/commerce/discounts`,
        person.session,
        "GET",
      );
      return Object.fromEntries(
        (parseShopDiscounts(read.body) ?? []).map(({ code, state }) => [
          code ?? "",
          state,
        ]),
      );
    }
  },
);

class SignalLog {
  readonly socket: WebSocket;
  heard = 0;
  lastAt = 0;
  #waiting: (() => void)[] = [];

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      if (!isDecisionSignal(event.data)) return;
      this.heard += 1;
      this.lastAt = Date.now();
      for (const wake of this.#waiting.splice(0)) wake();
    });
  }

  async next(): Promise<void> {
    const deadline = Date.now() + 30_000;
    while (this.heard === 0) {
      if (Date.now() > deadline) throw new Error("No decision signal came");
      await Promise.race([
        new Promise<void>((wake) => this.#waiting.push(wake)),
        new Promise((done) => setTimeout(done, 1_000)),
      ]);
    }
    this.heard = 0;
  }
}

async function quiet(screens: readonly SignalLog[]): Promise<void> {
  await new Promise((done) => setTimeout(done, QUIET_MS));
  for (const screen of screens) screen.heard = 0;
}
