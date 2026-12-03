import type { DeviceList, KitchenDeviceView } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, type DemoArea } from "./answers";
import { DAY, HOUR, MINUTE } from "./clock";
import { demoText } from "./language";
import { MENU_SCREENS } from "./menus";
import { DECK_OVEN, KITCHEN, type DemoShop } from "./shop";

/* The Devices page of the demo shop. */

const TEXT = demoText(
  defineMessages({
    en: {
      gateway: "Kitchen gateway",
      model: "Simulated model",
      moveTray: "Move a tray",
      toOven: "Move tray to oven",
      trayCobot: "Tray cobot",
      packingCobot: "Packing cobot",
      secondOven: "Deck oven 2",
      openDoor: "Open the door",
      doorFault: "The door sensor gives no signal.",
      proofer: "Proofer relay",
      runProofer: "Run the proofer",
      mixer: "Mixer relay",
      runMixer: "Run the mixer",
      camera: "Bench camera",
      temperature: "Deck temperature",
      taskDone: "Finished a task of the morning bake.",
      confirmed: "Confirmed by a person.",
    },
    ja: {
      gateway: "厨房のゲートウェイ",
      model: "シミュレーションのモデル",
      moveTray: "トレイを運ぶ",
      toOven: "トレイをオーブンへ運ぶ",
      trayCobot: "トレイ搬送のコボット",
      packingCobot: "包装のコボット",
      secondOven: "デッキオーブン 2",
      openDoor: "扉を開ける",
      doorFault: "扉のセンサーから信号がありません。",
      proofer: "ホイロのリレー",
      runProofer: "ホイロを動かす",
      mixer: "ミキサーのリレー",
      runMixer: "ミキサーを動かす",
      camera: "作業台のカメラ",
      temperature: "庫内温度",
      taskDone: "朝の焼成のタスクを終えました。",
      confirmed: "担当者が確認しました。",
    },
  }),
);

function kitchenDevice(
  deviceId: string,
  name: string,
  stationId: KitchenDeviceView["stationId"],
  rest: Partial<KitchenDeviceView> = {},
): KitchenDeviceView {
  return {
    kind: "kitchen_device",
    deviceId,
    name,
    connection: { state: "connected", lastHeardAt: Date.now() - 9_000 },
    needsAttention: false,
    hardware: "cobot",
    gatewayId: "gateway_demo",
    gatewayName: TEXT.gateway,
    stationId,
    model: TEXT.model,
    serial: `SN-${deviceId}`,
    firmwareVersion: "1.0.0",
    capabilities: [{ id: "move", label: TEXT.moveTray, revision: 3 }],
    revision: 1,
    enrollment: "active",
    restrictReason: null,
    health: "ok",
    faultCode: null,
    faultText: null,
    paused: false,
    pauseConfirmed: false,
    work: { state: "idle" },
    readiness: { kind: "ready" },
    ...rest,
  };
}

