import {
  deviceGatewayVersionIsCurrent,
  type DeviceConnection,
  type DeviceStationId,
  type GatewayDeviceView,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";
import { DEVICE_TEXTS } from "@kiji-kinetics/control-api/texts/devices";

import {
  deviceFleetStub,
  type GatewayPresence,
} from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  deviceConnection,
  deviceReadiness,
  gatewayConnection,
  readinessNeedsAttention,
} from "./readiness";
import {
  listDevices,
  listGateways,
  takesTasks,
  type DeviceEventRecord,
  type DeviceRecord,
  type GatewayRecord,
} from "./store";

// Each sentence of a device's activity has its Japanese in `DEVICE_TEXTS`
// (Plan 101). The mark changes no text: it stops the type check for a
// sentence that has no translation.
const deviceText = DEVICE_TEXTS.text;

/** A revoked row stays visible for a week, so that its end can be read. */
const REVOKED_VISIBLE_MS = 7 * 24 * 60 * 60_000;
/** A pending gateway whose code has long ended leaves the list after a day. */
const PENDING_VISIBLE_MS = 24 * 60 * 60_000;

export type KitchenDeviceViews = Readonly<{
  gateways: readonly GatewayDeviceView[];
  devices: readonly KitchenDeviceView[];
  /** The stored rows of the views, for a read that needs a gateway's key. */
  records: Readonly<{
    gateways: readonly GatewayRecord[];
    devices: readonly DeviceRecord[];
  }>;
}>;

/** The gateways and devices of an Organisation, with their live connection. */
export async function readKitchenDeviceViews(
  env: Env,
  scope: OrganisationExecutionScope,
  input: Readonly<{ mayReadFaultText: boolean; now: number }>,
): Promise<KitchenDeviceViews> {
  const { now } = input;
  const db = scope.database;
  const [gateways, devices] = await Promise.all([
    listGateways(db, scope.organisationId),
    listDevices(db, scope.organisationId),
  ]);
  const presence = await readPresence(env, scope, gateways);
  const connections = new Map<string, DeviceConnection>(
    gateways.map((gateway) => [
      gateway.gatewayId,
      connectionOfGateway(
        gateway,
        presence.get(gateway.gatewayId) ?? null,
        now,
      ),
    ]),
  );
  const names = new Map(gateways.map((g) => [g.gatewayId, g.name]));
  return {
    records: { gateways, devices },
    gateways: gateways
      .filter(
        (gateway) =>
          !(
            gateway.state === "revoked" &&
            now - (gateway.revokedAt ?? 0) > REVOKED_VISIBLE_MS
          ) &&
          !(
            gateway.state === "pending" &&
            now - gateway.createdAt > PENDING_VISIBLE_MS
          ),
      )
      .map((gateway) =>
        gatewayView(
          gateway,
          connections.get(gateway.gatewayId) ?? { state: "never_connected" },
          devices.filter(
            (device) =>
              device.gatewayId === gateway.gatewayId &&
              device.enrollment !== "revoked",
          ).length,
        ),
      ),
    devices: devices
      .filter(
        (device) =>
          !(
            device.enrollment === "revoked" &&
            device.work.state !== "result_unknown" &&
            now - (device.revokedAt ?? 0) > REVOKED_VISIBLE_MS
          ),
      )
      .map((device) =>
        kitchenDeviceView(
          device,
          names.get(device.gatewayId) ?? device.gatewayId,
          connections.get(device.gatewayId) ?? { state: "never_connected" },
          input.mayReadFaultText,
        ),
      ),
  };
}

export async function readKitchenDeviceView(
  env: Env,
  scope: OrganisationExecutionScope,
  deviceId: string,
  now: number,
): Promise<KitchenDeviceView | null> {
  const { devices } = await readKitchenDeviceViews(env, scope, {
    mayReadFaultText: true,
    now,
  });
  return devices.find((device) => device.deviceId === deviceId) ?? null;
}

async function readPresence(
  env: Env,
  scope: OrganisationExecutionScope,
  gateways: readonly GatewayRecord[],
): Promise<ReadonlyMap<string, GatewayPresence>> {
  const locations = [
    ...new Set(
      gateways
        .filter((gateway) => gateway.state === "active")
        .map((gateway) => gateway.locationId),
    ),
  ];
  const reads = await Promise.all(
    locations.map(async (locationId) => {
      const stub = deviceFleetStub(env, scope, locationId);
      if (stub === null) return [];
      return (await stub.presence()) as readonly GatewayPresence[];
    }),
  );
  return new Map(reads.flat().map((row) => [row.gatewayId, row]));
}

function connectionOfGateway(
  gateway: GatewayRecord,
  presence: GatewayPresence | null,
  now: number,
): DeviceConnection {
  if (gateway.state === "revoked") return { state: "closed" };
  if (gateway.state === "pending") return { state: "never_connected" };
  return gatewayConnection(
    presence ?? {
      gatewayId: gateway.gatewayId,
      lastHeardAt: gateway.lastHeardAt,
      socketOpen: false,
    },
    now,
  );
}

