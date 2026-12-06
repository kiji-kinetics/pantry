import type { InventoryStockChange } from "@kiji-kinetics/area-commerce-contract/server/commerce-projection";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type {
  BakeBoardRecords,
  BakeRunRecord,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  listAppliedWorkflows,
  readAppliedWorkflowHead,
} from "../bakery/workflow-revisions";
import { listBakeAuthority } from "./authority";
import type { BakeKitchenPorts, CounterStockChange } from "./commands";
import { bakeParts } from "./parts";
import { handRecordView, listHandRecords } from "./hand-records";
import {
  isRobotLevel,
  listBakeProposals,
  listBakeStockLevels,
  readBakeProposal,
  type BakeProposal,
  type BakeStockLevel,
} from "./records";
import { toBakePieces } from "./rules";
import { bakeRunIdOf, listBakeRuns, readBakeRun } from "./run-records";
import { bakeRunKitchenPorts, bakeRunStub, recipeTimesOf } from "./run-ports";
import { BAKE_CAPABILITY } from "./run-start";

/**
 * The Organisation Actor's side of the bake proposals (Plan 24 S1). Kitchen
 * owns the proposals; the owners give their parts through `bakeParts`: the
 * oven from the Devices records, the counter stock from the commerce
 * projection in the Actor's storage, and the Case with its Slack card.
 */

export function bakeKitchenPorts(
  env: Env,
  scope: OrganisationExecutionScope,
  sql: SqlStorage,
): BakeKitchenPorts {
  const parts = bakeParts.use();
  return {
    findOven: async (kitchenLocation) => {
      const device = await parts.devices.findActiveDeviceWithCapability(
        scope.database,
        scope.organisationId,
        { capabilityId: BAKE_CAPABILITY, locationId: kitchenLocation },
      );
      return device === null
        ? null
        : { deviceId: device.deviceId, name: device.name };
    },
    counterStock: (inventoryItemId) => {
      for (const position of parts.counterStock.readInventoryItemStock(
        sql,
        scope.organisationId,
        inventoryItemId,
      )) {
        const pieces = parts.counterStock.pieceCount(position.available);
        if (pieces !== null)
          return Promise.resolve({ locationId: position.locationId, pieces });
      }
      return Promise.resolve(null);
    },
    announce: (proposal) =>
      parts.notices.announceProposal(env, scope, proposal, Date.now()),
    ...bakeRunKitchenPorts(env, scope),
  };
}

/**
 * The one read of a proposal's bake run: the run's Durable Object gives the
 * engine view and the dispatch records, and the summary row gives the reason
 * that it did not start and the check. Null when the proposal has no run.
 */
export async function readBakeRunOf(
  env: Env,
  scope: OrganisationExecutionScope,
  proposalId: string,
): Promise<BakeRunRecord | null> {
  const db = scope.database;
  const proposal = await readBakeProposal(db, scope.organisationId, proposalId);
  if (proposal === null) return null;
  const summary = await readBakeRun(
    db,
    scope.organisationId,
    bakeRunIdOf(proposalId),
  );
  if (summary === null) return null;
  const live =
    summary.actorId === null
      ? null
      : await bakeRunStub(env, scope, summary.runId)?.read();
  const check = summary.check;
  const base = {
    runId: summary.runId,
    proposalId,
    productName: proposal.productName,
    problem: summary.problem,
    check,
  };
  if (live === null || live === undefined)
    return {
      ...base,
      mode: summary.mode,
      state: summary.state,
      hold: null,
      approval:
        proposal.decision === null ? null : approvalOf(proposal.decision),
      devices: [],
      oven: null,
      startedAt: summary.startedAt,
      endedAt: summary.endedAt,
      dispatches: [],
      unloadRisk: null,
      settlements: [],
      view: null,
      shadow: null,
    };
  return {
    ...live,
    ...base,
    state: summary.state === "checked" ? "checked" : live.state,
  };
}

function approvalOf(
  decision: NonNullable<BakeProposal["decision"]>,
): BakeRunRecord["approval"] {
  return {
    by: decision.by,
    role: decision.role,
    via: decision.via,
    at: decision.at,
  };
}

/** The changes of stock counted in pieces; other units have no bake level. */
export function counterStockChanges(
  changes: readonly InventoryStockChange[],
): readonly CounterStockChange[] {
  const { pieceCount } = bakeParts.use().counterStock;
  const counted: CounterStockChange[] = [];
  for (const change of changes) {
    const afterPieces = pieceCount(change.after);
    if (afterPieces === null) continue;
    counted.push({
      inventoryItemId: change.inventoryItemId,
      locationId: change.locationId,
      beforePieces: change.before === null ? null : pieceCount(change.before),
      afterPieces,
    });
  }
  return counted;
}

