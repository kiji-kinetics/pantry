import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  parseDeviceActivity,
  type KitchenDeviceView,
  type PlatformGatewayMessage,
  type SensorLimits,
} from "@kiji-kinetics/control-api";

import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceCommand,
  deviceShop,
  enrollGateway,
  found,
  helloAndWait,
  readDeviceList,
  requireKitchenDevice,
  send,
  type SimulatedGateway,
  startGateway,
} from "./device-fleet-support";

const FRIDGE = "esphome:kiji-fridge";
const BENCH = "esphome:kiji-bench";

const FILE_LIMITS: SensorLimits = {
  limits: [{ measure: "fridge", side: "above", value: 10, minutes: 15 }],
  doorOpenMinutes: null,
};
const PAGE_LIMITS: SensorLimits = {
  limits: [
    { measure: "fridge", side: "above", value: 8, minutes: 10 },
    { measure: "fridge", side: "below", value: 0, minutes: 0 },
  ],
  doorOpenMinutes: null,
};
const NO_LIMITS: SensorLimits = { limits: [], doorOpenMinutes: null };

type LimitsSet = Extract<PlatformGatewayMessage, { type: "sensor_limits_set" }>;

function setsOf(gateway: SimulatedGateway): readonly LimitsSet[] {
  return gateway.received.filter(
    (message): message is LimitsSet => message.type === "sensor_limits_set",
  );
}

function report(
  gateway: SimulatedGateway,
  after: "read" | "set",
  sourceKey: string,
  limits: SensorLimits,
): void {
  gateway.send({
    type: "sensor_limits",
    after,
    reports: [{ sourceKey, ...limits }],
  });
}

