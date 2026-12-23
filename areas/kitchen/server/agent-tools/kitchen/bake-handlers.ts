import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { KitchenOrganisationActor } from "../../actors/organisation-kitchen-rpc";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import {
  liveDeviceMember,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  BakeRequestError,
  type BakeProposeRequest,
  type BakeRunRequest,
  type BakePlanReadRequest,
  type SellOutReadRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { BakeRunPauseCount } from "../../bakes/run";
import { readSellOutBoard } from "../../bakes/sell-outs";
import { readBakePlan } from "../../bakes/plan-commands";
import { mayDecideBakes } from "../../bakes/rules";
import { readShopDayView } from "../../bakes/shop-day";

/**
 * Plan 24 S1: the Bakes page for the Portal chat agent. The read admits the
 * board through the information-flow boundary, as the Devices read does. A
 * proposal goes to the Organisation Actor for the person who asked, so the
 * same role check runs as on the page; the agent has no decision tool.
 */
export function readBakesForEmbeddedHarness(
  context: SessionToolContext,
): Promise<unknown> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "bake_board",
    recordId: "bakes",
    refusal: () =>
      new BakeRequestError(
        "Only a member of this workspace can read its bakes. Nothing was read. Tell the person.",
      ),
    read: async () => {
      const organisation =
        await requireActiveOrganisationActor<KitchenOrganisationActor>({
          env: context.env,
          organisationId: scope.organisationId,
          now: Date.now(),
        });
      const board = await organisation.readBakeBoard({
        organisationId: scope.organisationId,
      });
      if (!board.ok) throw new Error("The bakes are unavailable.");
      const { ok: _ok, ...value } = board.value;
      return value;
    },
  });
}

/**
 * Plan 106: the sell-outs of the Bakes page, through the same boundary as the
 * board. The engine records the person who asked as the reader.
 */
export function readSellOutsForEmbeddedHarness(
  context: SessionToolContext,
  request: SellOutReadRequest,
): Promise<unknown> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "bake_board",
    recordId: "sell-outs",
    refusal: () =>
      new BakeRequestError(
        "Only a member of this workspace can read its sell-outs. Nothing was read. Tell the person.",
      ),
    read: async (member) => {
      const board = await readSellOutBoard({
        env: context.env,
        scope,
        actor: String(member.personId),
        timeZone: request.timeZone,
        days: request.days,
        now: Date.now(),
      });
      if (!board.ok)
        throw new BakeRequestError(
          board.error === "cafe_menu_missing"
            ? "The café has no published menu yet, so it has no sell-outs. Tell the person."
            : board.error === "commerce_not_connected"
              ? "The shop has no commerce connection, so it has no sell-outs. Tell the person."
              : "The sell-outs are unavailable now. Try again.",
        );
      const { ok: _ok, ...value } = board.value;
      return value;
    },
  });
}

/**
 * Plan 110 phase 2: the shop's day, as the Close the day sheet shows it,
 * through the same member boundary as the board. An operator, an admin or the
 * owner reads it, as on the sheet; the engine records the person who asked.
 */
export function readShopDayForEmbeddedHarness(
  context: SessionToolContext,
): Promise<unknown> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "bake_board",
    recordId: "shop-day",
    mayRead: (member) => mayDecideBakes(member.role),
    refusal: () =>
      new BakeRequestError(
        "Only an operator, an admin or the owner reads the shop's day, and the person who asked cannot. Nothing was read. Tell the person.",
      ),
    read: async (member) => {
      const view = await readShopDayView({
        env: context.env,
        scope,
        actor: member.userId,
      });
      if (!view.ok)
        throw new BakeRequestError(`${view.error.message} Nothing was read.`);
      return view.value;
    },
  });
}

/**
 * Plan 106 phase 2: the bake plan of tomorrow, as the Bakes page shows it,
 * through the same member boundary as the sell-outs. The agent gets the
 * suggestions with their English reasons, the deadlines and the results of
 * the accepted steps; the chart data stays on the page.
 */
export function readBakePlanForEmbeddedHarness(
  context: SessionToolContext,
  request: BakePlanReadRequest,
): Promise<unknown> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "bake_board",
    recordId: "bake-plan",
    refusal: () =>
      new BakeRequestError(
        "Only a member of this workspace can read its bake plan. Nothing was read. Tell the person.",
      ),
    read: async (member) => {
      const plan = await readBakePlan({
        env: context.env,
        scope,
        actor: String(member.personId),
        timeZone: request.timeZone,
        now: Date.now(),
      });
      if (!plan.ok)
        throw new BakeRequestError(
          plan.error === "cafe_menu_missing"
            ? "The café has no published menu yet, so it has no bake plan. Tell the person."
            : plan.error === "commerce_not_connected"
              ? "The shop has no commerce connection, so it has no bake plan. Tell the person."
              : "The bake plan is unavailable now. Try again.",
        );
      const { rows, ok: _ok, ...value } = plan.value;
      return {
        ...value,
        rows: rows.map(({ pastDays: _pastDays, ...row }) => row),
      };
    },
  });
}

