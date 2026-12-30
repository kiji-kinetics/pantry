import {
  DEVICE_CONNECTION_OFFLINE_MS,
  DEVICE_CONNECTION_QUIET_MS,
  type DeviceConnection,
  type DeviceHealth,
  type DeviceReadiness,
} from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { DeviceEnrollmentState } from "@kiji-kinetics/area-devices-contract/server/device-reads";
import type { GatewayPresence } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";

export function gatewayConnection(
  presence: GatewayPresence | null,
  now: number,
): DeviceConnection {
  if (presence === null || presence.lastHeardAt === null)
    return { state: "never_connected" };
  const { lastHeardAt } = presence;
  const silent = now - lastHeardAt;
  if (silent > DEVICE_CONNECTION_OFFLINE_MS)
    return { state: "offline", lastHeardAt };
  if (!presence.socketOpen || silent > DEVICE_CONNECTION_QUIET_MS)
    return { state: "quiet", lastHeardAt };
  return { state: "connected", lastHeardAt };
}

export function deviceConnection(
  gateway: DeviceConnection,
  enrollment: DeviceEnrollmentState,
): DeviceConnection {
  if (enrollment === "revoked") return { state: "closed" };
  switch (gateway.state) {
    case "quiet":
    case "offline":
      return { state: "unknown", lastHeardAt: gateway.lastHeardAt };
    default:
      return gateway;
  }
}

export type { DeviceEnrollmentState } from "@kiji-kinetics/area-devices-contract/server/device-reads";

export type DeviceWorkState =
  | Readonly<{ state: "idle" }>
  | Readonly<{
      state: "reserved" | "running" | "result_unknown";
      taskRef: string;
      runRef: string | null;
      label: string;
    }>;

type DeviceReadinessFacts = Readonly<{
  enrollment: DeviceEnrollmentState;
  connection: DeviceConnection;
  health: DeviceHealth;
  paused: boolean;
  work: DeviceWorkState;
  takesTasks: boolean;
}>;

export function deviceReadiness(facts: DeviceReadinessFacts): DeviceReadiness {
  const { enrollment, connection, health, paused, work } = facts;
  if (work.state === "result_unknown") return blocked("result_unknown");
  if (enrollment === "revoked") return blocked("revoked");
  if (enrollment === "pending") return blocked("pending");
  if (enrollment === "restricted") return blocked("restricted");
  if (connection.state !== "connected") return blocked("connection_lost");
  if (health === "fault") return blocked("fault");
  if (paused) return blocked("paused");
  if (work.state !== "idle")
    return { kind: "busy", taskRef: work.taskRef, runRef: work.runRef };
  return facts.takesTasks ? { kind: "ready" } : { kind: "not_applicable" };
}

function blocked(
  reason: Variant<DeviceReadiness, "blocked">["reason"],
): DeviceReadiness {
  return { kind: "blocked", reason };
}

export function readinessNeedsAttention(readiness: DeviceReadiness): boolean {
  return readiness.kind === "blocked" && readiness.reason !== "revoked";
}
