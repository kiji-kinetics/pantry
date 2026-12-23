import { runDeviceCommand } from "../../commands";
import { readDeviceDays } from "../../history";
import { listStoredSnapshots, snapshotsAreEnabled } from "../../snapshots";
import { listDevices } from "../../store";
import { readKitchenDeviceViews } from "../../views";
import { shopMacDevices } from "../../contract/shop-mac-devices";
import { normalizeUntrustedText } from "@kiji-kinetics/agent-tools/context/untrusted-text";
import {
  DeviceRequestError,
  type DevicePauseRequest,
  type DeviceToolRead,
} from "./services";
import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  liveDeviceMember,
  type ToolEffect,
  untrustedDeviceText,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";

/**
 * The Devices page's list for the agent. A device's own words stay in fields
 * that the tool's description marks as untrusted, and they enter the turn only
 * after the information-flow boundary admits them.
 */
export function readDevicesForEmbeddedHarness(
  context: SessionToolContext,
): Promise<DeviceToolRead> {
  const { env, execution } = context;
  const { scope } = execution;
  return readMemberRecord(context, {
    source: "device_fleet",
    recordId: "devices",
    refusal: () =>
      new DeviceRequestError(
        "Only a member of this workspace can read its devices. Nothing was read. Tell the person.",
      ),
    read: async (member) => {
      const now = Date.now();
      const views = await readKitchenDeviceViews(env, scope, {
        mayReadFaultText: roleMayOperate(member.role),
        now,
      });
      // The history is for an operator, as it is on the Devices page.
      const days = roleMayOperate(member.role)
        ? await readDeviceDays(env, scope, { now, views })
        : null;
      const history = new Map(
        (days?.history.devices ?? []).map((entry) => [entry.deviceId, entry]),
      );
      const historyOf = (
        deviceId: string,
      ): Readonly<Record<string, unknown>> => {
        const entry = history.get(deviceId);
        if (entry === undefined) return {};
        const readings = (days?.readings.get(deviceId) ?? []).flatMap(
          (reading) => {
            const values = reading.points.map((point) => point.value);
            const latest = values[values.length - 1];
            return latest === undefined
              ? []
              : [
                  {
                    name: untrustedDeviceText(reading.name),
                    unit: untrustedDeviceText(reading.unit),
                    latest,
                    lowest: Math.min(...values),
                    highest: Math.max(...values),
                  },
                ];
          },
        );
        return {
          last24Hours: entry.spans,
          ...(readings.length === 0 ? {} : { readings }),
        };
      };
      // The views give the limits to an operator only, as the page does.
      const limitsOf = (
        device: (typeof views.devices)[number],
      ): Readonly<Record<string, unknown>> =>
        device.limits === null
          ? {}
          : {
              limits: device.limits.limits.map((limit) => ({
                ...limit,
                measure: untrustedDeviceText(limit.measure),
              })),
              doorOpenMinutes: device.limits.doorOpenMinutes,
              limitsInForce: device.limitsInForce,
            };
      const macs = await shopMacDevices
        .use()
        .readShopMacDevices(env, scope.database, scope.organisationId, {
          mayReadNetwork: false,
          now,
        });
      const value: DeviceToolRead = {
        gateways: views.gateways.map((gateway) => ({
          gatewayId: gateway.deviceId,
          name: untrustedDeviceText(gateway.name),
          enrollment: gateway.enrollment,
          connection: gateway.connection.state,
          needsAttention: gateway.needsAttention,
          ...historyOf(gateway.deviceId),
        })),
        devices: views.devices.map((device) => ({
          deviceId: device.deviceId,
          name: untrustedDeviceText(device.name),
          kind: device.hardware,
          model: untrustedDeviceText(device.model),
          station: device.stationId,
          enrollment: device.enrollment,
          readiness: device.readiness,
          connection: device.connection.state,
          health: device.health,
          faultCode: device.faultCode,
          deviceSaid:
            device.faultText === null
              ? null
              : normalizeUntrustedText(device.faultText, "note").text,
          paused: device.paused,
          pauseConfirmed: device.pauseConfirmed,
          work: device.work,
          needsAttention: device.needsAttention,
          ...historyOf(device.deviceId),
          ...limitsOf(device),
        })),
        // Pantry names each Mac, and the engine ids come from the catalogue, so a
        // row holds no text that the Mac wrote.
        shopMacs: macs.map(({ view, engineChoice }) => ({
          macId: view.deviceId,
          name: view.name,
          enrollment: view.enrollment,
          connection: view.connection.state,
          modelState: view.modelState,
          engine: view.engine,
          engineChoice,
          needsAttention: view.needsAttention,
        })),
      };
      return value;
    },
  });
}