export async function proposeBakeForEmbeddedHarness(
  context: SessionToolContext,
  request: BakeProposeRequest,
): Promise<unknown> {
  const { env, execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const { scope } = execution;
  if (lease.requestAuthority.kind !== "control")
    throw new BakeRequestError(
      "A person asks for a bake from the Portal chat. Nothing was stored.",
    );
  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    lease,
  );
  if (member === null)
    throw new BakeRequestError(
      "Only a member of this workspace can ask for a bake. Nothing was stored. Tell the person.",
    );
  const organisation =
    await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env,
      organisationId: scope.organisationId,
      now: Date.now(),
    });
  const proposed = await organisation.runBakeCommand({
    organisationId: scope.organisationId,
    command: {
      kind: "propose",
      inventoryItemId: request.inventoryItemId,
      pieces: request.pieces,
      requester: { userId: member.userId, role: member.role },
    },
  });
  await requireSessionExecution(execution, lease);
  if (!proposed.ok)
    throw new BakeRequestError(
      "message" in proposed.error && typeof proposed.error.message === "string"
        ? proposed.error.message
        : "Kiji Pantry could not store the proposal now. Nothing was stored.",
    );
  if (proposed.value.kind !== "proposed")
    throw new Error("A bake proposal returned another outcome.");
  const proposal = proposed.value.proposal;
  return {
    kind: "bake_proposed",
    proposalId: proposal.proposalId,
    state: proposal.state,
    productName: proposal.productName,
    quantityPieces: proposal.quantityPieces,
    mouldGroups: proposal.mouldGroups,
    workflowId: proposal.workflowId,
    workflowRevision: proposal.workflowRevision,
    oven: proposal.oven,
    decision:
      proposal.state === "waiting"
        ? "It waits until the product's active proposal ends. Then an operator, an admin or the owner decides it on the Bakes page or on its Slack card."
        : "An operator, an admin or the owner decides it on the Bakes page or on its Slack card. You cannot approve it.",
  };
}

/** Plan 24 S4: the one read of a bake run, under the bake board's label. */
export function readBakeRunForEmbeddedHarness(
  context: SessionToolContext,
  request: BakeRunRequest,
): Promise<unknown> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "bake_board",
    recordId: `bake_run:${request.proposalId}`,
    refusal: () =>
      new BakeRequestError(
        "Only a member of this workspace can read its bake runs. Nothing was read. Tell the person.",
      ),
    read: async () => {
      const organisation = await requireActiveOrganisationActor({
        env: context.env,
        organisationId: scope.organisationId,
        now: Date.now(),
      });
      const run = await organisation.readBakeRun({
        organisationId: scope.organisationId,
        proposalId: request.proposalId,
      });
      if (!run.ok) throw new Error("The bake run is unavailable.");
      if (run.value === null)
        throw new BakeRequestError(
          "That proposal has no bake run. Call bake_read for the approved proposals.",
        );
      return run.value;
    },
  });
}

/**
 * Plan 24 S4: a pause of a bake run for the person who asked. The
 * Organisation Actor runs the same role check as the Bakes page, and the
 * pause of each cobot is the Devices page's own pause with its receipt.
 */
export async function pauseBakeRunForEmbeddedHarness(
  context: SessionToolContext,
  request: BakeRunRequest,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { env, execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const { scope } = execution;
  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    lease,
  );
  if (member === null)
    throw new BakeRequestError(
      "Only a member of this workspace can pause a bake run. Nothing changed. Tell the person.",
    );
  return {
    kind: "effect",
    label: {
      source: "turn",
      unavailable: "bake run pause information-flow authority unavailable",
    },
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.bakeRunPause,
      integrationAccountId: "platform",
      resourceScope: `bake_run:${request.proposalId}`,
      approvalSatisfied: false,
    },
    action: { operation: "kitchen.bake_run.pause", arguments: request },
    refusal: (decision) => `Bake run pause is not authorized: ${decision}`,
    run: async () => {
      const organisation =
        await requireActiveOrganisationActor<KitchenOrganisationActor>({
          env,
          organisationId: scope.organisationId,
          now: Date.now(),
        });
      const paused = await organisation.runBakeCommand({
        organisationId: scope.organisationId,
        command: {
          kind: "run_action",
          proposalId: request.proposalId,
          action: { kind: "pause" },
          requester: { userId: member.userId, role: member.role, via: "agent" },
        },
      });
      if (!paused.ok)
        throw new BakeRequestError(
          "message" in paused.error && typeof paused.error.message === "string"
            ? `${paused.error.message} Nothing changed. Tell the person; do not retry.`
            : "Kiji Pantry could not pause the run now. Nothing changed.",
        );
      const digest = await digestCanonical({
        sessionId: lease.session.sessionId,
        turnId: lease.turn.turnId,
        operationId,
        proposalId: request.proposalId,
      });
      return {
        receiptId: `bakepause_${digest.replace(/[^0-9a-f]/gu, "").slice(-24)}`,
        result: pauseAnswer(
          paused.value.kind === "run" ? paused.value.pause : null,
        ),
      };
    },
  };
}

/**
 * The answer of a pause in words. The run sends no next task in each case.
 * A cobot gets no pause from the run when Kiji Pantry refuses its pause: the
 * cobot is paused on the Devices page already, or it is not enrolled. The
 * answer counts those cobots, so that the agent sends a person to them. It
 * names no cobot: the names are a read of the bake board, with its own check.
 */
function pauseAnswer(pause: BakeRunPauseCount | null): string {
  const after =
    "A person resumes, settles or stops the run on the Bakes page. Emergency stop stays on the machine.";
  const read =
    "Call bake_run_read: pausedByRun is false for each cobot that did not get the pause.";
  if (pause === null)
    return `The run sends no next task. Kiji Pantry cannot say which cobots got the pause. ${read} Tell the person to check each of them now. ${after}`;
  const without = pause.cobots - pause.pausedByRun;
  if (without === 0)
    return `The run sends no next task, and each of its ${String(pause.cobots)} cobot(s) got a pause. ${after}`;
  return `The run sends no next task. ${String(pause.pausedByRun)} of its ${String(pause.cobots)} cobot(s) got a pause from the run, and ${String(without)} did NOT: Kiji Pantry refused that pause, because the cobot is paused on the Devices page already or is not enrolled. ${read} Tell the person to check each of them now. ${after}`;
}
