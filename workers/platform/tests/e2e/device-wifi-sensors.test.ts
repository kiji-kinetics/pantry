import { describe, expect, it } from "vitest";
import { parseDeviceHistory } from "@kiji-kinetics/control-api";

import { controlBase, deviceShop, send } from "./device-fleet-support";
import {
  confirmSensors,
  sensorReads,
  startSensorGateway,
} from "./device-sensor-support";
import { shopGatewayAdapter } from "./gateway-relay-support";

/**
 * A Wi-Fi sensor with ESPHome firmware beside a LoRaWAN sensor, behind the
 * real shop gateway and its one broker. The node side plays an ESPHome node
 * (it connects with the will `<node>/status offline`, says `online`, and
 * publishes each sensor's state as text) and the LoRaWAN network server. The
 * relay reads both, judges the bench's limit, tells a lost Wi-Fi connection
 * from the node's will, and Pantry shows it all to the shop.
 *
 * The artifact is output/wifi/device-wifi-sensors.json.
 */

const HOME = "wifi-sensors";
const BENCH = "kiji-bench";
const PREP_ROOM = "2CF7F1C04300002B";
/** The bench's limit holds for 0.1 minutes: 6 seconds of readings. */
const LIMIT_MS = 6_000;

const SENSORS = {
  sensors: [
    {
      esphome: BENCH,
      name: "Bench",
      readings: ["temperature", "humidity"],
      limits: [{ measure: "temperature", above: 26, minutes: 0.1 }],
    },
    { devEui: PREP_ROOM, model: "sensecap-s2101", name: "Prep room" },
  ],
};

/** One ESPHome state message of the bench. */
async function bench(measure: string, value: number): Promise<void> {
  await shopGatewayAdapter("esphome/state", HOME, {
    node: BENCH,
    measure,
    value,
  });
}

describe("Wi-Fi sensors through the shop gateway", () => {
  it("reads an ESPHome bench beside a LoRaWAN sensor, keeps the bench's own reading order, raises its limit in time, and shows a lost Wi-Fi connection at once", async () => {
    const journeyStart = Date.now();
    const { owner, staff, organisationId } = await deviceShop("wifi");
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

    // 2. Both sensors wait for a person: the Wi-Fi bench with its node name
    //    as the serial. The owner confirms each one.
    const confirmed = await confirmSensors(organisationId, owner, [
      ["Bench", BENCH, "ESPHome (Wi-Fi)", "station_bakery"],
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

    // 5. It cools again: the fault ends.
    await bench("temperature", 22.1);
    await bench("humidity", 57);
    await expect
      .poll(() => device("Bench"))
      .toMatchObject({ health: "ok", faultCode: null });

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

    // 8. The page's row of the bench shows its temperature, its first
    //    measure, though each update sent the humidity in a message of its
    //    own; its last 24 hours start at its record and end in OK after the
    //    fault and the warning.
    const history = await send(`${base}/devices/history`, staff.session, "GET");
    const rows = parseDeviceHistory(history.body)?.devices ?? [];
    const row = rows.find((entry) => entry.deviceId === confirmed.Bench);
    expect(row?.reading).toMatchObject({ name: "temperature", unit: "°C" });
    expect(row?.reading?.points.at(-1)?.value).toBe(22.4);
    expect(row?.spans[0]?.from).toBeGreaterThanOrEqual(journeyStart);
    expect(row?.spans.map((span) => span.state)).toContain("fault");
    expect(row?.spans.at(-1)?.state).toBe("ok");
    evidence.history = rows;
    evidence.latest = {
      bench: await latest("Bench"),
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
  });
});
