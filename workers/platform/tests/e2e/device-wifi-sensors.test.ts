import { describe, expect, it } from "vitest";
import { parseDeviceHistory } from "@kiji-kinetics/control-api";

import {
  controlBase,
  deviceCommand,
  deviceShop,
  send,
} from "./device-fleet-support";
import {
  confirmSensors,
  sensorReads,
  sensorSlack,
  startSensorGateway,
} from "./device-sensor-support";
import { shopGatewayAdapter } from "./gateway-relay-support";

const HOME = "wifi-sensors";
const BENCH = "kiji-bench";
const FRIDGE = "kiji-fridge";
const PREP_ROOM = "2CF7F1C04300002B";
const LIMIT_MS = 6_000;
const FRIDGE_SILENT_MS = 12_000;

const SENSORS = {
  sensors: [
    { esphome: BENCH, name: "Bench", readings: ["temperature", "humidity"] },
    {
      esphome: FRIDGE,
      name: "Fridge",
      probes: ["fridge"],
      silentMinutes: 0.2,
    },
    { devEui: PREP_ROOM, model: "sensecap-s2101", name: "Prep room" },
  ],
};

const BENCH_LIMITS = {
  limits: [{ measure: "temperature", side: "above", value: 26, minutes: 0.1 }],
  doorOpenMinutes: null,
};

async function state(
  node: string,
  measure: string,
  value: number | "nan",
): Promise<void> {
  await shopGatewayAdapter("esphome/state", HOME, { node, measure, value });
}

async function bench(measure: string, value: number): Promise<void> {
  await state(BENCH, measure, value);
}

