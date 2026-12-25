import type {
  DeviceHistory,
  DeviceList,
  KitchenDeviceView,
} from "@kiji-kinetics/control-api";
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
      chamber: "Chamber temperature",
      humidity: "Humidity",
      dough: "Dough temperature",
      coldUnits: "Cold units",
      fridge: "fridge",
      freezer: "freezer",
      fridgeDoor: "Fridge door",
      door: "door",
      air: "temperature",
      batteryLow: "The battery is under 20%.",
      pauseRequested: "Pause requested by a person. New work stopped.",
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
      chamber: "ホイロ内の温度",
      humidity: "湿度",
      dough: "生地の温度",
      coldUnits: "冷蔵・冷凍庫",
      fridge: "冷蔵庫",
      freezer: "冷凍庫",
      fridgeDoor: "冷蔵庫の扉",
      door: "扉",
      air: "温度",
      batteryLow: "電池が 20% 未満です。",
      pauseRequested:
        "担当者が一時停止を依頼しました。新しい作業は止まっています。",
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
    limits: null,
    limitsInForce: false,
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
        deviceCount: 9,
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
      // Two LoRaWAN sensors (Plan 150): they report readings and health, and
      // take no task. The door sensor came 5 hours ago, with a low battery.
      kitchenDevice("device_cold_units", TEXT.coldUnits, "station_bakery", {
        hardware: "other",
        model: "SenseCAP S2107",
        serial: "2CF7F1C0610000A1",
        firmwareVersion: null,
        capabilities: [],
        readiness: { kind: "not_applicable" },
        // A person set the limits on this page, and the gateway uses them.
        limits: {
          limits: [
            { measure: TEXT.fridge, side: "above", value: 8, minutes: 15 },
            { measure: TEXT.freezer, side: "above", value: -15, minutes: 15 },
          ],
          doorOpenMinutes: null,
        },
        limitsInForce: true,
      }),
      kitchenDevice(FRIDGE_DOOR, TEXT.fridgeDoor, "station_bakery", {
        hardware: "other",
        model: "Milesight EM300-MCS",
        serial: "24E124136B000001",
        firmwareVersion: null,
        capabilities: [],
        health: "warning",
        faultCode: "BATTERY_LOW",
        faultText: TEXT.batteryLow,
        readiness: { kind: "not_applicable" },
        limits: { limits: [], doorOpenMinutes: 5 },
        limitsInForce: true,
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

/** When the faulty oven lost its door sensor, and when a person paused the proofer. */
const FAULT_AGO = 38 * MINUTE;
const PAUSE_AGO = 25 * MINUTE;
/** The fridge door sensor joined the shop so long ago. */
const FRIDGE_DOOR = "device_fridge_door";
const DOOR_ADDED_AGO = 5 * HOUR;
/** The devices that only report, so no task appears in their activity. */
const TAKES_NO_TASK: ReadonlySet<string> = new Set([
  "device_camera",
  "device_cold_units",
  FRIDGE_DOOR,
]);
/** The gateway lost its network for a short time in the night. */
const OFFLINE_FROM_AGO = 12 * HOUR + 10 * MINUTE;
const OFFLINE_TO_AGO = 11 * HOUR + 25 * MINUTE;

type DemoMeasure = Readonly<{
  name: string;
  unit: string;
  /** The value that the device measured so many minutes ago. */
  value: (minutesAgo: number) => number;
}>;

const wave = (minutesAgo: number, size: number, speed: number): number =>
  Math.round(Math.sin(minutesAgo * speed) * size * 10) / 10;

/** What each device measures. A cobot and a camera measure nothing. */
function measures(deviceId: string): readonly DemoMeasure[] {
  switch (deviceId) {
    case "device_oven_1":
      return [
        {
          name: TEXT.temperature,
          unit: "°C",
          // The oven holds its temperature within a few degrees.
          value: (ago) => 220 + wave(ago, 3, 0.21),
        },
      ];
    case "device_oven_2":
      return [
        {
          name: TEXT.temperature,
          unit: "°C",
          // The deck cools from the minute of the fault.
          value: (ago) =>
            ago * MINUTE >= FAULT_AGO
              ? 220 + wave(ago, 3, 0.17)
              : Math.round(
                  188 + 32 * Math.exp(-(FAULT_AGO / MINUTE - ago) / 14),
                ),
        },
      ];
    case "device_proofer":
      return [
        {
          name: TEXT.chamber,
          unit: "°C",
          value: (ago) => 28 + wave(ago, 0.6, 0.11),
        },
        {
          name: TEXT.humidity,
          unit: "%",
          value: (ago) => 78 + wave(ago, 2, 0.07),
        },
      ];
    case "device_mixer":
      return [
        {
          name: TEXT.dough,
          unit: "°C",
          value: (ago) => 24 + wave(ago, 0.8, 0.05),
        },
      ];
    // A gateway sends a sensor's most important reading first.
    case "device_cold_units":
      return [
        {
          name: TEXT.fridge,
          unit: "°C",
          value: (ago) => 3.6 + wave(ago, 0.4, 0.09),
        },
        {
          name: TEXT.freezer,
          unit: "°C",
          value: (ago) => -18.2 + wave(ago, 0.3, 0.06),
        },
      ];
    case FRIDGE_DOOR:
      return [
        {
          name: TEXT.door,
          // Open for three minutes at a delivery, closed again since.
          unit: "open",
          value: (ago) => (ago >= 41 && ago <= 43 ? 1 : 0),
        },
        {
          name: TEXT.air,
          unit: "°C",
          value: (ago) =>
            ago >= 41 && ago <= 46 ? 6.5 : 4 + wave(ago, 0.2, 0.1),
        },
      ];
    default:
      return [];
  }
}

function deviceIdOf(path: string): string {
  return path.split("/")[2] ?? "";
}

/** The newest events of one device, and two hours of what it measured. */
function activity(path: string): object {
  const now = Date.now();
  const deviceId = deviceIdOf(path);
  const samples = Array.from({ length: 120 }, (_, minutesAgo) =>
    measures(deviceId).map((measure) => ({
      name: measure.name,
      value: measure.value(minutesAgo),
      unit: measure.unit,
      at: now - minutesAgo * MINUTE,
    })),
  ).flat();
  return {
    events: [
      ...(deviceId === "device_proofer"
        ? [
            {
              eventId: "event_demo_pause",
              kind: "pause_requested",
              actorKind: "person",
              text: TEXT.pauseRequested,
              createdAt: now - PAUSE_AGO,
            },
          ]
        : []),
      ...(deviceId === "device_oven_2"
        ? [
            {
              eventId: "event_demo_fault",
              kind: "health_fault",
              actorKind: "gateway",
              text: TEXT.doorFault,
              createdAt: now - FAULT_AGO,
            },
          ]
        : []),
      ...(deviceId === FRIDGE_DOOR
        ? [
            {
              eventId: "event_demo_battery",
              kind: "health_warning",
              actorKind: "gateway",
              text: TEXT.batteryLow,
              createdAt: now - DOOR_ADDED_AGO + 2 * MINUTE,
            },
          ]
        : []),
      ...(TAKES_NO_TASK.has(deviceId)
        ? []
        : [
            {
              eventId: "event_demo_task",
              kind: "task_reserved",
              actorKind: "agent",
              text: TEXT.taskDone,
              createdAt: now - 6 * HOUR,
            },
          ]),
      {
        eventId: "event_demo",
        kind: "confirmed",
        actorKind: "person",
        text: TEXT.confirmed,
        createdAt: now - (deviceId === FRIDGE_DOOR ? DOOR_ADDED_AGO : 12 * DAY),
      },
    ],
    samples,
  };
}

type DemoSpan = DeviceHistory["devices"][number]["spans"][number];

/** The last 24 hours of the gateway and of each device behind it. */
function history(shop: DemoShop): DeviceHistory {
  const now = Date.now();
  const from = now - DAY;
  const offline = { from: now - OFFLINE_FROM_AGO, to: now - OFFLINE_TO_AGO };
  /** A day with the lost connection, and one last state from `since`. */
  const day = (last: DemoSpan["state"] = "ok", sinceAgo = 0): DemoSpan[] => [
    { state: "ok", from, to: offline.from },
    { state: "offline", ...offline },
    { state: "ok", from: offline.to, to: now - sinceAgo },
    ...(sinceAgo === 0 ? [] : [{ state: last, from: now - sinceAgo, to: now }]),
  ];
  return {
    ok: true,
    from,
    to: now,
    devices: devices(shop).devices.flatMap((device) => {
      if (device.kind !== "gateway" && device.kind !== "kitchen_device")
        return [];
      const [measure] = measures(device.deviceId);
      return [
        {
          deviceId: device.deviceId,
          spans:
            device.deviceId === "device_oven_2"
              ? day("fault", FAULT_AGO)
              : device.deviceId === "device_proofer"
                ? day("paused", PAUSE_AGO)
                : device.deviceId === FRIDGE_DOOR
                  ? // Its spans start at its record.
                    [{ state: "ok", from: now - DOOR_ADDED_AGO, to: now }]
                  : day(),
          reading:
            measure === undefined
              ? null
              : {
                  name: measure.name,
                  unit: measure.unit,
                  points: Array.from({ length: 60 }, (_, index) => ({
                    at: now - (59 - index) * MINUTE,
                    value: measure.value(59 - index),
                  })),
                },
        },
      ];
    }),
  };
}

/** How many gateways and devices the Devices page marks for attention. */
export function devicesThatNeedAttention(shop: DemoShop): number {
  return devices(shop).devices.filter(({ needsAttention }) => needsAttention)
    .length;
}

export const devicesArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  const { path, shop } = request;
  if (path === "/devices") return { status: 200, body: devices(shop) };
  if (path === "/devices/alert-settings")
    return ok({
      setting: {
        offlineDelayMinutes: 10,
      },
    });
  if (path === "/devices/history") return { status: 200, body: history(shop) };
  if (!path.startsWith("/devices/")) return null;
  if (path.endsWith("/activity")) return ok(activity(path));
  return path.endsWith("/snapshots") ? ok({ snapshots: [] }) : null;
};
