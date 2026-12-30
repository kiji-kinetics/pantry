import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { memberMayUseSnapshots } from "../snapshot-access";
import {
  requestSnapshotFromPage,
  setSnapshotsEnabled,
  snapshotRefusal,
  snapshotsAreEnabled,
} from "../snapshots";
import { readDevice, type DeviceRecord } from "../store";
import { deviceActor } from "./actor";

/**
 * The cameras of the Devices page (DEV-01), as operations (FND-12): the
 * switch of the snapshots, and one still image of one camera. A picture can
 * show staff, so neither an image nor its id reaches a model: a person looks
 * at it on the Devices page.
 */

const STATE = {
  on: { en: "on", ja: "オン" },
  off: { en: "off", ja: "オフ" },
} as const satisfies Readonly<Record<string, Words>>;

export const deviceCameraPolicySet = defineOperation({
  id: "device_camera_policy.set",
  title: {
    en: "Turn camera snapshots on or off",
    ja: "カメラのスナップショットを切り替える",
  },
  description:
    "Turn the snapshots of the shop's cameras on or off. While they are on, a camera sends one still image on a fault at its station or when a person asks, and Pantry keeps it for 7 days. " +
    "A picture can show staff. Only when an admin or the owner asks. A person with the role confirms it on a card. Read device_alert_settings_read for the state of now.",
  input: Type.Object(
    { enabled: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { enabled: Type.Boolean(), changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  refusals: {},
  subject: () => ({ type: "device_camera_policy", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.deviceChange,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "devices:camera-policy",
    reaches: "organisation",
    readers: "asker",
  },
  // Pictures of staff start or stop: a person looks at the card and presses.
  level: 3,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "device_alert_settings_read",
  card: async ({ scope }: OperationCardContext<Env>, { enabled }) => ({
    kind: "card",
    facts: [
      {
        label: { en: "Camera snapshots", ja: "カメラのスナップショット" },
        before: (await snapshotsAreEnabled(
          scope.database,
          scope.organisationId,
        ))
          ? STATE.on
          : STATE.off,
        after: enabled ? STATE.on : STATE.off,
      },
    ],
  }),
  say: {
    en: ({ enabled, changed }) =>
      `Camera snapshots ${changed ? "are" : "were already"} ${enabled ? "on" : "off"}.`,
    ja: ({ enabled, changed }) =>
      `カメラのスナップショットは${changed ? "" : "すでに"}${enabled ? "オン" : "オフ"}です。`,
  },
  run: async ({ scope, actor, now }: OperationContext<Env>, { enabled }) => {
    const changed =
      (await snapshotsAreEnabled(scope.database, scope.organisationId)) !==
      enabled;
    // The switch has the value already: nothing is written.
    if (changed)
      await setSnapshotsEnabled(scope.database, {
        organisationId: scope.organisationId,
        enabled,
        actor: deviceActor(actor),
        now,
      });
    return { kind: "done", outcome: { enabled, changed } };
  },
});

const DEVICE_ID = "^dev_[a-f0-9]{24}$";

type TakeRefusal =
  | "device_not_found"
  | "device_camera_access_needed"
  | "device_snapshots_off"
  | "device_not_camera"
  | "gateway_offline";

/** The camera of the step, or why the person gets no picture of it now. */
async function cameraOf(
  { scope, actor }: OperationCardContext<Env>,
  deviceId: string,
): Promise<DeviceRecord | OperationRefused<TakeRefusal>> {
  if (
    actor.kind !== "person" ||
    !(await memberMayUseSnapshots({
      organisationId: scope.organisationId,
      executionScope: scope,
      membership: actor.member,
    }))
  )
    return refused("device_camera_access_needed");
  const device = await readDevice(
    scope.database,
    scope.organisationId,
    deviceId,
  );
  if (device === null) return refused("device_not_found");
  const refusal = await snapshotRefusal(scope, device);
  return refusal === null ? device : refused(refusal);
}

export const deviceSnapshotTake = defineOperation({
  id: "device_snapshot.take",
  title: { en: "Take a camera snapshot", ja: "カメラのスナップショットを撮る" },
  description:
    "Ask one shop camera for one still image, as a person does on the Devices page. Use the deviceId of a camera from device_read. " +
    "You receive no image: the person sees it on the Devices page within two minutes. device_snapshot_read lists when each image was taken. " +
    "Only when the person asks. An operator needs the access to camera snapshots, and snapshots must be on.",
  input: Type.Object(
    { deviceId: Type.String({ pattern: DEVICE_ID }) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { deviceId: Type.String({ pattern: DEVICE_ID }) },
    { additionalProperties: false },
  ),
  refusals: {
    device_not_found: {
      status: 404,
      words: {
        en: "The shop has no such device. Nothing changed.",
        ja: "そのデバイスは見つかりません。変更していません。",
      },
      agent: "Call device_read for the ids of the devices.",
    },
    device_camera_access_needed: {
      status: 409,
      words: {
        en: "Camera snapshots need an admin, the owner, or an operator with the access to camera snapshots. The camera took no picture.",
        ja: "カメラのスナップショットには、管理者、オーナー、またはスナップショットへのアクセス権を持つオペレーターが必要です。撮影していません。",
      },
      agent: "Tell the person. Do not ask for a permission or retry.",
    },
    device_snapshots_off: {
      status: 409,
      words: {
        en: "Camera snapshots are off for this shop. An admin turns them on. The camera took no picture.",
        ja: "このショップではカメラのスナップショットがオフです。管理者がオンにできます。撮影していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    device_not_camera: {
      status: 409,
      words: {
        en: "That device is not an active camera. Nothing changed.",
        ja: "そのデバイスは有効なカメラではありません。変更していません。",
      },
      agent: "Call device_read: a camera has the kind camera.",
    },
    gateway_offline: {
      status: 409,
      words: {
        en: "The camera's gateway is not connected, so the camera took no picture.",
        ja: "カメラのゲートウェイが接続されていないため、撮影できませんでした。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
  },
  subject: ({ deviceId }) => ({ type: "device", id: deviceId }),
  authority: {
    capability: CAPABILITY_KEYS.deviceCameraCapture,
    role: "operator",
    readRole: "operator",
  },
  // An id: the input holds no text.
  content: {
    scope: "devices:snapshots",
    reaches: "organisation",
    readers: "asker",
  },
  // A picture can show staff, and no step takes it back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "device_snapshot_read",
  card: async (
    context: OperationCardContext<Env>,
    { deviceId },
  ): Promise<OperationCard<TakeRefusal>> => {
    const camera = await cameraOf(context, deviceId);
    return "kind" in camera
      ? camera
      : {
          kind: "card",
          facts: [
            {
              label: { en: "Camera", ja: "カメラ" },
              before: null,
              after: camera.name,
              written: true,
            },
            {
              label: { en: "Picture", ja: "写真" },
              before: null,
              after: { en: "one still image", ja: "静止画1枚" },
            },
          ],
        };
  },
  say: {
    en: () =>
      "The camera got the request. The picture comes to the Devices page within two minutes.",
    ja: () =>
      "カメラに依頼しました。写真は2分以内に「デバイス」ページに届きます。",
  },
  run: async (
    context: OperationContext<Env>,
    { deviceId },
  ): Promise<OperationRun<Readonly<{ deviceId: string }>, TakeRefusal>> => {
    const camera = await cameraOf(context, deviceId);
    if ("kind" in camera) return camera;
    const asked = await requestSnapshotFromPage(context.env, context.scope, {
      device: camera,
      actor: deviceActor(context.actor),
      now: context.now,
      // The key of the call names the picture, so a second run asks nothing.
      snapshotId: `dsn_${(await sha256Hex(`${deviceId}:${context.key}`)).slice(0, 24)}`,
    });
    return asked.ok
      ? { kind: "done", outcome: { deviceId } }
      : refused(asked.code);
  },
});
