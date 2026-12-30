import { deviceCommands } from "@kiji-kinetics/area-devices-contract/server/device-commands";
import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readWorkflowDocument } from "../bakery/workflow-revisions";
import { timedStepOf } from "./oven-time";
import type { BakeKitchenPorts, BakeRunAction } from "./commands";
import { changeCounterStock } from "./counter-stock";
import { bakeParts } from "./parts";
import type {
  BakeRunDevicePorts,
  BakeRunError,
  BakeRunNotices,
  BakeRunPauseCount,
  BakeRunRunRecord,
  BakeRunStart,
  RunActor,
} from "./run";
import type { BakeRunLaunchPorts } from "./run-start";
import type { BakeRunDevice } from "./run-lifecycle";

const NOT_DEPLOYED: Result<never, BakeRunError> = {
  ok: false,
  error: {
    code: "bake_run_missing",
    message: BAKE_TEXTS.text("Bake runs are not available in this deployment."),
  },
};

export interface BakeRunRpc extends Rpc.DurableObjectBranded {
  start(
    input: Readonly<{ organisationId: string; start: BakeRunStart }>,
  ): Promise<Result<null, BakeRunError>>;
  control(
    input: Readonly<{ action: BakeRunAction; actor: RunActor }>,
  ): Promise<Result<BakeRunPauseCount, BakeRunError>>;
  read(): Promise<BakeRunRunRecord | null>;
}

export function bakeRunStub(
  env: Env,
  scope: OrganisationExecutionScope,
  runId: string,
): DurableObjectStub<BakeRunRpc> | null {
  const namespace = env.BAKE_RUN;
  if (namespace === undefined) return null;
  const { placement } = scope;
  const placed =
    placement.kind === "residency"
      ? namespace.jurisdiction(placement.residencyJurisdiction)
      : namespace;
  return placed.get(
    placed.idFromName(`bake_run:${scope.organisationId}:${runId}`),
    { locationHint: placement.locationHint },
  );
}

function fleetOf(
  env: Env,
  scope: OrganisationExecutionScope,
  device: BakeRunDevice,
) {
  const stub = deviceFleetStub(env, scope, device.locationId);
  if (stub === null) throw new Error("The device fleet is not bound.");
  return stub;
}

export function bakeRunDevicePorts(
  env: Env,
  scope: OrganisationExecutionScope,
): BakeRunDevicePorts {
  const devices = bakeParts.use().devices;
  const command = (
    device: BakeRunDevice,
    kind: "pause" | "resume" | "settle",
    actor: Readonly<{ kind: "person" | "agent"; id: string }>,
  ) =>
    deviceCommands
      .use()
      .runDeviceCommand({
        env,
        scope,
        subjectId: device.deviceId,
        command: { kind },
        actor,
        idempotencyKey: null,
        now: Date.now(),
      })
      .then((result) => result.ok);
  return {
    reserve: async (device, input) =>
      (
        await devices.reserveDeviceWork(env, scope, {
          deviceId: device.deviceId,
          ...input,
          now: Date.now(),
        })
      ).ok,
    dispatch: async (device, input) => {
      const result = await fleetOf(env, scope, device).dispatchCobotTask({
        gatewayId: device.gatewayId,
        deviceId: device.deviceId,
        runActorId: input.runActorId,
        message: input.message,
        approval: input.approval,
      });
      if (result.state === "unsent" || result.state === "refused")
        return result.state;
      return result.replayed ? "known" : "sent";
    },
    readClocks: (device) =>
      fleetOf(env, scope, device).readCobotClocks(device.gatewayId),
    watch: (runActorId, devices) =>
      perFleet(env, scope, devices, (fleet, at) =>
        fleet.watchCobotRun(runActorId, at),
      ),
    unwatch: (runActorId, devices) =>
      perFleet(env, scope, devices, (fleet) =>
        fleet.unwatchCobotRun(runActorId),
      ),
    pause: (device, actor) => command(device, "pause", actor),
    resume: (device, actor) => command(device, "resume", actor),
    settle: (device, actor) => command(device, "settle", actor),
    stop: (device, requestId) =>
      fleetOf(env, scope, device).sendToGateway(device.gatewayId, {
        type: "stop",
        requestId: `${requestId}:${device.deviceId}`,
        sourceKey: device.sourceKey,
      }),
    release: async (device, taskRef) => {
      await devices.changeDeviceWork(env, scope, {
        deviceId: device.deviceId,
        taskRef,
        to: "idle",
        now: Date.now(),
      });
    },
  };
}

