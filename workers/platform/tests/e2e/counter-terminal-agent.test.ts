import { expect, it } from "vitest";
import { parseOperationsEnvelope } from "@kiji-kinetics/control-api/portal/terminals";

import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import {
  connectSquareSandbox,
  openRegisterCounter,
  SQUARE_SANDBOX_APPROVING_DEVICE,
} from "./counter-register-support";
import { controlBase, send } from "./device-fleet-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import {
  activityCounts,
  allowWaitingOperation,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const CHANGE = "commerce.counter_terminal.change";

it(
  "keeps card payments active until an admin or owner approves a stop",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(
      organisationId,
      "terminal-staff",
      "operator",
    );
    const { locationId } = await openRegisterCounter(
      "counter_terminal_agent",
      organisationId,
      owner.userId,
    );
    const square = await connectSquareSandbox(organisationId, owner.userId);
    const terminal = {
      pantryLocationId: locationId,
      integrationAccountId: square.integrationAccountId,
      providerLocationId: square.providerLocationId,
      testDeviceId: SQUARE_SANDBOX_APPROVING_DEVICE,
    };
    const counters = async () =>
      parseOperationsEnvelope(
        (
          await send(
            `${controlBase(organisationId)}/commerce/terminal-operations`,
            viewer.session,
            "GET",
          )
        ).body,
      ).operations.counters;
    const journey = installScriptedModel({
      SETTERMINAL: {
        tool: "counter_terminal_sandbox_set",
        args: terminal,
        ask: [CHANGE],
      },
      STOPTERMINAL: {
        tool: "counter_terminal_retire",
        args: { pantryLocationId: locationId },
        ask: [CHANGE],
      },
    });

    expect(
      (await operate(fixture, staff, "counter_terminal.sandbox_set", terminal))
        .body,
    ).toMatchObject({ error: "organisation_role_insufficient" });
    expect(
      (
        await operate(fixture, viewer, "counter_terminal.retire", {
          pantryLocationId: locationId,
        })
      ).body,
    ).toMatchObject({ error: "organisation_role_insufficient" });
    expect(await counters()).toEqual([]);

    const setChat = await scriptedChat(fixture, owner, "SETTERMINAL");
    expect(toolValue(lastScriptedOutput(journey, "SETTERMINAL"))).toMatchObject(
      {
        kind: "operation_staged",
        operation: "counter_terminal.sandbox_set",
        waitsFor: "the person who asked",
      },
    );
    expect(await counters()).toEqual([]);
    const [setCard, ...otherCards] = await waitingOperations(fixture, owner);
    expect(otherCards).toEqual([]);
    expect(setCard).toMatchObject({
      operation: "counter_terminal.sandbox_set",
      level: 2,
      facts: [
        { label: { en: "Counter" }, before: null, written: true },
        {
          label: { en: "Card payments" },
          before: { en: "none" },
          after: { en: "test device of the Square sandbox" },
        },
        {
          label: { en: "Square location" },
          before: null,
          after: "Sandbox café",
          written: true,
        },
        {
          label: { en: "Test device" },
          before: null,
          after: { en: "the payment passes" },
        },
      ],
    });
    if (setCard === undefined) throw new Error("No card for the terminal");
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    expect(
      (await decideOperation(fixture, admin, setCard, "allow")).status,
    ).not.toBe(200);
    expect(await counters()).toEqual([]);
    const set = await allowWaitingOperation(fixture, owner, setChat);
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(await counters()).toMatchObject([
      {
        pantryLocationId: locationId,
        assignment: { targetKind: "sandbox_simulated", revision: 1 },
        blockedReason: null,
      },
    ]);

    const again = await operate(
      fixture,
      owner,
      "counter_terminal.sandbox_set",
      terminal,
    );
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({
      outcome: { targetKind: "sandbox_simulated", revision: 1, changed: false },
    });
    expect(await counters()).toMatchObject([{ assignment: { revision: 1 } }]);

    const request = await operate(fixture, staff, "counter_terminal.retire", {
      pantryLocationId: locationId,
    });
    expect(request.status, JSON.stringify(request.body)).toBe(202);
    const [requestedStop] = await waitingOperations(fixture, owner);
    if (!requestedStop) throw new Error("Missing operator stop request");
    expect(requestedStop).toMatchObject({
      operation: "counter_terminal.retire",
      level: 3,
    });
    expect(await waitingOperations(fixture, staff)).toEqual([]);
    const selfApproval = await decideOperation(
      fixture,
      staff,
      requestedStop,
      "allow",
    );
    expect(selfApproval.status).toBe(404);
    expect(await counters()).toHaveLength(1);
    const refusal = await decideOperation(
      fixture,
      owner,
      requestedStop,
      "refuse",
    );
    expect(refusal.status).toBe(200);
    expect(await counters()).toHaveLength(1);

    const stopChat = await scriptedChat(fixture, admin, "STOPTERMINAL");
    const [stopCard] = await waitingOperations(fixture, admin);
    expect(stopCard).toMatchObject({
      operation: "counter_terminal.retire",
      level: 3,
      facts: [
        { label: { en: "Counter" }, written: true },
        {
          label: { en: "Card payments" },
          before: { en: "test device of the Square sandbox" },
          after: { en: "none" },
        },
      ],
    });
    if (stopCard === undefined) throw new Error("No card for the stop");
    expect(await waitingOperations(fixture, owner)).toMatchObject([
      { operation: "counter_terminal.retire", level: 3 },
    ]);
    expect(await counters()).toHaveLength(1);
    const stopped = await allowWaitingOperation(fixture, admin, stopChat);
    expect(stopped.status, JSON.stringify(stopped.body)).toBe(200);
    expect(await counters()).toEqual([]);

    await scriptedChat(fixture, admin, "STOPTERMINAL");
    expect(lastScriptedOutput(journey, "STOPTERMINAL")).toContain(
      "This counter has no terminal now.",
    );
    for (const person of [owner, admin, staff])
      expect(await waitingOperations(fixture, person)).toEqual([]);

    expect([...journey.offered]).not.toContain("counter_terminal_pair");

    const activity = await activityCounts(fixture, "agent");
    expect(activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          operation: "counter_terminal.sandbox_set",
          status: "done",
          n: 1,
        }),
        expect.objectContaining({
          operation: "counter_terminal.retire",
          status: "done",
          n: 1,
        }),
      ]),
    );
    await writeArtifact("counter-terminals/agent-terminal.json", {
      setCard,
      set: set.body,
      again: again.body,
      requestedStop,
      selfApprovalStatus: selfApproval.status,
      refusalStatus: refusal.status,
      stopCard,
      stopped: stopped.body,
      secondStop: lastScriptedOutput(journey, "STOPTERMINAL"),
      activity,
    });
  },
);