describe("Wi-Fi sensors through the shop gateway", () => {
  it(
    "reads an ESPHome bench beside a LoRaWAN sensor, keeps the bench's own reading order, raises its limit in time, shows a lost Wi-Fi connection at once, warns of a fridge probe that cannot read, and tells Slack of the fault and of the silent fridge, not of a connection that returns",
    { timeout: 90_000 },
    async () => {
      const journeyStart = Date.now();
      const { owner, staff, organisationId } = await deviceShop("wifi");
      const slack = await sensorSlack(organisationId, owner);
      const base = controlBase(organisationId);
      const evidence: Record<string, unknown> = {};

      const { gateway, pump } = await startSensorGateway(
        organisationId,
        owner,
        HOME,
        SENSORS,
      );

      const confirmed = await confirmSensors(organisationId, owner, [
        ["Bench", BENCH, "ESPHome (Wi-Fi)", "station_bakery"],
        ["Fridge", FRIDGE, "ESPHome (Wi-Fi)", "station_bakery"],
        ["Prep room", PREP_ROOM, "SenseCAP S2101", "station_bakery"],
      ]);
      const { device, latest } = sensorReads(organisationId, staff, confirmed);

      await shopGatewayAdapter("esphome/connect", HOME, { node: BENCH });
      await bench("humidity", 58);
      await bench("temperature", 21.5);
      await shopGatewayAdapter("lorawan/uplink", HOME, {
        devEui: PREP_ROOM,
        deviceName: "Prep room",
        hex: "010110b068000001021088f400008cff",
      });
      await expect
        .poll(() => latest("Bench"))
        .toEqual({ temperature: "21.5 °C", humidity: "58 %" });
      await expect
        .poll(() => latest("Prep room"))
        .toEqual({ temperature: "26.8 °C", humidity: "62.6 %" });
      await expect.poll(async () => (await device("Bench")).health).toBe("ok");

      expect((await device("Bench")).limits).toBeNull();
      const set = await deviceCommand(
        base,
        owner.session,
        confirmed.Bench ?? "",
        "limits",
        BENCH_LIMITS,
      );
      expect(set.status, JSON.stringify(set.body)).toBe(200);
      await expect
        .poll(() => device("Bench"))
        .toMatchObject({ limits: BENCH_LIMITS, limitsInForce: true });
      evidence.limits = await device("Bench");

      await bench("temperature", 27.2);
      await bench("humidity", 55);
      await expect
        .poll(async () => (await latest("Bench")).temperature)
        .toBe("27.2 °C");
      expect(await device("Bench")).toMatchObject({
        health: "ok",
        needsAttention: false,
      });
      await new Promise((done) => setTimeout(done, LIMIT_MS + 1_000));
      await bench("temperature", 27.6);
      await bench("humidity", 54);
      await expect
        .poll(() => device("Bench"))
        .toMatchObject({
          health: "fault",
          faultCode: "ABOVE_LIMIT",
          faultText: "Temperature reads above 26 °C for 0.1 minutes or more.",
          needsAttention: true,
        });
      evidence.fault = await device("Bench");
      await expect
        .poll(() => slack.cards())
        .toEqual([
          "Bench reports a fault: a reading above its limit. Check it in the shop.",
        ]);

      await bench("temperature", 22.1);
      await bench("humidity", 57);
      await expect
        .poll(() => device("Bench"))
        .toMatchObject({ health: "ok", faultCode: null });
      await expect
        .poll(() => slack.cards())
        .toEqual(["Bench no longer reports a fault."]);

      await shopGatewayAdapter("esphome/drop", HOME, { node: BENCH });
      await expect
        .poll(() => device("Bench"), { timeout: 10_000 })
        .toMatchObject({
          health: "warning",
          faultCode: "OFFLINE",
          faultText: "The sensor is offline.",
        });
      evidence.offline = await device("Bench");
      expect((await device("Prep room")).health).toBe("ok");

      await shopGatewayAdapter("esphome/connect", HOME, { node: BENCH });
      await bench("temperature", 22.4);
      await bench("humidity", 57);
      await expect
        .poll(() => device("Bench"))
        .toMatchObject({ health: "ok", faultCode: null });
      await slack.passWarningWait();
      expect(slack.cards()).toEqual(["Bench no longer reports a fault."]);

      await shopGatewayAdapter("esphome/connect", HOME, { node: FRIDGE });
      await state(FRIDGE, "fridge", 4.2);
      await expect.poll(() => latest("Fridge")).toEqual({ fridge: "4.2 °C" });
      await expect
        .poll(() => device("Fridge"))
        .toMatchObject({ health: "ok", faultCode: null });

      let probeBroken = true;
      const nans = (async () => {
        while (probeBroken) {
          await state(FRIDGE, "fridge", "nan");
          await new Promise((done) => setTimeout(done, 1_000));
        }
      })();
      try {
        await expect
          .poll(() => device("Fridge"), { timeout: FRIDGE_SILENT_MS + 10_000 })
          .toMatchObject({
            health: "warning",
            faultCode: "SILENT",
            faultText: "No reading for 0.2 minutes or more.",
          });
      } finally {
        probeBroken = false;
        await nans;
      }
      evidence.brokenProbe = await device("Fridge");
      expect(await latest("Fridge")).toEqual({ fridge: "4.2 °C" });
      expect(slack.cards()).toHaveLength(1);
      await slack.passWarningWait();
      await expect
        .poll(() => slack.cards()[1])
        .toBe(
          "Fridge sends no reading. Check its power, its probe and its network.",
        );

      await state(FRIDGE, "fridge", 4.4);
      await expect
        .poll(() => device("Fridge"))
        .toMatchObject({ health: "ok", faultCode: null });
      await expect
        .poll(() => slack.cards())
        .toEqual([
          "Bench no longer reports a fault.",
          "Fridge sends readings again.",
        ]);
      evidence.slack = slack.calls();

      const history = await send(
        `${base}/devices/history`,
        staff.session,
        "GET",
      );
      const rows = parseDeviceHistory(history.body)?.devices ?? [];
      const row = rows.find((entry) => entry.deviceId === confirmed.Bench);
      expect(row?.reading).toMatchObject({ name: "temperature", unit: "°C" });
      expect(row?.reading?.points.at(-1)?.value).toBe(22.4);
      expect(row?.spans[0]?.from).toBeGreaterThanOrEqual(journeyStart);
      expect(row?.spans.map((span) => span.state)).toContain("fault");
      expect(row?.spans.at(-1)?.state).toBe("ok");
      const fridgeRow = rows.find(
        (entry) => entry.deviceId === confirmed.Fridge,
      );
      expect(fridgeRow?.reading).toMatchObject({ name: "fridge", unit: "°C" });
      expect(fridgeRow?.reading?.points.at(-1)?.value).toBe(4.4);
      evidence.history = rows;
      evidence.latest = {
        bench: await latest("Bench"),
        fridge: await latest("Fridge"),
        prepRoom: await latest("Prep room"),
      };
      evidence.fromRelay = pump.fromRelay.filter(
        (message) => message.type === "health" || message.type === "samples",
      );

      await pump.stop();
      await gateway.close();
      const artifact = await shopGatewayAdapter("relay/artifact", HOME, {
        folder: "wifi",
        name: "device-wifi-sensors",
        artifact: evidence,
      });
      await shopGatewayAdapter("relay/stop", HOME);
      console.log("WIFI_EVIDENCE", JSON.stringify({ file: artifact.file }));
    },
  );
});
