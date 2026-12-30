import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  readDeviceSnapshotsForEmbeddedHarness,
  readDevicesForEmbeddedHarness,
} from "./handlers";
import type { DeviceToolServices } from "./services";

export function deviceToolServices(turn: ToolTurnContext): DeviceToolServices {
  const tool = withToolContext(turn);
  return {
    readDevices: tool(readDevicesForEmbeddedHarness),
    readDeviceSnapshots: tool(readDeviceSnapshotsForEmbeddedHarness),
  };
}
