import {
  DEVICE_COMMAND_OPERATIONS,
  parseDeviceActivity,
  parseDeviceAlertSetting,
  parseDeviceGatewayStart,
  parseDeviceHistory,
  parseDeviceList,
  parseDeviceSnapshotList,
  type DeviceActivity,
  type DeviceAlertSetting,
  type DeviceCommandName,
  type DeviceGatewayStart,
  type DeviceHistory,
  type DeviceList,
  type DeviceSnapshotList,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  ControlApiError,
  controlAnswer,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

/**
 * The Devices page's calls to the Platform. A read for `useLatestRead` and a
 * write for `useMutation` fail with an error. The other writes give their
 * outcome as a value. Each change is an operation (FND-12), except the start
 * of a gateway enrollment, whose answer holds a one-time code.
 */

export async function readDevices(
  organisationId: string,
  signal: AbortSignal,
): Promise<DeviceList> {
  const list = parseDeviceList(
    await controlRead(controlPath(organisationId, "devices"), signal),
  );
  if (list === null) throw new Error("The devices answer is not valid.");
  return list;
}

/** A command for one device or gateway, such as `rename`. It fails when refused. */
export async function sendDeviceCommand(
  organisationId: string,
  subjectId: string,
  command: DeviceCommandName,
  body: Readonly<Record<string, unknown>> = {},
  idempotencyKey: string = crypto.randomUUID(),
): Promise<void> {
  await requestOperation(
    organisationId,
    DEVICE_COMMAND_OPERATIONS[command],
    { deviceId: subjectId, ...body },
    idempotencyKey,
  );
}

/** A gateway start: the code, a refusal with its error code, or no answer. */
export type GatewayStartResult =
  | Readonly<{ kind: "started"; start: DeviceGatewayStart }>
  | Readonly<{ kind: "refused"; error: string | null }>
  | Readonly<{ kind: "unanswered" }>;

/**
 * Starts a gateway enrollment. The caller keeps `idempotencyKey` for one
 * attempt, so that a retry after a lost answer sends the same key.
 */
export async function startGateway(
  organisationId: string,
  name: string,
  locationId: string,
  idempotencyKey: string,
): Promise<GatewayStartResult> {
  const response = await controlAnswer(
    controlMutation(
      controlPath(organisationId, "devices/gateways"),
      "POST",
      { name, locationId },
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
  if (!response.ok && response.status === null) return { kind: "unanswered" };
  if (!response.ok)
    return {
      kind: "refused",
      error:
        isRecord(response.body) && typeof response.body.error === "string"
          ? response.body.error
          : null,
    };
  const start = parseDeviceGatewayStart(response.body);
  return start === null
    ? { kind: "refused", error: null }
    : { kind: "started", start };
}

/** The last 24 hours of each gateway and kitchen device, for the charts. */
export async function readDeviceHistory(
  organisationId: string,
  signal: AbortSignal,
): Promise<DeviceHistory> {
  const history = parseDeviceHistory(
    await controlRead(controlPath(organisationId, "devices/history"), signal),
  );
  if (history === null) throw new Error("The history answer is not valid.");
  return history;
}

export async function readDeviceActivity(
  organisationId: string,
  subjectId: string,
  signal: AbortSignal,
): Promise<DeviceActivity> {
  const activity = parseDeviceActivity(
    await controlRead(
      controlPath(
        organisationId,
        `devices/${encodeURIComponent(subjectId)}/activity`,
      ),
      signal,
    ),
  );
  if (activity === null) throw new Error("The activity answer is not valid.");
  return activity;
}

/** The saved alert times, or null when the workspace has saved none. */
export async function readAlertSetting(
  organisationId: string,
  signal: AbortSignal,
): Promise<DeviceAlertSetting | null> {
  const raw = await controlRead(
    controlPath(organisationId, "devices/alert-settings"),
    signal,
  );
  return isRecord(raw) ? parseDeviceAlertSetting(raw.setting) : null;
}

export async function writeAlertSetting(
  organisationId: string,
  setting: DeviceAlertSetting,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "device_alert_settings.set",
    setting,
    idempotencyKey,
  );
}

export type SnapshotRead =
  | Readonly<{ kind: "read"; snapshots: DeviceSnapshotList["snapshots"] }>
  | Readonly<{ kind: "no_access" }>
  | Readonly<{ kind: "failed" }>;

export async function readDeviceSnapshots(
  organisationId: string,
  deviceId: string,
): Promise<SnapshotRead> {
  let raw: unknown;
  try {
    raw = await controlRead(
      controlPath(
        organisationId,
        `devices/${encodeURIComponent(deviceId)}/snapshots`,
      ),
    );
  } catch (error) {
    return error instanceof ControlApiError && error.status === 403
      ? { kind: "no_access" }
      : { kind: "failed" };
  }
  const list = parseDeviceSnapshotList(raw);
  return list === null
    ? { kind: "failed" }
    : { kind: "read", snapshots: list.snapshots };
}

export function snapshotImagePath(
  organisationId: string,
  snapshotId: string,
): string {
  return controlPath(
    organisationId,
    `devices/snapshots/${encodeURIComponent(snapshotId)}`,
  );
}

export async function takeDeviceSnapshot(
  organisationId: string,
  deviceId: string,
): Promise<"asked" | "no_access" | "failed"> {
  const response = await controlAnswer(
    requestOperation(
      organisationId,
      "device_snapshot.take",
      { deviceId },
      crypto.randomUUID(),
    ),
  );
  if (
    isRecord(response.body) &&
    response.body.error === "device_camera_access_needed"
  )
    return "no_access";
  return response.ok ? "asked" : "failed";
}

export async function writeSnapshotsEnabled(
  organisationId: string,
  enabled: boolean,
): Promise<boolean> {
  const response = await controlAnswer(
    requestOperation(
      organisationId,
      "device_camera_policy.set",
      { enabled },
      crypto.randomUUID(),
    ),
  );
  return response.ok;
}
