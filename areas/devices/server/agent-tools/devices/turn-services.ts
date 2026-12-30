import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  readDeviceSnapshotsForEmbeddedHarness,
  readDevicesForEmbeddedHarness,
} from "./handlers";
import type { DeviceToolServices } from "./services";

/**
 * What Devices gives to one turn: the services of the two device reads. Each
 * change of a device is an operation (`../../operations/`).
 */
export function deviceToolServices(turn: ToolTurnContext): DeviceToolServices {
  const tool = withToolContext(turn);
  return {
    readDevices: tool(readDevicesForEmbeddedHarness),
    readDeviceSnapshots: tool(readDeviceSnapshotsForEmbeddedHarness),
  };
}
