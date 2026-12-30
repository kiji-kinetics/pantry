import { describe, expect, it } from "vitest";
import {
  parseDeviceHistory,
  type GatewayMessage,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";

import {
  controlBase,
  deviceCommand,
  deviceShop,
  readDeviceList,
  send,
} from "./device-fleet-support";
import {
  sensorReads,
  sensorSlack,
  startSensorGateway,
} from "./device-sensor-support";
import {
  shopGatewayAdapter,
  type GatewayRelayPump,
} from "./gateway-relay-support";

const HOME = "sensor-discovery";
const FRIDGE = "kiji-fridge";
const BENCH = "kiji-bench";
const key = (node: string): string => `esphome:${node}`;

const FRIDGE_LIMITS = {
  limits: [{ measure: "fridge", side: "above", value: 8, minutes: 0 }],
  doorOpenMinutes: null,
};

async function connect(node: string, password?: string): Promise<boolean> {
  const answer = await shopGatewayAdapter("esphome/connect", HOME, {
    node,
    ...(password === undefined ? {} : { password }),
  });
  return answer.refused === true;
}

async function state(
  node: string,
  measure: string,
  value: number,
): Promise<void> {
  await shopGatewayAdapter("esphome/state", HOME, { node, measure, value });
}

type Hello = Extract<GatewayMessage, { type: "hello" }>;

function hellos(pump: GatewayRelayPump): readonly (readonly string[])[] {
  return pump.fromRelay
    .filter((message): message is Hello => message.type === "hello")
    .map((hello) => hello.devices.map((device) => device.sourceKey).sort());
}

async function startAgain(pump: GatewayRelayPump): Promise<readonly string[]> {
  const before = hellos(pump).length;
  await shopGatewayAdapter("relay/restart", HOME);
  await expect
    .poll(() => hellos(pump).length, { timeout: 20_000 })
    .toBe(before + 1);
  return hellos(pump).at(-1) ?? [];
}

describe("A Wi-Fi sensor with no entry in sensors.json", () => {
  it(
    "waits on the Devices page when its board connects with the broker's password, takes a name and a limit from the owner, tells Slack of its fault, stays after a start of the gateway, and does not return after the owner removes it",
    { timeout: 120_000 },
    async () => {
      const { owner, staff, organisationId } = await deviceShop("discovery");
      const slack = await sensorSlack(organisationId, owner);
      const base = controlBase(organisationId);
      const evidence: Record<string, unknown> = {};
      const sensors = async (): Promise<readonly KitchenDeviceView[]> =>
        (await readDeviceList(organisationId, owner.session)).devices.filter(
          (device): device is KitchenDeviceView =>
            device.kind === "kitchen_device",
        );
      const sensor = async (
        node: string,
      ): Promise<KitchenDeviceView | undefined> =>
        (await sensors()).find((device) => device.serial === node);
      const command = (
        deviceId: string,
        name: Parameters<typeof deviceCommand>[3],
        fields?: Readonly<Record<string, unknown>>,
      ) => deviceCommand(base, owner.session, deviceId, name, fields);

      const { gateway, pump } = await startSensorGateway(
        organisationId,
        owner,
        HOME,
        {},
      );
      expect(await sensors()).toEqual([]);

      expect(await connect("kiji-stranger", "not-the-broker-password")).toBe(
        true,
      );

      expect(await connect(FRIDGE)).toBe(false);
      await state(FRIDGE, "fridge", 4.2);
      await expect
        .poll(() => sensor(FRIDGE), { timeout: 15_000 })
        .toMatchObject({
          name: "Kiji fridge",
          enrollment: "pending",
          hardware: "other",
          model: "ESPHome (Wi-Fi)",
          health: "ok",
          limits: null,
        });
      const fridgeId = (await sensor(FRIDGE))!.deviceId;
      const { latest } = sensorReads(organisationId, staff, {
        fridge: fridgeId,
      });
      await expect
        .poll(() => latest("fridge"), { timeout: 15_000 })
        .toEqual({ fridge: "4.2 °C" });
      expect((await sensors()).map((device) => device.serial)).toEqual([
        FRIDGE,
      ]);
      evidence.found = await sensor(FRIDGE);

      const staffConfirm = await deviceCommand(
        base,
        staff.session,
        fridgeId,
        "confirm",
        { name: "Walk-in fridge", stationId: "station_bakery" },
      );
      expect(staffConfirm.status).toBeGreaterThanOrEqual(403);
      expect((await sensor(FRIDGE))?.enrollment).toBe("pending");
      const confirm = await command(fridgeId, "confirm", {
        name: "Walk-in fridge",
        stationId: "station_bakery",
      });
      expect(confirm.status, JSON.stringify(confirm.body)).toBe(200);
      const limits = await command(fridgeId, "limits", FRIDGE_LIMITS);
      expect(limits.status, JSON.stringify(limits.body)).toBe(200);
      await expect
        .poll(() => sensor(FRIDGE))
        .toMatchObject({
          name: "Walk-in fridge",
          enrollment: "active",
          limits: FRIDGE_LIMITS,
          limitsInForce: true,
        });

      await state(FRIDGE, "fridge", 9.5);
      await expect
        .poll(() => sensor(FRIDGE))
        .toMatchObject({
          health: "fault",
          faultCode: "ABOVE_LIMIT",
          needsAttention: true,
        });
      await expect
        .poll(() => slack.cards())
        .toEqual([
          "Walk-in fridge reports a fault: a reading above its limit. Check it in the shop.",
        ]);
      evidence.fault = await sensor(FRIDGE);
      await state(FRIDGE, "fridge", 4.4);
      await expect
        .poll(() => slack.cards())
        .toEqual(["Walk-in fridge no longer reports a fault."]);

      expect(await connect(BENCH)).toBe(false);
      await state(BENCH, "temperature", 21.5);
      await state(BENCH, "humidity", 58);
      await expect
        .poll(() => sensor(BENCH), { timeout: 15_000 })
        .toMatchObject({ name: "Kiji bench", enrollment: "pending" });
      const benchId = (await sensor(BENCH))!.deviceId;
      const bench = sensorReads(organisationId, staff, { bench: benchId });
      await expect
        .poll(() => bench.latest("bench"), { timeout: 15_000 })
        .toEqual({ temperature: "21.5 °C", humidity: "58 %" });
      const history = await send(
        `${base}/devices/history`,
        staff.session,
        "GET",
      );
      const benchRow = parseDeviceHistory(history.body)?.devices.find(
        (entry) => entry.deviceId === benchId,
      );
      expect(benchRow?.reading).toMatchObject({
        name: "temperature",
        unit: "°C",
      });
      expect(
        gateway.received.filter((message) => message.type === "refused"),
      ).toEqual([]);

      expect(await startAgain(pump)).toEqual([key(BENCH), key(FRIDGE)]);
      expect(await connect(FRIDGE)).toBe(false);
      expect(await connect(BENCH)).toBe(false);
      await state(FRIDGE, "fridge", 9.9);
      await expect
        .poll(() => sensor(FRIDGE))
        .toMatchObject({
          name: "Walk-in fridge",
          health: "fault",
          limitsInForce: true,
        });
      expect((await sensors()).map((device) => device.serial).sort()).toEqual([
        BENCH,
        FRIDGE,
      ]);
      await state(FRIDGE, "fridge", 4.1);
      await expect.poll(async () => (await sensor(FRIDGE))?.health).toBe("ok");
      evidence.afterStart = await sensors();

      const removed = await command(benchId, "revoke");
      expect(removed.status, JSON.stringify(removed.body)).toBe(200);
      await expect
        .poll(() =>
          gateway.received.some(
            (message) =>
              message.type === "sensor_forget" &&
              message.sourceKey === key(BENCH),
          ),
        )
        .toBe(true);
      await pump.forwarded();
      await new Promise((done) => setTimeout(done, 500));
      const before = pump.fromRelay.length;
      await state(BENCH, "temperature", 23.1);
      await state(BENCH, "humidity", 51);
      await state(FRIDGE, "fridge", 3.9);
      await expect.poll(() => latest("fridge")).toEqual({ fridge: "3.9 °C" });
      const later = pump.fromRelay.slice(before);
      expect(
        later.flatMap((message) =>
          message.type === "samples"
            ? message.samples.map((sample) => sample.sourceKey)
            : [],
        ),
      ).toEqual([key(FRIDGE)]);
      expect(later.some((message) => message.type === "hello")).toBe(false);
      expect(await sensor(BENCH)).toMatchObject({ enrollment: "revoked" });

      expect(await startAgain(pump)).toEqual([key(FRIDGE)]);
      expect(await connect(BENCH)).toBe(false);
      expect(await connect(FRIDGE)).toBe(false);
      await state(BENCH, "temperature", 23.4);
      await state(FRIDGE, "fridge", 3.7);
      await expect.poll(() => latest("fridge")).toEqual({ fridge: "3.7 °C" });
      expect(hellos(pump).at(-1)).toEqual([key(FRIDGE)]);
      expect(
        (await sensors()).map((device) => device.enrollment).sort(),
      ).toEqual(["active", "revoked"]);

      evidence.devices = await sensors();
      evidence.slack = slack.calls();
      evidence.fromRelay = pump.fromRelay.filter(
        (message) => message.type !== "heartbeat",
      );
      evidence.fromPantry = gateway.received;

      await pump.stop();
      await gateway.close();
      const artifact = await shopGatewayAdapter("relay/artifact", HOME, {
        folder: "plan-150",
        name: "device-sensor-discovery",
        artifact: evidence,
      });
      await shopGatewayAdapter("relay/stop", HOME);
      console.log(
        "DISCOVERY_EVIDENCE",
        JSON.stringify({ file: artifact.file }),
      );
    },
  );
});