export function bakeRunNotices(
  env: Env,
  scope: OrganisationExecutionScope,
): BakeRunNotices {
  const notices = bakeParts.use().notices;
  return {
    card: (record, revision) =>
      notices.announceRun(env, scope, record, revision, Date.now()),
    overBake: (record, risk) =>
      notices.tellOverBake(env, scope, record, risk, Date.now()),
  };
}

async function perFleet(
  env: Env,
  scope: OrganisationExecutionScope,
  devices: readonly BakeRunDevice[],
  call: (
    fleet: ReturnType<typeof fleetOf>,
    devices: readonly Readonly<{ gatewayId: string; sourceKey: string }>[],
  ) => Promise<void> | void,
): Promise<void> {
  const byLocation = new Map<string, BakeRunDevice[]>();
  for (const device of devices)
    byLocation.set(device.locationId, [
      ...(byLocation.get(device.locationId) ?? []),
      device,
    ]);
  for (const located of byLocation.values()) {
    const [first] = located;
    if (first === undefined) continue;
    await call(
      fleetOf(env, scope, first),
      located.map(({ gatewayId, sourceKey }) => ({ gatewayId, sourceKey })),
    );
  }
}

function bakeRunLaunchPorts(
  env: Env,
  scope: OrganisationExecutionScope,
): BakeRunLaunchPorts {
  return {
    kitchenDevices: async (location) => {
      const now = Date.now();
      const db = scope.database;
      const devices = bakeParts.use().devices;
      const [gateways, records, views] = await Promise.all([
        devices.listGateways(db, scope.organisationId),
        devices.listDevices(db, scope.organisationId),
        devices.readKitchenDeviceViews(env, scope, {
          mayReadFaultText: false,
          now,
        }),
      ]);
      const located = new Map(
        gateways
          .filter(
            (gateway) =>
              gateway.state === "active" && gateway.locationId === location,
          )
          .map((gateway) => [gateway.gatewayId, gateway.locationId]),
      );
      return records.flatMap((record) => {
        const locationId = located.get(record.gatewayId);
        const view = views.devices.find(
          (device) => device.deviceId === record.deviceId,
        );
        if (
          locationId === undefined ||
          view === undefined ||
          record.enrollment !== "active"
        )
          return [];
        return [
          {
            deviceId: record.deviceId,
            gatewayId: record.gatewayId,
            locationId,
            sourceKey: record.sourceKey,
            name: record.name,
            capabilities: record.capabilities.map(
              (capability) => capability.id,
            ),
            readiness: view.readiness,
          },
        ];
      });
    },
    recipeTimes: (proposal) =>
      recipeTimesOf(env, scope.organisationId, proposal.workflowDigest),
    launch: async (start) => {
      const stub = bakeRunStub(env, scope, start.runId);
      if (stub === null) return NOT_DEPLOYED;
      return stub.start({ organisationId: scope.organisationId, start });
    },
  };
}

export async function recipeTimesOf(
  env: Pick<Env, "ARCHIVE">,
  organisationId: OrganisationId,
  workflowDigest: string,
): Promise<Readonly<{
  bakeSeconds: number;
  unloadGraceSeconds: number | null;
}> | null> {
  const document = await readWorkflowDocument(
    env,
    organisationId,
    workflowDigest,
  );
  const seconds = (id: string): number | null => {
    const timed = document === null ? null : timedStepOf(document, id);
    return timed === null
      ? null
      : Math.max(1, Math.round(timed.duration / 1_000_000));
  };
  const bakeSeconds = seconds("bake");
  return bakeSeconds === null
    ? null
    : { bakeSeconds, unloadGraceSeconds: seconds("examine-bake") };
}

export function bakeRunKitchenPorts(
  env: Env,
  scope: OrganisationExecutionScope,
): Pick<BakeKitchenPorts, "launchRun" | "controlRun" | "changeCounterStock"> {
  return {
    launchRun: bakeRunLaunchPorts(env, scope),
    controlRun: async (runId, action, actor) => {
      const stub = bakeRunStub(env, scope, runId);
      if (stub === null) return NOT_DEPLOYED;
      return stub.control({ action, actor });
    },
    changeCounterStock: (change) => changeCounterStock(env, scope, change),
  };
}
