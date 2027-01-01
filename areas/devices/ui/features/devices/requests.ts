import {
  parsePanelWorkspace,
  parseLayout,
  type Layout,
} from "@kiji-kinetics/control-api/portal/touchscreen";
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

export type GatewayStartResult =
  | Readonly<{ kind: "started"; start: DeviceGatewayStart }>
  | Readonly<{ kind: "refused"; error: string | null }>
  | Readonly<{ kind: "unanswered" }>;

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

export async function readPanelSamples(
  organisationId: string,
  ids: readonly string[],
  signal: AbortSignal,
) {
  const replies = await Promise.allSettled(
    ids.map((id) => readDeviceActivity(organisationId, id, signal)),
  );
  const results = new Map<string, DeviceActivity["samples"]>();
  for (const [index, reply] of replies.entries()) {
    const id = ids[index];
    if (id !== undefined && reply.status === "fulfilled")
      results.set(id, reply.value.samples);
  }
  return results;
}

function panelPath(organisationId: string, layoutId: string) {
  return (
    controlPath(organisationId, "devices/panels") +
    "?layout=" +
    encodeURIComponent(layoutId)
  );
}
export async function readPanelVersion(
  organisationId: string,
  layoutId: string,
  draft: number,
  signal: AbortSignal,
) {
  const path =
    panelPath(organisationId, layoutId) + "&version=" + String(draft);
  const widgets = parseLayout(await controlRead(path, signal));
  if (!widgets) throw new Error("Invalid published touchscreen layout");
  return widgets;
}
export async function readPanels(
  organisationId: string,
  layoutId: string,
  signal: AbortSignal,
) {
  const workspace = parsePanelWorkspace(
    await controlRead(panelPath(organisationId, layoutId), signal),
  );
  if (!workspace) throw new Error("Invalid touchscreen workspace");
  return workspace;
}
export type PanelChange =
  | {
      kind: "save";
      layoutId: string;
      name: string;
      expected: number;
      widgets: Layout;
    }
  | { kind: "pair"; code: string; name: string }
  | {
      kind: "publish";
      id: string;
      layoutId: string;
      draft: number;
      expected: number;
    }
  | { kind: "rename"; id: string; expectedName: string; name: string }
  | { kind: "identify"; id: string }
  | { kind: "remove"; id: string };

export async function changePanel(
  organisationId: string,
  command: PanelChange,
  key: string,
) {
  const { kind, ...input } = command;
  const outcome = await requestOperation(
    organisationId,
    "touchscreen." + kind,
    input,
    key,
  );
  if (
    typeof outcome.revision !== "number" ||
    !Number.isSafeInteger(outcome.revision)
  )
    throw new Error("Invalid touchscreen revision");
  return outcome.revision;
}
