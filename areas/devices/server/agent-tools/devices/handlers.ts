import { readDeviceDays } from "../../history";
import { listStoredSnapshots, snapshotsAreEnabled } from "../../snapshots";
import { listDevices } from "../../store";
import { readKitchenDeviceViews } from "../../views";
import { shopMacDevices } from "../../contract/shop-mac-devices";
import { normalizeUntrustedText } from "@kiji-kinetics/agent-tools/context/untrusted-text";
import { DeviceRequestError, type DeviceToolRead } from "./services";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { untrustedDeviceText } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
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
          serial:
            device.serial === null ? null : untrustedDeviceText(device.serial),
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