it(
  "the Devices page shows a sensor's limits, an admin changes them, and the gateway gets them again after it lost them",
  { timeout: 60_000 },
  async () => {
    const { owner, staff, viewer, organisationId } = await deviceShop("limits");
    const base = controlBase(organisationId);
    const started = await startGateway(
      organisationId,
      owner.session,
      "Kitchen gateway",
    );
    const credential = await credentialOf(
      await enrollGateway(organisationId, started.gatewayId, started.code),
    );
    const devices = [
      found(FRIDGE, "Fridge", { kind: "other", capabilities: [] }),
      found(BENCH, "Bench", { kind: "other", capabilities: [] }),
      found("cobot-1", "Tray cobot"),
    ];
    let gateway = await connectGateway(credential);

    await helloAndWait(gateway, devices);
    await expect
      .poll(() => gateway.received.map((message) => message.type))
      .toContain("sensor_limits_read");
    const pending = await readDeviceList(organisationId, owner.session);
    const ids: Record<string, string> = {};
    for (const name of ["Fridge", "Bench", "Tray cobot"]) {
      const { deviceId } = requireKitchenDevice(pending, name);
      const confirmed = await deviceCommand(
        base,
        owner.session,
        deviceId,
        "confirm",
        { name, stationId: "station_bakery" },
      );
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      ids[name] = deviceId;
    }
    const device = async (
      name: string,
      session = owner.session,
    ): Promise<KitchenDeviceView> =>
      requireKitchenDevice(await readDeviceList(organisationId, session), name);
    expect(await device("Fridge")).toMatchObject({
      limits: null,
      limitsInForce: false,
    });

    report(gateway, "read", FRIDGE, FILE_LIMITS);
    await expect
      .poll(() => device("Fridge"))
      .toMatchObject({ limits: FILE_LIMITS, limitsInForce: true });
    expect((await device("Fridge", viewer.session)).limits).toBeNull();
    expect((await device("Fridge", staff.session)).limits).toEqual(FILE_LIMITS);

    const setLimits = (name: string, person: typeof owner, limits: unknown) =>
      deviceCommand(
        base,
        person.session,
        ids[name] ?? "",
        "limits",
        limits as Readonly<Record<string, unknown>>,
      );
    const asked = await setLimits("Fridge", staff, PAGE_LIMITS);
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    expect(setsOf(gateway)).toHaveLength(0);
    const saved = await setLimits("Fridge", owner, PAGE_LIMITS);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await expect
      .poll(() => setsOf(gateway))
      .toEqual([
        { type: "sensor_limits_set", sourceKey: FRIDGE, ...PAGE_LIMITS },
      ]);
    expect(await device("Fridge")).toMatchObject({
      limits: PAGE_LIMITS,
      limitsInForce: false,
    });
    report(gateway, "set", FRIDGE, PAGE_LIMITS);
    await expect
      .poll(() => device("Fridge"))
      .toMatchObject({ limits: PAGE_LIMITS, limitsInForce: true });

    for (const wrong of [
      {
        limits: [
          { measure: "fridge", side: "above", value: 8, minutes: 10 },
          { measure: "fridge", side: "above", value: 9, minutes: 5 },
        ],
        doorOpenMinutes: null,
      },
      {
        limits: [{ measure: "fridge", side: "over", value: 8, minutes: 10 }],
        doorOpenMinutes: null,
      },
      {
        limits: [{ measure: "fridge", side: "above", value: "8", minutes: 1 }],
        doorOpenMinutes: null,
      },
      { limits: [], doorOpenMinutes: -1 },
      {
        limits: Array.from({ length: 9 }, (_, index) => ({
          measure: `probe_${index}`,
          side: "above",
          value: 8,
          minutes: 10,
        })),
        doorOpenMinutes: null,
      },
    ])
      expect(
        (await setLimits("Fridge", owner, wrong)).status,
        JSON.stringify(wrong),
      ).toBe(422);
    expect((await setLimits("Tray cobot", owner, PAGE_LIMITS)).status).toBe(
      409,
    );
    expect(setsOf(gateway)).toHaveLength(1);
    expect((await device("Fridge")).limits).toEqual(PAGE_LIMITS);

    gateway.send({
      type: "sensor_limits",
      after: "read",
      reports: [
        {
          sourceKey: BENCH,
          limits: Array.from({ length: 12 }, (_, index) => ({
            measure: `probe_${index}`,
            side: "above" as const,
            value: 30,
            minutes: 5,
          })),
          doorOpenMinutes: null,
        },
      ],
    });
    gateway.send({ type: "heartbeat" });
    await new Promise((done) => setTimeout(done, 500));
    expect(gateway.socket.readyState).toBe(WebSocket.OPEN);
    expect((await device("Bench")).limits).toBeNull();

    await gateway.close();
    gateway = await connectGateway(credential);
    await helloAndWait(gateway, devices);
    report(gateway, "read", FRIDGE, FILE_LIMITS);
    await expect
      .poll(() => setsOf(gateway))
      .toEqual([
        { type: "sensor_limits_set", sourceKey: FRIDGE, ...PAGE_LIMITS },
      ]);
    expect(await device("Fridge")).toMatchObject({
      limits: PAGE_LIMITS,
      limitsInForce: false,
    });
    report(gateway, "set", FRIDGE, FILE_LIMITS);
    gateway.send({ type: "heartbeat" });
    await new Promise((done) => setTimeout(done, 500));
    expect(setsOf(gateway)).toHaveLength(1);
    expect((await device("Fridge")).limitsInForce).toBe(false);
    report(gateway, "set", FRIDGE, PAGE_LIMITS);
    await expect
      .poll(async () => (await device("Fridge")).limitsInForce)
      .toBe(true);

    const removed = await setLimits("Fridge", owner, NO_LIMITS);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    await expect
      .poll(() => setsOf(gateway).at(-1))
      .toEqual({ type: "sensor_limits_set", sourceKey: FRIDGE, ...NO_LIMITS });
    report(gateway, "set", FRIDGE, NO_LIMITS);
    await expect
      .poll(() => device("Fridge"))
      .toMatchObject({ limits: NO_LIMITS, limitsInForce: true });

    const read = await send(
      `${base}/devices/${ids.Fridge}/activity`,
      owner.session,
      "GET",
    );
    const activity = parseDeviceActivity(read.body);
    if (activity === null) throw new Error(JSON.stringify(read.body));
    const changes = activity.events
      .filter((event) => event.kind === "limits_changed")
      .map((event) => event.text)
      .reverse();
    expect(changes).toEqual([
      "The gateway reported the limits of its own file.",
      "Limits changed by a person.",
      "Limits changed by a person.",
    ]);

    await gateway.close();
    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-150/device-sensor-limits.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          fileLimits: FILE_LIMITS,
          pageLimits: PAGE_LIMITS,
          sentToTheNewGateway: setsOf(gateway),
          activity: changes,
          fridge: await device("Fridge"),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);
