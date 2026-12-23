import {
  beginProposalStaging,
  type StageConfigurationDraft,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { readDevice, takesTasks } from "../../store";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { liveDeviceMember } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  pauseDeviceForEmbeddedHarness,
  readDeviceSnapshotsForEmbeddedHarness,
  readDevicesForEmbeddedHarness,
} from "./handlers";
import type { DeviceProposeRequest, DeviceToolServices } from "./services";

/** What Devices gives to one turn: the services of the device tools. */
export function deviceToolServices(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
): DeviceToolServices {
  const tool = withToolContext(turn);
  return {
    readDevices: tool(readDevicesForEmbeddedHarness),
    pauseDevice: tool(pauseDeviceForEmbeddedHarness),
    proposeDevice: proposeDeviceForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
    readDeviceSnapshots: tool(readDeviceSnapshotsForEmbeddedHarness),
  };
}

/**
 * Stages a restriction or a resume of one device, or the limits of a sensor,
 * for a person to confirm on a card. Only a person changes a device.
 */
async function proposeDeviceForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: DeviceProposeRequest,
): Promise<unknown> {
  const member = await liveDeviceMember(
    context.execution.scope.database,
    context.execution.scope.organisationId,
    context.lease,
  );
  if (member === null || !roleMayOperate(member.role))
    throw new ToolRequestError(
      "A change to a device needs a person with the operator role or higher, and the person who asked does not have it now. Nothing changed. Tell the person.",
    );
  const device = await readDevice(
    context.execution.scope.database,
    context.execution.scope.organisationId,
    request.deviceId,
  );
  if (device === null)
    throw new ToolRequestError(
      "That device does not exist. Nothing changed. Call device_read for the list.",
    );
  // The same check as the Devices page: limits are for a confirmed device
  // that only reports.
  if (
    request.action === "set_limits" &&
    (device.enrollment === "pending" ||
      device.enrollment === "revoked" ||
      takesTasks(device))
  )
    throw new ToolRequestError(
      "That device takes no limits: only a confirmed sensor does. Nothing changed. Call device_read for the list.",
    );
  const staging = await beginProposalStaging(context, "device proposal", {
    portalChat: true,
  });
  const named = { deviceId: device.deviceId, deviceName: device.name };
  return stageConfigurationDraft(
    staging,
    {
      family: "device_command",
      command:
        request.action === "set_limits"
          ? { kind: "device_limits", ...named, limits: request.limits }
          : request.action === "restrict"
            ? { kind: "device_restrict", ...named, reason: request.reason }
            : { kind: "device_resume", ...named },
    },
    {},
  );
}
