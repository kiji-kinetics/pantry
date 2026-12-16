import { describe, expect, it } from "vitest";
import {
  parseDeviceActivity,
  parseDeviceHistory,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";

import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceShop,
  enrollGateway,
  readDeviceList,
  requireKitchenDevice,
  send,
  startGateway,
} from "./device-fleet-support";
import { GatewayRelayPump, shopGatewayAdapter } from "./gateway-relay-support";

/**
 * LoRaWAN sensors behind the real shop gateway. The node side plays the
 * LoRaWAN gateway's network server: it connects to the relay's own MQTT
 * broker and publishes ChirpStack uplink events with the bytes that each
 * sensor model sends. The relay decodes them, judges each sensor's limits,
 * and reports samples and health; Pantry shows them to the shop.
 *
 * The first uplinks are the makers' own published examples, so the decoders
 * are checked against the makers' decoded values, not against this repo.
 * The artifact is output/lorawan/device-lorawan-sensors.json.
 */

const HOME = "lorawan-sensors";
const COLD_UNITS = "2CF7F1C0610000A1";
const DOOR = "24E124136B000001";
const PREP_ROOM = "2CF7F1C04300002B";
const SPARE = "24E124136B0000FF";
const MINUTE = 60_000;

const LORAWAN = {
  sensors: [
    {
      devEui: COLD_UNITS,
      model: "sensecap-s2107",
      name: "Cold units",
      probes: ["fridge", "freezer"],
      limits: [
        { measure: "fridge", above: 10, minutes: 15 },
        { measure: "freezer", above: -15, minutes: 15 },
      ],
    },
    {
      devEui: DOOR,
      model: "milesight-em300-mcs",
      name: "Fridge door",
      doorOpenMinutes: 5,
    },
    { devEui: PREP_ROOM, model: "sensecap-s2101", name: "Prep room" },
    // A sensor that never sends: its silence window is 6 seconds here.
    {
      devEui: SPARE,
      model: "milesight-em300-th",
      name: "Spare probe",
      silentMinutes: 0.1,
    },
  ],
};

async function uplink(
  devEui: string,
  hex: string,
  at: number = Date.now(),
): Promise<void> {
  await shopGatewayAdapter("lorawan/uplink", HOME, {
    devEui,
    deviceName: devEui,
    hex,
    time: at,
  });
}

/** The S2107 packet `0x47`: three probes, i16 BE / 100 (scripts/shop-gateway). */
function s2107(fridge: number, freezer: number): string {
  const word = (value: number) =>
    (Math.round(value * 100) & 0xffff).toString(16).padStart(4, "0");
  return `47${word(fridge)}${word(freezer)}8000`;
}