function gatewayView(
  gateway: GatewayRecord,
  connection: DeviceConnection,
  deviceCount: number,
): GatewayDeviceView {
  const versionIsCurrent =
    gateway.serviceVersion === null ||
    deviceGatewayVersionIsCurrent(gateway.serviceVersion);
  return {
    kind: "gateway",
    deviceId: gateway.gatewayId,
    name: gateway.name,
    connection,
    needsAttention:
      gateway.state === "active" &&
      (connection.state !== "connected" || !versionIsCurrent),
    locationId: gateway.locationId,
    enrollment: gateway.state,
    serviceVersion: gateway.serviceVersion,
    versionIsCurrent,
    deviceCount,
  };
}

function kitchenDeviceView(
  device: DeviceRecord,
  gatewayName: string,
  gateway: DeviceConnection,
  mayReadFaultText: boolean,
): KitchenDeviceView {
  const connection = deviceConnection(gateway, device.enrollment);
  const readiness = deviceReadiness({
    enrollment: device.enrollment,
    connection,
    health: device.health,
    paused: device.paused,
    work: device.work,
    takesTasks: takesTasks(device),
  });
  return {
    kind: "kitchen_device",
    deviceId: device.deviceId,
    name: device.name,
    connection,
    needsAttention: readinessNeedsAttention(readiness),
    hardware: device.hardware,
    gatewayId: device.gatewayId,
    gatewayName,
    stationId: device.stationId as DeviceStationId | null,
    model: device.model,
    serial: device.serial,
    firmwareVersion: device.firmwareVersion,
    capabilities: [...device.capabilities],
    revision: device.revision,
    enrollment: device.enrollment,
    restrictReason: device.restrictReason,
    health: device.health,
    faultCode: device.faultCode,
    faultText: mayReadFaultText ? device.faultText : null,
    paused: device.paused,
    pauseConfirmed: device.pauseConfirmed,
    work: device.work,
    readiness,
    // A limit names a measure in the gateway's words, as a reading does.
    limits: mayReadFaultText ? device.limits : null,
    limitsInForce: device.limitsInForce,
  };
}

/** The sentence for one event. A device's own words stay in quotation marks. */
export function describeDeviceEvent(event: DeviceEventRecord): string {
  const who =
    event.actorKind === "person"
      ? deviceText("a person")
      : event.actorKind === "agent"
        ? deviceText("an agent")
        : event.actorKind === "gateway"
          ? deviceText("the gateway")
          : deviceText("Kiji Pantry");
  const detail = (key: string): string =>
    typeof event.detail[key] === "string" ? event.detail[key] : "";
  switch (event.kind) {
    case "gateway_enrollment_started":
      return deviceText("Enrollment started by {who}.", { who });
    case "gateway_enrolled":
      return deviceText("The gateway enrolled with its one-time code.");
    case "device_found":
      return deviceText("The gateway found this device.");
    case "capabilities_changed":
      return deviceText(
        "The gateway reported new capabilities. A new revision started.",
      );
    case "confirmed":
      return deviceText("Confirmed by {who}.", { who });
    case "renamed":
      return deviceText("Renamed to {name} by {who}.", {
        name: detail("name"),
        who,
      });
    case "moved":
      return deviceText("Moved by {who}.", { who });
    case "restricted":
      return deviceText("Restricted by {who}. Reason: {reason}.", {
        who,
        reason: detail("reason"),
      });
    case "restriction_lifted":
      return deviceText("Restriction lifted by {who}.", { who });
    case "pause_requested":
      return deviceText("Pause requested by {who}. New work stopped.", { who });
    case "resumed":
      return deviceText("Resumed by {who}.", { who });
    case "result_checked":
      return deviceText("Task result checked by {who}.", { who });
    case "revoked":
      return deviceText("Access revoked by {who}.", { who });
    case "limits_changed":
      return event.actorKind === "gateway"
        ? deviceText("The gateway reported the limits of its own file.")
        : deviceText("Limits changed by {who}.", { who });
    case "gateway_done":
      return deviceText("The gateway confirmed the request.");
    case "gateway_refused":
      return deviceText("The gateway refused the request.");
    case "task_reserved":
      return deviceText("Task reserved: {label}.", { label: detail("label") });
    case "snapshot_requested":
      return detail("reason") === "fault"
        ? deviceText("A fault at this station asked for a snapshot.")
        : deviceText("Snapshot requested by {who}.", { who });
    case "snapshot_stored":
      return deviceText(
        "The camera sent a snapshot. It is deleted after seven days.",
      );
    case "connection_connected":
      return deviceText("The gateway connected.");
    case "connection_quiet":
      return deviceText("The gateway went quiet.");
    case "connection_offline":
      return deviceText("The gateway went offline.");
    case "health_ok":
      return deviceText("The device reports no fault.");
    case "health_warning":
      return deviceText(
        'The device reports a warning. It said: "{faultText}"',
        { faultText: detail("faultText") },
      );
    case "health_fault":
      return deviceText(
        'The device reports fault {faultCode}. It said: "{faultText}"',
        { faultCode: detail("faultCode"), faultText: detail("faultText") },
      );
    case "health_not_reported":
      return deviceText("The device stopped reporting its health.");
    default:
      return deviceText("A change was recorded.");
  }
}
