import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import type {
  DeviceActivity,
  DeviceHistory,
  DeviceList,
  DeviceSnapshotList,
  KitchenDeviceView,
} from "@kiji-kinetics/control-api";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { PageHeader } from "@kiji-kinetics/ui/page-components";
import { DevicesRoute } from "@kiji-kinetics/area-devices/ui/features/devices/route";

const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Devices preview is development-only.");
const params = new URL(window.location.href).searchParams;
if (params.get("theme") === "dark")
  document.documentElement.dataset.portalTheme = "dark";
const organisation = params.get("organisation");
const role = params.get("role") === "viewer" ? "viewer" : "admin";
const admin = role === "admin";
const now = Date.now();
const kitchen = (
  deviceId: string,
  name: string,
  stationId: "station_bakery" | "station_bar" | null,
  overrides: Partial<KitchenDeviceView>,
): KitchenDeviceView => ({
  kind: "kitchen_device",
  deviceId,
  name,
  connection: { state: "connected", lastHeardAt: now - 12_000 },
  needsAttention: false,
  hardware: "cobot",
  gatewayId: "dgw_bakery",
  gatewayName: "Bakery gateway",
  stationId,
  model: "Simulated model",
  serial: `SN-${deviceId}`,
  firmwareVersion: "1.0.0",
  capabilities: [{ id: "move", label: "Move a cold tray", revision: 3 }],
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
  ...overrides,
});
let devices: DeviceList["devices"] = [
  {
    kind: "gateway",
    deviceId: "dgw_bakery",
    name: "Bakery gateway",
    connection: { state: "connected", lastHeardAt: now - 12_000 },
    needsAttention: false,
    locationId: "Main shop",
    enrollment: "active",
    serviceVersion: "0.1.0",
    versionIsCurrent: true,
    deviceCount: 4,
  },
  {
    kind: "gateway",
    deviceId: "dgw_bar",
    name: "Bar gateway",
    connection: { state: "offline", lastHeardAt: now - 7 * 60_000 },
    needsAttention: true,
    locationId: "Main shop",
    enrollment: "active",
    serviceVersion: "0.1.0",
    versionIsCurrent: true,
    deviceCount: 1,
  },
  kitchen("dev_cobot", "Tray cobot", "station_bakery", {
    work: {
      state: "running",
      taskRef: "task_1",
      runRef: "Financier batch 14",
      label: "Move tray to oven",
    },
    readiness: {
      kind: "busy",
      taskRef: "task_1",
      runRef: "Financier batch 14",
    },
  }),
  kitchen("dev_door", "Oven door servo", "station_bakery", {
    hardware: "servo",
  }),
  kitchen("dev_hob", "Hob dial servo", "station_bakery", {
    hardware: "servo",
    needsAttention: true,
    health: "fault",
    faultCode: "E07",
    faultText: admin ? "The dial position does not match the command." : null,
    readiness: { kind: "blocked", reason: "fault" },
  }),
  kitchen("dev_mixer", "Mixer relay", "station_bakery", {
    hardware: "relay",
    needsAttention: true,
    enrollment: "restricted",
    restrictReason: "Bowl guard check",
    readiness: { kind: "blocked", reason: "restricted" },
  }),
  kitchen("dev_arm", "Pour-over arm", "station_bar", {
    gatewayId: "dgw_bar",
    gatewayName: "Bar gateway",
    connection: { state: "unknown", lastHeardAt: now - 7 * 60_000 },
    needsAttention: true,
    readiness: { kind: "blocked", reason: "connection_lost" },
  }),
  kitchen("dev_camera", "Bench camera", "station_bakery", {
    hardware: "camera",
    capabilities: [],
    readiness: { kind: "not_applicable" },
  }),
  kitchen("dev_new", "Found relay", null, {
    hardware: "relay",
    needsAttention: true,
    enrollment: "pending",
    readiness: { kind: "blocked", reason: "pending" },
  }),
  kitchen("dev_found_sensor", "Kiji fridge", null, {
    hardware: "other",
    model: "ESPHome (Wi-Fi)",
    serial: "kiji-fridge",
    firmwareVersion: null,
    capabilities: [],
    needsAttention: true,
    enrollment: "pending",
    readiness: { kind: "blocked", reason: "pending" },
  }),
  {
    kind: "menu_screen",
    deviceId: "screen_drinks",
    name: "Drinks board",
    connection: { state: "connected", lastHeardAt: now - 8_000 },
    needsAttention: false,
    pairedAt: now - 40 * 86_400_000,
  },
  {
    kind: "shop_mac",
    deviceId: "vmac_09040d6b8e664a59943bd001",
    name: "Shop Mac d001",
    connection: { state: "connected", lastHeardAt: now - 40_000 },
    needsAttention: false,
    enrollment: "enrolled",
    serviceVersion: "0.2.0",
    modelState: "loaded",
    engine: "whisper-large-v3-turbo",
    network: admin
      ? {
          hostname: "dd8267f68371.voice.example.test",
          privateAddress: "192.168.1.20",
        }
      : null,
  },
  {
    kind: "payment_terminal",
    deviceId: "terminal_assignment_1",
    name: "main-counter",
    connection: { state: "managed_by_provider" },
    needsAttention: false,
    simulated: false,
    blocked: false,
    credentialHealth: "active",
  },
];
const panelTrial = params.has("panel");
if (panelTrial)
  devices.push(
    kitchen("dev_bench", "Kiji bench", "station_bakery", {
      hardware: "other",
      model: "ATOM Lite · ENV III",
      serial: "kiji-bench",
      capabilities: [],
      readiness: { kind: "not_applicable" },
    }),
  );