/**
 * When the cameras took a still image, and why. The image itself stays in the
 * Portal, because a picture of staff must not reach a model.
 */
export function readDeviceSnapshotsForEmbeddedHarness(
  context: SessionToolContext,
): Promise<
  Readonly<{
    snapshotsEnabled: boolean;
    snapshots: readonly Readonly<Record<string, unknown>>[];
  }>
> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "device_fleet",
    recordId: "device-snapshots",
    mayRead: (member) => roleMayOperate(member.role),
    refusal: () =>
      new DeviceRequestError(
        "Camera snapshots need a person with the operator role or higher, and the person who asked does not have it now. Nothing was read. Tell the person.",
      ),
    read: async () => {
      const now = Date.now();
      const names = new Map(
        (await listDevices(scope.database, scope.organisationId)).map(
          (device) => [device.deviceId, device.name],
        ),
      );
      return {
        snapshotsEnabled: await snapshotsAreEnabled(
          scope.database,
          scope.organisationId,
        ),
        snapshots: (
          await listStoredSnapshots(
            scope.database,
            scope.organisationId,
            null,
            now,
          )
        ).map((snapshot) => ({
          deviceId: snapshot.deviceId,
          deviceName: names.get(snapshot.deviceId) ?? null,
          reason: snapshot.reason,
          takenAt: snapshot.storedAt ?? snapshot.createdAt,
        })),
      };
    },
  });
}

export async function pauseDeviceForEmbeddedHarness(
  context: SessionToolContext,
  request: DevicePauseRequest,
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
  if (member === null || !roleMayOperate(member.role)) {
    throw new DeviceRequestError(
      "A pause needs a person with the operator role or higher, and the person who asked does not have it now. Nothing changed. Tell the person. Do not ask for a permission or retry.",
    );
  }
  return {
    kind: "effect",
    label: {
      source: "turn",
      unavailable: "device pause information-flow authority unavailable",
    },
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.devicePause,
      integrationAccountId: "platform",
      resourceScope: `device:${request.deviceId}`,
      approvalSatisfied: false,
    },
    action: { operation: "device.pause", arguments: request },
    refusal: (decision) => `Device pause is not authorized: ${decision}`,
    run: async () => {
      const digest = await digestCanonical({
        sessionId: lease.session.sessionId,
        turnId: lease.turn.turnId,
        operationId,
        deviceId: request.deviceId,
      });
      const key = `agent_${digest.replace(/[^0-9a-f]/gu, "").slice(-40)}`;
      const result = await runDeviceCommand({
        env,
        scope,
        subjectId: request.deviceId,
        command: { kind: "pause" },
        actor: { kind: "agent", id: member.userId },
        idempotencyKey: key,
        now: Date.now(),
      });
      if (!result.ok) {
        throw new DeviceRequestError(
          result.code === "device_not_found"
            ? "That device does not exist. Nothing changed. Call device_read for the list."
            : "That device cannot pause now: it is already paused, not confirmed or revoked. Nothing changed. Call device_read to see it.",
        );
      }
      return {
        receiptId: result.receiptId,
        result:
          "Kiji Pantry sends no new work to this device now. Its gateway gets the pause when it is connected: device_read shows pauseConfirmed true after the gateway confirmed it. A person resumes the device. Emergency stop stays on the machine.",
      };
    },
  };
}
