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

/**
 * A Wi-Fi sensor with ESPHome firmware beside a LoRaWAN sensor, behind the
 * real shop gateway and its one broker. The node side plays an ESPHome node
 * (it connects with the will `<node>/status offline`, says `online`, and
 * publishes each sensor's state as text) and the LoRaWAN network server. The
 * relay reads both, judges the bench's limit, tells a lost Wi-Fi connection
 * from the node's will, and Pantry shows it all to the shop. A fridge node
 * with one temperature probe (services/shop-gateway/esphome/kiji-fridge.yaml)
 * sends its probe under the probe's name, and `nan` when the probe cannot
 * read. The shop's Slack channel gets a card for the bench's fault at once,
 * no card for a Wi-Fi connection that returns, and a card for the fridge that
 * stays silent (Plan 150, Phase 2). The bench's limit is not in `sensors.json`:
 * the owner sets it on the Devices page, and the relay judges with it (Phase
 * 5).
 *
 * The artifact is output/wifi/device-wifi-sensors.json.
 */

const HOME = "wifi-sensors";
const BENCH = "kiji-bench";
const FRIDGE = "kiji-fridge";
const PREP_ROOM = "2CF7F1C04300002B";
/** The bench's limit holds for 0.1 minutes: 6 seconds of readings. */
const LIMIT_MS = 6_000;
/** The fridge's silence is 0.2 minutes: 12 seconds with no reading. */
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

/** The limit that the owner sets for the bench on the Devices page. */
const BENCH_LIMITS = {
  limits: [{ measure: "temperature", side: "above", value: 26, minutes: 0.1 }],
  doorOpenMinutes: null,
};

/** One ESPHome state message: a number, or `nan` when the sensor cannot read. */
async function state(
  node: string,
  measure: string,
  value: number | "nan",
): Promise<void> {
  await shopGatewayAdapter("esphome/state", HOME, { node, measure, value });
}

/** One ESPHome state message of the bench. */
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

      // 1. The relay starts with sensors.json and its one broker, which takes
      //    the LoRaWAN network server and the Wi-Fi sensors alike.
      const { gateway, pump } = await startSensorGateway(
        organisationId,
        owner,
        HOME,
        SENSORS,
      );

      // 2. The sensors wait for a person: each Wi-Fi node with its node name
      //    as the serial. The owner confirms each one.
      const confirmed = await confirmSensors(organisationId, owner, [
        ["Bench", BENCH, "ESPHome (Wi-Fi)", "station_bakery"],
        ["Fridge", FRIDGE, "ESPHome (Wi-Fi)", "station_bakery"],
        ["Prep room", PREP_ROOM, "SenseCAP S2101", "station_bakery"],
      ]);
      const { device, latest } = sensorReads(organisationId, staff, confirmed);

      // 3. The bench connects and sends its humidity before its temperature.
      //    The prep room's LoRaWAN uplink (the maker's example: 26.8 °C,
      //    62.6 %RH) goes through the same broker.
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

      // The bench has no limit: sensors.json names none. The owner sets one
      // on the Devices page. The relay takes it and reports it, so the page
      // shows it in force.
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

      // 4. The bench warms past 26 °C. One reading past the limit is not a
      //    fault; readings past it for the limit's 6 seconds are.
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
      // The fault reaches the shop's Slack channel at once, as one card.
      await expect
        .poll(() => slack.cards())
        .toEqual([
          "Bench reports a fault: a reading above its limit. Check it in the shop.",
        ]);

      // 5. It cools again: the fault ends, and its card says so.
      await bench("temperature", 22.1);
      await bench("humidity", 57);
      await expect
        .poll(() => device("Bench"))
        .toMatchObject({ health: "ok", faultCode: null });
      await expect
        .poll(() => slack.cards())
        .toEqual(["Bench no longer reports a fault."]);

      // 6. The bench loses its Wi-Fi: its connection ends with no DISCONNECT,
      //    the broker delivers its will, and the page shows it offline at once,
      //    not after the silence window.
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

      // 7. The bench connects again and reads: it is OK again.
      await shopGatewayAdapter("esphome/connect", HOME, { node: BENCH });
      await bench("temperature", 22.4);
      await bench("humidity", 57);
      await expect
        .poll(() => device("Bench"))
        .toMatchObject({ health: "ok", faultCode: null });
      // The connection returned inside the wait of a warning: Slack got no
      // card for it, also when the wait ends.
      await slack.passWarningWait();
      expect(slack.cards()).toEqual(["Bench no longer reports a fault."]);

      // 8. The fridge connects and sends its probe under the probe's name, as
      //    kiji-fridge.yaml does: the page reads the fridge in °C.
      await shopGatewayAdapter("esphome/connect", HOME, { node: FRIDGE });
      await state(FRIDGE, "fridge", 4.2);
      await expect.poll(() => latest("Fridge")).toEqual({ fridge: "4.2 °C" });
      await expect
        .poll(() => device("Fridge"))
        .toMatchObject({ health: "ok", faultCode: null });

      // 9. The probe breaks: the node stays online and sends `nan` for it,
      //    here each second. No `nan` is a reading, so after the fridge's
      //    silence the page warns that it reads nothing, and it keeps the last
      //    true reading.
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
      // The warning makes no card at once. It still stands after five
      // minutes, so Slack gets its card then.
      expect(slack.cards()).toHaveLength(1);
      await slack.passWarningWait();
      await expect
        .poll(() => slack.cards()[1])
        .toBe(
          "Fridge sends no reading. Check its power, its probe and its network.",
        );

      // 10. The probe is fixed: the fridge reads again and is OK, and its
      //     card says so.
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

      // 11. The page's row of the bench shows its temperature, its first
      //     measure, though each update sent the humidity in a message of its
      //     own; its last 24 hours start at its record and end in OK after the
      //     fault and the warning. The fridge's row reads its probe.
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
