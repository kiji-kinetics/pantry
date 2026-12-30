import type { DeviceReadiness } from "@kiji-kinetics/control-api";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { BakeRunInput } from "@kiji-kinetics/production-simulation/physical";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readBakeAuthority } from "./authority";
import type { BakeProposal } from "./records";
import type { BakeRunError, BakeRunStart } from "./run";
import {
  bakeRunIdOf,
  readBakeRun,
  writeBakeRunNotStarted,
  type BakeRunSummary,
} from "./run-records";
import type { BakeRunDevice } from "./run-lifecycle";

type BakeKitchenDevice = Readonly<{
  deviceId: string;
  gatewayId: string;
  locationId: string;
  sourceKey: string;
  name: string;
  capabilities: readonly string[];
  readiness: DeviceReadiness;
}>;

export type BakeRunLaunchPorts = Readonly<{
  kitchenDevices(location: string): Promise<readonly BakeKitchenDevice[]>;
  recipeTimes(proposal: BakeProposal): Promise<Readonly<{
    bakeSeconds: number;
    unloadGraceSeconds: number | null;
  }> | null>;
  launch(start: BakeRunStart): Promise<Result<null, BakeRunError>>;
}>;

export type BakeRunStartError = Readonly<{ code: string; message: string }>;

const MOVE_CAPABILITY = "move_mould_group";
export const BAKE_CAPABILITY = "bake";
const OVEN_SHELVES = 4;
const MOVE_SECONDS = { load: 38.5, unload: 40 } as const;
const OVEN_TEMPERATURE_C = 180;
const UNLOAD_GRACE_SECONDS = 60;

const bakeText = BAKE_TEXTS.text;

function problem(
  code: string,
  message: string,
): Result<never, BakeRunStartError> {
  return { ok: false, error: { code, message } };
}

const NOT_READY = {
  busy: bakeText("busy with another task"),
  not_applicable: bakeText("not applicable"),
  pending: bakeText("pending"),
  restricted: bakeText("restricted"),
  revoked: bakeText("revoked"),
  fault: bakeText("fault"),
  paused: bakeText("paused"),
  connection_lost: bakeText("connection lost"),
  result_unknown: bakeText("result unknown"),
} as const;

function describe(
  readiness: Exclude<DeviceReadiness, { kind: "ready" }>,
): string {
  return NOT_READY[
    readiness.kind === "blocked" ? readiness.reason : readiness.kind
  ];
}

async function planRun(
  proposal: BakeProposal,
  ports: BakeRunLaunchPorts,
): Promise<
  Result<
    Readonly<{
      input: BakeRunInput;
      devices: readonly BakeRunDevice[];
      unloadGraceSeconds: number;
    }>,
    BakeRunStartError
  >
> {
  if (proposal.mouldGroups > OVEN_SHELVES)
    return problem(
      "bake_run_too_large",
      bakeText(
        "The oven holds {shelves} mould groups, and this proposal has {groups}.",
        { shelves: OVEN_SHELVES, groups: proposal.mouldGroups },
      ),
    );
  const found = await ports.kitchenDevices(proposal.kitchenLocation);
  const cobots = found
    .filter((device) => device.capabilities.includes(MOVE_CAPABILITY))
    .sort(
      (left, right) =>
        left.name.localeCompare(right.name) ||
        left.sourceKey.localeCompare(right.sourceKey),
    )
    .slice(0, 2);
  const oven =
    found.find(
      (device) =>
        device.deviceId === proposal.oven?.deviceId &&
        device.capabilities.includes(BAKE_CAPABILITY),
    ) ?? found.find((device) => device.capabilities.includes(BAKE_CAPABILITY));
  const [first, second] = cobots;
  if (first === undefined || second === undefined)
    return problem(
      "bake_run_cobot_missing",
      bakeText(
        "The run needs two active cobots with the {capability} capability at {location}, and {count} are enrolled. Confirm them on the Devices page.",
        {
          capability: MOVE_CAPABILITY,
          location: proposal.kitchenLocation,
          count: cobots.length,
        },
      ),
    );
  if (oven === undefined)
    return problem(
      "bake_run_oven_missing",
      bakeText(
        "No active oven with the bake capability is enrolled at {location}.",
        { location: proposal.kitchenLocation },
      ),
    );
  for (const device of [first, second, oven])
    if (device.readiness.kind !== "ready")
      return problem(
        "bake_run_device_not_ready",
        bakeText(
          "{device} is not ready: {state}. Check it on the Devices page, then start the run.",
          { device: device.name, state: describe(device.readiness) },
        ),
      );
  const times = await ports.recipeTimes(proposal);
  if (times === null)
    return problem(
      "bake_run_program_missing",
      bakeText("Recipe revision {revision} has no bake step with a time.", {
        revision: proposal.workflowRevision,
      }),
    );
  const devices: BakeRunDevice[] = [
    ...[first, second].map((device) => ({
      ...plain(device),
      role: "cobot" as const,
    })),
    { ...plain(oven), role: "oven" as const },
  ];
  const input: BakeRunInput = {
    runId: bakeRunIdOf(proposal.proposalId),
    recipeRevision: proposal.workflowDigest,
    mouldGroups: Array.from({ length: proposal.mouldGroups }, (_, index) => ({
      mouldGroup: index + 1,
      coldRackShelf: index + 1,
      ovenShelf: index + 1,
      coolingRackShelf: index + 1,
    })),
    oven: {
      programSeconds: times.bakeSeconds,
      temperatureC: OVEN_TEMPERATURE_C,
    },
    cobots: [first.sourceKey, second.sourceKey],
    ovenSource: oven.sourceKey,
    moveSeconds: MOVE_SECONDS,
  };
  return {
    ok: true,
    value: {
      input,
      devices,
      unloadGraceSeconds: times.unloadGraceSeconds ?? UNLOAD_GRACE_SECONDS,
    },
  };
}

function plain(device: BakeKitchenDevice): Omit<BakeRunDevice, "role"> {
  return {
    deviceId: device.deviceId,
    gatewayId: device.gatewayId,
    locationId: device.locationId,
    sourceKey: device.sourceKey,
    name: device.name,
  };
}

export async function startProposalRun(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  proposal: BakeProposal,
  ports: BakeRunLaunchPorts,
  now: number,
): Promise<Result<BakeRunSummary | null, BakeRunStartError>> {
  const runId = bakeRunIdOf(proposal.proposalId);
  const existing = await readBakeRun(db, organisationId, runId);
  if (existing !== null && existing.state !== "not_started")
    return { ok: true, value: existing };
  const decision = proposal.decision;
  if (proposal.state !== "approved" || decision === null)
    return problem(
      "bake_proposal_not_approved",
      bakeText("Only an approved proposal starts a bake run."),
    );
  const mode = await readBakeAuthority(
    db,
    organisationId,
    proposal.kitchenLocation,
  );
  const planned = await planRun(proposal, ports);
  const launched = planned.ok
    ? await ports.launch({
        runId,
        proposalId: proposal.proposalId,
        productName: proposal.productName,
        mode,
        input: planned.value.input,
        devices: planned.value.devices,
        unloadGraceSeconds: planned.value.unloadGraceSeconds,
        approval: {
          by: decision.by,
          role: decision.role,
          via: decision.via,
          at: decision.at,
        },
      })
    : planned;
  if (!launched.ok) {
    await writeBakeRunNotStarted(db, organisationId, {
      runId,
      proposalId: proposal.proposalId,
      mode,
      code: launched.error.code,
      message: launched.error.message,
      now,
    });
    return launched;
  }
  return { ok: true, value: await readBakeRun(db, organisationId, runId) };
}