/** How far back the board shows the hand bakes: a whole day. */
const HAND_RECORDS_MS = 24 * 60 * 60 * 1000;

/**
 * The bake minutes of each recipe revision that a board named. A revision
 * never changes, so its document is read from R2 one time in an isolate.
 */
const bakeMinutes = new Map<string, number | null>();
const BAKE_MINUTES_LIMIT = 200;

async function bakeMinutesOf(
  env: Pick<Env, "ARCHIVE">,
  organisationId: OrganisationId,
  workflowDigest: string,
): Promise<number | null> {
  const key = `${organisationId}:${workflowDigest}`;
  const known = bakeMinutes.get(key);
  if (known !== undefined) return known;
  let minutes: number | null = null;
  try {
    const times = await recipeTimesOf(env, organisationId, workflowDigest);
    minutes =
      times === null ? null : Math.max(1, Math.round(times.bakeSeconds / 60));
  } catch {
    // The number of pieces does not need the time; the next read tries again.
    return null;
  }
  if (bakeMinutes.size >= BAKE_MINUTES_LIMIT) bakeMinutes.clear();
  bakeMinutes.set(key, minutes);
  return minutes;
}

/** The applied recipe of a level, as the board shows it. */
async function recipeOf(
  env: Pick<Env, "ARCHIVE">,
  scope: OrganisationExecutionScope,
  level: BakeStockLevel,
): Promise<BakeBoardRecords["levels"][number]["recipe"]> {
  if (!isRobotLevel(level)) return null;
  const recipe = await readAppliedWorkflowHead(
    scope.database,
    scope.organisationId,
    level.workflowId,
  );
  return recipe === null
    ? null
    : {
        title: recipe.title,
        revision: recipe.revision,
        bakeMinutes: await bakeMinutesOf(
          env,
          scope.organisationId,
          recipe.digest,
        ),
      };
}

/** What the Bakes page and the agent's read show. */
export async function readBakeBoard(
  env: Pick<Env, "ARCHIVE">,
  scope: OrganisationExecutionScope,
  sql: SqlStorage,
  now: number,
): Promise<BakeBoardRecords> {
  const db = scope.database;
  const organisationId = scope.organisationId;
  const parts = bakeParts.use();
  const [levels, proposals, workflows, gateways, runs, handRecords] =
    await Promise.all([
      listBakeStockLevels(db, organisationId, now),
      listBakeProposals(db, organisationId),
      listAppliedWorkflows(db, organisationId),
      parts.devices.listGateways(db, organisationId),
      listBakeRuns(db, organisationId),
      listHandRecords(db, organisationId, now - HAND_RECORDS_MS),
    ]);
  const products = parts.counterStock.listCountedProducts(sql, organisationId);
  const kitchenLocations = [
    ...new Set(
      gateways
        .filter((gateway) => gateway.state === "active")
        .map((gateway) => gateway.locationId),
    ),
  ].sort();
  const authority = await listBakeAuthority(db, organisationId, [
    ...kitchenLocations,
    ...levels.filter(isRobotLevel).map((level) => level.kitchenLocation),
  ]);
  const recipes = await Promise.all(
    levels.map((level) => recipeOf(env, scope, level)),
  );
  return {
    ok: true,
    readAt: now,
    levels: levels.map((level, index) => {
      const counterPieces =
        products.find(
          (product) => product.inventoryItemId === level.inventoryItemId,
        )?.counterPieces ?? null;
      return {
        ...level,
        dayLevels: level.dayLevels.map((day) => ({ ...day })),
        counterPieces,
        toBakePieces: toBakePieces(level, counterPieces),
        recipe: recipes[index] ?? null,
      };
    }),
    handRecords: handRecords.map(handRecordView),
    proposals: proposals.map((proposal) => ({ ...proposal })),
    runs: runs.map((run) => ({
      runId: run.runId,
      proposalId: run.proposalId,
      mode: run.mode,
      state: run.state,
      problem: run.problem,
      holdCode: run.holdCode,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      goodPieces: run.check?.goodPieces ?? null,
    })),
    products: [...products],
    workflows: workflows.map((workflow) => ({
      workflowId: workflow.workflowId,
      title: workflow.title,
      revision: workflow.revision,
    })),
    kitchenLocations,
    authority: [...authority],
  };
}