if (params.get("list") === "empty") devices = [];
if (params.get("list") === "partial")
  devices = devices.filter((device) => device.kind !== "menu_screen");
const activity: DeviceActivity = {
  ok: true,
  events: [
    {
      eventId: "devt_1",
      kind: "health_fault",
      actorKind: "gateway",
      text: 'The device reports fault E07. It said: "The dial position does not match the command."',
      createdAt: now - 20 * 60_000,
    },
    {
      eventId: "devt_2",
      kind: "confirmed",
      actorKind: "person",
      text: "Confirmed by a person.",
      createdAt: now - 3 * 86_400_000,
    },
  ],
  samples: [{ name: "load", value: 41, unit: "%", at: now - 60_000 }],
};
let snapshotsEnabled = false;
let snapshots: DeviceSnapshotList["snapshots"] = [];
if (!organisation) document.cookie = "pantry_csrf=preview";
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  if (organisation) return realFetch(input, init);
  const path = String(input);
  const target = new URL(path, location.href);
  if (
    target.pathname.endsWith("/devices/panels") ||
    target.pathname.endsWith("/operations/touchscreen.save")
  ) {
    const drafts = JSON.parse(
      sessionStorage.getItem("preview-layouts") ??
        '{"bench":{"layoutId":"bench","name":"Bench","revision":0,"widgets":[],"versions":[]}}',
    );
    if (target.pathname.endsWith("/devices/panels")) {
      const layoutId = target.searchParams.get("layout") ?? "bench";
      const layouts = Object.keys(drafts).map((id) => ({
        layoutId: id,
        name: drafts[id].name,
        revision: drafts[id].revision,
      }));
      return Response.json({ layouts, draft: drafts[layoutId], panels: [] });
    }
    const { input: change } = JSON.parse(String(init?.body));
    const revision = change.expected + 1;
    drafts[change.layoutId] = {
      layoutId: change.layoutId,
      name: change.name,
      revision,
      widgets: change.widgets,
      versions: [],
    };
    sessionStorage.setItem("preview-layouts", JSON.stringify(drafts));
    return Response.json({ ok: true, outcome: { revision } });
  }
  if (path.endsWith("/operations/device_camera_policy.set")) {
    snapshotsEnabled = (
      JSON.parse(String(init?.body)) as { input: { enabled: boolean } }
    ).input.enabled;
    return Response.json({
      ok: true,
      outcome: { enabled: snapshotsEnabled, changed: true },
    });
  }
  if (path.endsWith("/operations/device_alert_settings.set"))
    return Response.json({
      ok: true,
      outcome: { offlineDelayMinutes: 5, changed: true },
    });
  if (path.endsWith("/snapshots"))
    return Response.json({ ok: true, snapshots });
  if (path.endsWith("/operations/device_snapshot.take")) {
    setTimeout(() => {
      snapshots = [
        {
          snapshotId: `dsn_${snapshots.length}`,
          reason: "request",
          takenAt: Date.now(),
          expiresAt: Date.now() + 7 * 86_400_000,
        },
        ...snapshots,
      ];
    }, 1_500);
    return Response.json({
      ok: true,
      outcome: { deviceId: "dev_x", snapshotId: "dsn_x" },
    });
  }
  if (path.endsWith("/devices/alert-settings"))
    return Response.json({ ok: true, setting: null });
  if (path.endsWith("/devices/gateways")) {
    const gatewayId = "dgw_new";
    setTimeout(() => {
      devices = devices.map((device) =>
        device.deviceId === gatewayId
          ? {
              ...device,
              connection: { state: "connected", lastHeardAt: Date.now() },
            }
          : device,
      );
    }, 7_000);
    devices = [
      {
        kind: "gateway",
        deviceId: gatewayId,
        name: "New gateway",
        connection: { state: "never_connected" },
        needsAttention: false,
        locationId: "Main shop",
        enrollment: "active",
        serviceVersion: "0.1.0",
        versionIsCurrent: true,
        deviceCount: 1,
      },
      kitchen("dev_sealer", "Box sealer relay", null, {
        gatewayId,
        gatewayName: "New gateway",
        hardware: "relay",
        needsAttention: true,
        enrollment: "pending",
        readiness: { kind: "blocked", reason: "pending" },
      }),
      ...devices,
    ];
    return Response.json(
      {
        ok: true,
        gatewayId,
        code: "preview-code",
        expiresAt: Date.now() + 15 * 60_000,
        installCommand:
          "curl -fsSL https://portal.example/shop-gateway/install.sh | sh -s -- --code preview-code",
      },
      { status: 201 },
    );
  }
  const points = [22, 22.3, 22.1, 22.9, 23, 22.8, 23.4].map((value, index) => ({
    at: now - (6 - index) * 60000,
    value,
  }));
  if (path.endsWith("/devices/history")) {
    const history: DeviceHistory = {
      ok: true,
      from: now - 86400000,
      to: now,
      devices: panelTrial
        ? [
            {
              deviceId: "dev_bench",
              spans: [],
              reading: { name: "temperature", unit: "°C", points },
            },
          ]
        : [],
    };
    return Response.json(history);
  }
  if (path.endsWith("/dev_bench/activity"))
    return Response.json({
      ok: true,
      events: [],
      samples: [
        { name: "humidity", unit: "%", value: 64, at: now },
        ...points
          .reverse()
          .map((point) => ({ ...point, name: "temperature", unit: "°C" })),
      ],
    });
  if (path.endsWith("/activity")) return Response.json(activity);
  if (path.endsWith("/devices")) {
    const list: DeviceList = {
      ok: true,
      devices,
      unavailableKinds: params.get("list") === "partial" ? ["menu_screen"] : [],
      locations: ["Main shop"],
      snapshotsEnabled,
    };
    return Response.json(list);
  }
  if (path.includes("/operations/device.") && init?.method === "POST") {
    const [, verb = ""] = /\/operations\/device\.([a-z_]+)$/u.exec(path) ?? [];
    const body = (
      JSON.parse(String(init.body)) as {
        input: {
          deviceId: string;
          name?: string;
          stationId?: "station_bakery" | "station_bar";
          reason?: string;
        };
      }
    ).input;
    const id = body.deviceId;
    devices = devices.map((device) => {
      if (device.deviceId !== id || device.kind !== "kitchen_device")
        return device;
      if (verb === "confirm")
        return {
          ...device,
          name: body.name ?? device.name,
          stationId: body.stationId ?? null,
          enrollment: "active",
          needsAttention: false,
          readiness: { kind: "ready" },
        };
      if (verb === "restrict")
        return {
          ...device,
          enrollment: "restricted",
          restrictReason: body.reason ?? "",
          needsAttention: true,
          readiness: { kind: "blocked", reason: "restricted" },
        };
      if (verb === "pause")
        return {
          ...device,
          paused: true,
          needsAttention: true,
          readiness: { kind: "blocked", reason: "paused" },
        };
      if (verb === "resume" || verb === "restriction_lift")
        return {
          ...device,
          paused: false,
          enrollment: "active",
          restrictReason: null,
          needsAttention: false,
          readiness: { kind: "ready" },
        };
      if (verb === "rename") return { ...device, name: body.name ?? "" };
      if (verb === "station_set")
        return { ...device, stationId: body.stationId ?? null };
      if (verb === "result_check")
        return { ...device, work: { state: "idle" } };
      if (verb === "revoke")
        return {
          ...device,
          work:
            device.work.state === "idle"
              ? device.work
              : { ...device.work, state: "result_unknown" },
          enrollment: "revoked",
          connection: { state: "closed" },
          readiness: { kind: "blocked", reason: "revoked" },
        };
      return device;
    });
    return Response.json({
      ok: true,
      outcome: { deviceId: id, changed: true, receiptId: null },
    });
  }
  return realFetch(input, init);
};
createRoot(root).render(
  <React.StrictMode>
    <MemoryRouter>
      <main className="portal-main">
        <div className="portal-main-inner">
          <PageHeader title="Devices" description={null} />
          <DevicesRoute
            organisationId={organisation ?? "organisation_devices_preview"}
            role={role}
            pagePaths={{
              menus: "/menus",
              terminals: "/terminals",
              chat: "/chat",
            }}
          />
        </div>
      </main>
    </MemoryRouter>
  </React.StrictMode>,
);