describe("LoRaWAN sensors through the shop gateway", () => {
  it("decodes the makers' payloads, raises a fridge and a door fault in time, warns on a low battery and a silent sensor, and shows each sensor's first reading", async () => {
    const journeyStart = Date.now();
    const { owner, staff, organisationId } = await deviceShop("lorawan");
    const base = controlBase(organisationId);
    const evidence: Record<string, unknown> = {};

    // 1. The relay starts with lorawan.json and its broker; the network
    //    server connects with the file's user name and password.
    await shopGatewayAdapter("lorawan/start", HOME, { lorawan: LORAWAN });
    const started = await startGateway(
      organisationId,
      owner.session,
      "Kitchen gateway",
    );
    const gateway = await connectGateway(
      await credentialOf(
        await enrollGateway(organisationId, started.gatewayId, started.code),
      ),
    );
    const pump = new GatewayRelayPump(gateway, HOME);
    await expect
      .poll(() => gateway.received.some((item) => item.type === "welcome"), {
        timeout: 20_000,
      })
      .toBe(true);

    // 2. Each sensor of lorawan.json waits for a person, with its model and
    //    its DevEUI as the serial. The owner confirms each one.
    const pending = await readDeviceList(organisationId, owner.session);
    const confirmed: Record<string, string> = {};
    for (const [name, serial, model, station] of [
      ["Cold units", COLD_UNITS, "SenseCAP S2107", "station_bakery"],
      ["Fridge door", DOOR, "Milesight EM300-MCS", "station_bakery"],
      ["Prep room", PREP_ROOM, "SenseCAP S2101", "station_bakery"],
      ["Spare probe", SPARE, "Milesight EM300-TH", "station_bar"],
    ] as const) {
      const device = requireKitchenDevice(pending, name);
      expect(device).toMatchObject({ hardware: "other", model, serial });
      const answer = await send(
        `${base}/devices/${device.deviceId}/confirm`,
        owner.session,
        "POST",
        { name, stationId: station },
      );
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      confirmed[name] = device.deviceId;
    }

    const device = async (name: string): Promise<KitchenDeviceView> =>
      requireKitchenDevice(
        await readDeviceList(organisationId, staff.session),
        name,
      );
    const latest = async (name: string) => {
      const answer = await send(
        `${base}/devices/${confirmed[name]}/activity`,
        staff.session,
        "GET",
      );
      const activity = parseDeviceActivity(answer.body);
      if (activity === null) throw new Error(JSON.stringify(answer.body));
      const values: Record<string, string> = {};
      for (const sample of [...activity.samples].reverse())
        values[sample.name] = `${sample.value} ${sample.unit}`;
      return values;
    };

    // 3. The makers' published examples, decoded as the makers decode them.
    //    S2101 (S210x frames with a CRC-16/KERMIT): 26.8 °C, 62.6 %RH.
    //    S2107 packet 0x47: 25.05, 25.40 and 25.60 °C. EM300: battery 92 %,
    //    30.8 °C, 50.5 %RH. The cold units read the room before they go in.
    const start = Date.now() - 40 * MINUTE;
    await uplink(PREP_ROOM, "010110b068000001021088f400008cff", start);
    await uplink(COLD_UNITS, "4709c909ec0a00", start);
    await uplink(DOOR, "01755c03673401046865", start);
    await expect
      .poll(() => latest("Prep room"))
      .toEqual({ temperature: "26.8 °C", humidity: "62.6 %" });
    expect(await latest("Cold units")).toEqual({
      fridge: "25.05 °C",
      freezer: "25.4 °C",
      probe_3: "25.6 °C",
    });
    expect(await latest("Fridge door")).toEqual({
      temperature: "30.8 °C",
      humidity: "50.5 %",
    });
    await expect
      .poll(async () => (await device("Cold units")).health)
      .toBe("ok");

    // 4. The fridge cools, then warms past 10 °C. Ten minutes past the limit
    //    is not a fault yet; twenty minutes is.
    await uplink(COLD_UNITS, s2107(3.5, -18.2), start + 10 * MINUTE);
    await uplink(COLD_UNITS, s2107(11, -18.1), start + 20 * MINUTE);
    await uplink(COLD_UNITS, s2107(11.8, -18.3), start + 30 * MINUTE);
    await expect
      .poll(async () => (await latest("Cold units")).fridge)
      .toBe("11.8 °C");
    expect(await device("Cold units")).toMatchObject({
      health: "ok",
      needsAttention: false,
    });
    await uplink(COLD_UNITS, s2107(12.4, -18.2), start + 40 * MINUTE);
    await expect
      .poll(() => device("Cold units"))
      .toMatchObject({
        health: "fault",
        faultCode: "ABOVE_LIMIT",
        faultText: "Fridge reads above 10 °C for 15 minutes or more.",
        needsAttention: true,
      });

    // 5. The door stays open for six minutes: a fault. Closed, it clears.
    //    The door's state is a reading of its own: 1 open, 0 closed.
    const opened = Date.now() - 6 * MINUTE;
    await uplink(DOOR, "0367280004686a060001", opened);
    await expect
      .poll(() => latest("Fridge door"))
      .toMatchObject({
        door: "1 open",
        temperature: "4 °C",
      });
    expect((await device("Fridge door")).health).toBe("ok");
    await uplink(DOOR, "0367320004686a060001", opened + 6 * MINUTE);
    await expect
      .poll(() => device("Fridge door"))
      .toMatchObject({
        health: "fault",
        faultCode: "DOOR_OPEN",
        faultText: "The door is open for 5 minutes or more.",
      });
    evidence.faults = {
      coldUnits: await device("Cold units"),
      door: await device("Fridge door"),
    };
    await uplink(DOOR, "0367300004686a060000");
    await expect
      .poll(() => device("Fridge door"))
      .toMatchObject({
        health: "ok",
        faultCode: null,
      });

    // 6. The fridge is back under its limit: the fault ends, and the page's
    //    last 24 hours of the cold units end in OK after the fault.
    await uplink(COLD_UNITS, s2107(4, -18.4));
    await expect
      .poll(() => device("Cold units"))
      .toMatchObject({
        health: "ok",
        needsAttention: false,
      });
    const history = await send(`${base}/devices/history`, staff.session, "GET");
    const rows = parseDeviceHistory(history.body)?.devices ?? [];
    const row = (name: string) =>
      rows.find((entry) => entry.deviceId === confirmed[name]);
    expect(
      row("Cold units")
        ?.spans.map((span) => span.state)
        .slice(-2),
    ).toEqual(["fault", "ok"]);
    // The row of each sensor shows its first reading in the gateway's order:
    // the fridge (the first probe), not the freezer; the door's state, not
    // its humidity; the prep room's temperature.
    expect(row("Cold units")?.reading?.name).toBe("fridge");
    expect(row("Fridge door")?.reading).toMatchObject({
      name: "door",
      unit: "open",
    });
    expect(row("Fridge door")?.reading?.points.at(-1)?.value).toBe(0);
    expect(row("Prep room")?.reading?.name).toBe("temperature");
    // A sensor that joined during this journey has no lost day before it:
    // its last 24 hours start at its record.
    for (const name of ["Cold units", "Fridge door", "Prep room"]) {
      const spans = row(name)?.spans ?? [];
      expect(spans[0]?.from, name).toBeGreaterThanOrEqual(journeyStart);
      expect(
        spans.some((span) => span.state === "offline"),
        name,
      ).toBe(false);
    }
    evidence.history = rows;

    // 7. A battery under 20 % is a warning: the S210x frame of id 7 holds
    //    15 % and a 10-minute interval, before the CRC (8bb8).
    await uplink(PREP_ROOM, "01011020530000010210a87a00000007000f000a00b88b");
    await expect
      .poll(() => device("Prep room"))
      .toMatchObject({
        health: "warning",
        faultCode: "BATTERY_LOW",
        faultText: "The battery is under 20%.",
      });

    // 8. The spare probe never sent a reading: after its silence window it
    //    is a warning.
    await expect
      .poll(() => device("Spare probe"), { timeout: 20_000 })
      .toMatchObject({
        health: "warning",
        faultCode: "SILENT",
        faultText: "No reading for 0.1 minutes or more.",
      });

    evidence.devices = await Promise.all(
      Object.keys(confirmed).map((name) => device(name)),
    );
    evidence.latest = Object.fromEntries(
      await Promise.all(
        Object.keys(confirmed).map(
          async (name) => [name, await latest(name)] as const,
        ),
      ),
    );
    evidence.fromRelay = pump.fromRelay.filter(
      (message) => message.type === "health" || message.type === "samples",
    );
    await pump.stop();
    await gateway.close();
    const artifact = await shopGatewayAdapter("relay/artifact", HOME, {
      folder: "lorawan",
      name: "device-lorawan-sensors",
      artifact: evidence,
    });
    await shopGatewayAdapter("relay/stop", HOME);
    console.log("LORAWAN_EVIDENCE", JSON.stringify({ file: artifact.file }));
  });
});
