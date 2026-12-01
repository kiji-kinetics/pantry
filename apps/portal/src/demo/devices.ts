import type { DeviceList, KitchenDeviceView } from "@kiji-kinetics/control-api";

import { isRead, ok, type DemoArea } from "./answers";
import { DAY } from "./clock";
import { KITCHEN, type DemoShop } from "./shop";

/* The Devices page of the demo shop. */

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
    gatewayName: "Kitchen gateway",
    stationId,
    model: "Simulated model",
    serial: `SN-${deviceId}`,
    firmwareVersion: "1.0.0",
    capabilities: [{ id: "move", label: "Move a tray", revision: 3 }],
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
            label: "Move tray to oven",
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
        name: "Kitchen gateway",
        connection: connected,
        needsAttention: false,
        locationId: KITCHEN,
        enrollment: "active",
        serviceVersion: "0.1.0",
        versionIsCurrent: true,
        deviceCount: 5,
      },
      kitchenDevice("device_cobot_1", "Tray cobot", "station_bakery", work),
      kitchenDevice("device_cobot_2", "Packing cobot", "station_bakery"),
      kitchenDevice("device_oven_1", "Deck oven 1", "station_bakery", {
        hardware: "servo",
        capabilities: [{ id: "door", label: "Open the door", revision: 1 }],
      }),
      kitchenDevice("device_mixer", "Mixer relay", "station_bakery", {
        hardware: "relay",
        capabilities: [{ id: "power", label: "Run the mixer", revision: 1 }],
      }),
      kitchenDevice("device_camera", "Bench camera", "station_bakery", {
        hardware: "camera",
        capabilities: [],
        readiness: { kind: "not_applicable" },
      }),
      ...["Counter TV", "Window TV", "Bar screen"].map((name, index) => ({
        kind: "menu_screen" as const,
        deviceId: `screen_${String(index)}`,
        name,
        connection: connected,
        needsAttention: false,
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

export const devicesArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  const { path, shop } = request;
  if (path === "/devices") return { status: 200, body: devices(shop) };
  if (path === "/devices/alert-settings") return ok({ setting: null });
  if (!path.startsWith("/devices/")) return null;
  if (path.endsWith("/activity"))
    return ok({
      events: [
        {
          eventId: "event_demo",
          kind: "confirmed",
          actorKind: "person",
          text: "Confirmed by a person.",
          createdAt: Date.now() - 12 * DAY,
        },
      ],
      samples: [],
    });
  return path.endsWith("/snapshots") ? ok({ snapshots: [] }) : null;
};
