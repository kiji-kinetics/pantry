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

const COLD_UNITS_FAULT =
  "Cold units reports a fault: a reading above its limit. Check it in the shop.";

function s2107(fridge: number, freezer: number): string {
  const word = (value: number) =>
    (Math.round(value * 100) & 0xffff).toString(16).padStart(4, "0");
  return `47${word(fridge)}${word(freezer)}8000`;
}

describe("LoRaWAN sensors through the shop gateway", () => {
  it("decodes the makers' payloads, raises a fridge and a door fault in time, warns on a low battery and a silent sensor, shows each sensor's first reading, and tells Slack of each fault at once and of each warning that stands", async () => {
    const journeyStart = Date.now();
    const { owner, staff, organisationId } = await deviceShop("lorawan");
    const slack = await sensorSlack(organisationId, owner);
    const base = controlBase(organisationId);
    const evidence: Record<string, unknown> = {};

    const { gateway, pump } = await startSensorGateway(
      organisationId,
      owner,
      HOME,
      LORAWAN,
    );

    const confirmed = await confirmSensors(organisationId, owner, [
      ["Cold units", COLD_UNITS, "SenseCAP S2107", "station_bakery"],
      ["Fridge door", DOOR, "Milesight EM300-MCS", "station_bakery"],
      ["Prep room", PREP_ROOM, "SenseCAP S2101", "station_bakery"],
      ["Spare probe", SPARE, "Milesight EM300-TH", "station_bar"],
    ]);
    const { device, latest } = sensorReads(organisationId, staff, confirmed);
    await expect
      .poll(() => device("Cold units"))
      .toMatchObject({
        limits: {
          limits: [
            { measure: "fridge", side: "above", value: 10, minutes: 15 },
            { measure: "freezer", side: "above", value: -15, minutes: 15 },
          ],
          doorOpenMinutes: null,
        },
        limitsInForce: true,
      });
    expect(await device("Fridge door")).toMatchObject({
      limits: { limits: [], doorOpenMinutes: 5 },
      limitsInForce: true,
    });
    expect((await device("Prep room")).limits).toBeNull();

    const start = Date.now() - 40 * MINUTE;
    await uplink(PREP_ROOM, "010110b068000001021088f400008cff", start);
    await uplink(COLD_UNITS, "4709c909ec0a00", start);
    await uplink(DOOR, "01755c03673401046865", start);
    await expect
      .poll(() => latest("Prep room"))
      .toEqual({ temperature: "26.8 °C", humidity: "62.6 %" });
    await expect
      .poll(() => latest("Cold units"))
      .toEqual({
        fridge: "25.05 °C",
        freezer: "25.4 °C",
        probe_3: "25.6 °C",
      });
    await expect
      .poll(() => latest("Fridge door"))
      .toEqual({ temperature: "30.8 °C", humidity: "50.5 %" });
    await expect
      .poll(async () => (await device("Cold units")).health)
      .toBe("ok");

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
    await expect.poll(() => slack.cards()).toEqual([COLD_UNITS_FAULT]);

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
    await expect
      .poll(() => slack.cards())
      .toEqual([
        COLD_UNITS_FAULT,
        "Fridge door reports a fault: a door open for too long. Check it in the shop.",
      ]);
    await uplink(DOOR, "0367300004686a060000");
    await expect
      .poll(() => device("Fridge door"))
      .toMatchObject({
        health: "ok",
        faultCode: null,
      });
    await expect
      .poll(() => slack.cards())
      .toEqual([COLD_UNITS_FAULT, "Fridge door no longer reports a fault."]);

    await uplink(COLD_UNITS, s2107(4, -18.4));
    await expect
      .poll(() => device("Cold units"))
      .toMatchObject({
        health: "ok",
        needsAttention: false,
      });
    await expect
      .poll(() => slack.cards())
      .toEqual([
        "Cold units no longer reports a fault.",
        "Fridge door no longer reports a fault.",
      ]);
    const history = await send(`${base}/devices/history`, staff.session, "GET");
    const rows = parseDeviceHistory(history.body)?.devices ?? [];
    const row = (name: string) =>
      rows.find((entry) => entry.deviceId === confirmed[name]);
    expect(
      row("Cold units")
        ?.spans.map((span) => span.state)
        .slice(-2),
    ).toEqual(["fault", "ok"]);
    expect(row("Cold units")?.reading?.name).toBe("fridge");
    expect(row("Fridge door")?.reading).toMatchObject({
      name: "door",
      unit: "open",
    });
    expect(row("Fridge door")?.reading?.points.at(-1)?.value).toBe(0);
    expect(row("Prep room")?.reading?.name).toBe("temperature");
    for (const name of ["Cold units", "Fridge door", "Prep room"]) {
      const spans = row(name)?.spans ?? [];
      expect(spans[0]?.from, name).toBeGreaterThanOrEqual(journeyStart);
      expect(
        spans.some((span) => span.state === "offline"),
        name,
      ).toBe(false);
    }
    evidence.history = rows;

    await uplink(PREP_ROOM, "01011020530000010210a87a00000007000f000a00b88b");
    await expect
      .poll(() => device("Prep room"))
      .toMatchObject({
        health: "warning",
        faultCode: "BATTERY_LOW",
        faultText: "The battery is under 20%.",
      });

    await expect
      .poll(() => device("Spare probe"), { timeout: 20_000 })
      .toMatchObject({
        health: "warning",
        faultCode: "SILENT",
        faultText: "No reading for 0.1 minutes or more.",
      });

    expect(slack.cards()).toHaveLength(2);
    await slack.passWarningWait();
    await expect
      .poll(() => slack.cards().slice(2).sort())
      .toEqual([
        "Spare probe sends no reading. Check its power, its probe and its network.",
        "The battery of Prep room is low. Replace it soon.",
      ]);

    const removed = await deviceCommand(
      base,
      owner.session,
      confirmed["Spare probe"] ?? "",
      "revoke",
    );
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    await expect
      .poll(() => slack.cards().slice(2).sort())
      .toEqual([
        "Spare probe was removed from Devices.",
        "The battery of Prep room is low. Replace it soon.",
      ]);
    evidence.slack = slack.calls();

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