function devices(shop: DemoShop): DeviceList {
  const now = Date.now();
  const bake = shop.proposals.find((found) => found.state === "approved");
  const work =
    bake === undefined
      ? {}
      : {
          work: {
            state: "running" as const,
            taskRef: "task_demo",
            runRef: bake.productName,
            label: TEXT.toOven,
          },
          readiness: {
            kind: "busy" as const,
            taskRef: "task_demo",
            runRef: bake.productName,
          },
        };
  const connected = { state: "connected" as const, lastHeardAt: now - 7_000 };
  return {
    ok: true,
    devices: [
      {
        kind: "gateway",
        deviceId: "gateway_demo",
        name: TEXT.gateway,
        connection: connected,
        needsAttention: false,
        locationId: KITCHEN,
        enrollment: "active",
        serviceVersion: "0.1.0",
        versionIsCurrent: true,
        deviceCount: 7,
      },
      kitchenDevice("device_cobot_1", TEXT.trayCobot, "station_bakery", work),
      kitchenDevice("device_cobot_2", TEXT.packingCobot, "station_bakery"),
      kitchenDevice(DECK_OVEN.deviceId, DECK_OVEN.name, "station_bakery", {
        hardware: "servo",
        capabilities: [{ id: "door", label: TEXT.openDoor, revision: 1 }],
      }),
      // One oven has a fault, and a person paused the proofer.
      kitchenDevice("device_oven_2", TEXT.secondOven, "station_bakery", {
        hardware: "servo",
        capabilities: [{ id: "door", label: TEXT.openDoor, revision: 1 }],
        needsAttention: true,
        health: "fault",
        faultCode: "door_sensor",
        faultText: TEXT.doorFault,
        readiness: { kind: "blocked", reason: "fault" },
      }),
      kitchenDevice("device_proofer", TEXT.proofer, "station_bakery", {
        hardware: "relay",
        capabilities: [{ id: "power", label: TEXT.runProofer, revision: 1 }],
        needsAttention: true,
        paused: true,
        pauseConfirmed: true,
        readiness: { kind: "blocked", reason: "paused" },
      }),
      kitchenDevice("device_mixer", TEXT.mixer, "station_bakery", {
        hardware: "relay",
        capabilities: [{ id: "power", label: TEXT.runMixer, revision: 1 }],
      }),
      kitchenDevice("device_camera", TEXT.camera, "station_bakery", {
        hardware: "camera",
        capabilities: [],
        readiness: { kind: "not_applicable" },
      }),
      ...MENU_SCREENS.map(({ name }, index) => ({
        kind: "menu_screen" as const,
        deviceId: `screen_${String(index)}`,
        name,
        // The window screen is offline since the morning.
        connection:
          index === 1
            ? { state: "offline" as const, lastHeardAt: now - 4 * HOUR }
            : connected,
        needsAttention: index === 1,
        pairedAt: now - 30 * DAY,
      })),
      {
        kind: "payment_terminal",
        deviceId: "terminal_demo",
        name: "main-counter",
        connection: { state: "managed_by_provider" },
        needsAttention: false,
        simulated: true,
        blocked: false,
        credentialHealth: "active",
      },
    ],
    unavailableKinds: [],
    locations: [KITCHEN],
    snapshotsEnabled: false,
  };
}

/** The history of one device, and the last hour of what it measured. */
function activity(path: string): object {
  const now = Date.now();
  const oven = path.includes("device_oven");
  const faulty = path.includes("device_oven_2");
  const samples = oven
    ? Array.from({ length: 12 }, (_, index) => ({
        name: TEXT.temperature,
        // The oven holds its temperature within a few degrees.
        value: 220 + Math.round(Math.sin(index * 1.3) * 4),
        unit: "°C",
        at: now - (11 - index) * 5 * MINUTE,
      }))
    : [];
  return {
    events: [
      ...(faulty
        ? [
            {
              eventId: "event_demo_fault",
              kind: "fault",
              actorKind: "gateway",
              text: TEXT.doorFault,
              createdAt: now - 38 * MINUTE,
            },
          ]
        : []),
      {
        eventId: "event_demo_task",
        kind: "task_done",
        actorKind: "agent",
        text: TEXT.taskDone,
        createdAt: now - 6 * HOUR,
      },
      {
        eventId: "event_demo",
        kind: "confirmed",
        actorKind: "person",
        text: TEXT.confirmed,
        createdAt: now - 12 * DAY,
      },
    ],
    samples,
  };
}

export const devicesArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  const { path, shop } = request;
  if (path === "/devices") return { status: 200, body: devices(shop) };
  if (path === "/devices/alert-settings")
    return ok({
      setting: {
        timeZone: "Asia/Tokyo",
        opensAtMinute: 7 * 60,
        closesAtMinute: 19 * 60,
        offlineDelayMinutes: 10,
      },
    });
  if (!path.startsWith("/devices/")) return null;
  if (path.endsWith("/activity")) return ok(activity(path));
  return path.endsWith("/snapshots") ? ok({ snapshots: [] }) : null;
};
