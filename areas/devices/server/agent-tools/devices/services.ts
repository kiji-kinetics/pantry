import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

type DeviceReadTool = () => Promise<DeviceToolRead>;

export type DeviceToolRead = Readonly<{
  gateways: readonly Readonly<Record<string, unknown>>[];
  devices: readonly Readonly<Record<string, unknown>>[];
  shopMacs: readonly Readonly<Record<string, unknown>>[];
}>;

type DeviceSnapshotReadTool = () => Promise<
  Readonly<{
    snapshotsEnabled: boolean;
    snapshots: readonly Readonly<Record<string, unknown>>[];
  }>
>;

/** A device request that was refused, in words that the agent can act on. */
export class DeviceRequestError extends ToolRequestError {}

/** What a turn gives to the device tools. */
export type DeviceToolServices = {
  readonly readDevices: DeviceReadTool;
  readonly readDeviceSnapshots: DeviceSnapshotReadTool;
};

export const defineDeviceTool =
  defineToolFamily<DeviceToolServices>()("devices");
