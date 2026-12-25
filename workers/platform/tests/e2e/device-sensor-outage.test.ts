import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  parseDeviceHistory,
  type DeviceHealthReport,
  type DeviceSampleReport,
} from "@kiji-kinetics/control-api";
import { sleep } from "@kiji-kinetics/std";

import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceShop,
  enrollGateway,
  found,
  helloAndWait,
  send,
  startGateway,
} from "./device-fleet-support";
import {
  confirmSensors,
  joinSensorGateway,
  sensorReads,
  sensorSlack,
  startSensorGateway,
} from "./device-sensor-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { shopGatewayAdapter } from "./gateway-relay-support";
import { SHOP_TIME_ZONE, saveShopWeek } from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

/**
 * What a shop hears of its sensors after the internet was away (Plan 150).
 *
 * The first journey runs the program of a real shop: `shop-gateway run` with
 * its own WebSocket, on a line that the journey cuts as a broken line does.
 * Three ESPHome nodes of `@kiji-kinetics/iot-sensors-simulator` send to its
 * broker. In the outage a fridge passes its limit and cools down, a freezer
 * passes its limit and stays warm, and a board loses its Wi-Fi for a moment.
 * The gateway must see by itself that the line is dead, keep on with the
 * limits, and tell Pantry the truth after the reconnect.
 *
 * The second journey is an outage of three hours. A simulated gateway tells
 * its story with ages, and tells it again on a new connection, as a gateway
 * does that never learned that the first one arrived.
 *
 * The artifacts are output/outage/device-sensor-outage.json and
 * device-sensor-long-outage.json.
 */

const HOME = "sensor-outage";
const FRIDGE = "kiji-fridge";
const FREEZER = "kiji-freezer";
const BENCH = "kiji-bench";
const MINUTE = 60_000;
/** Each limit holds for 0.1 minutes: 6 seconds of readings. */
const LIMIT_MS = 6_000;

const SENSORS = {
  sensors: [
    {
      esphome: FRIDGE,
      name: "Fridge",
      probes: ["fridge"],
      limits: [{ measure: "fridge", above: 8, minutes: 0.1 }],
    },
    {
      esphome: FREEZER,
      name: "Freezer",
      probes: ["freezer"],
      limits: [{ measure: "freezer", above: -15, minutes: 0.1 }],
    },
    { esphome: BENCH, name: "Bench", readings: ["temperature"] },
  ],
};

/** "22:05 on 25 Dec", as a clock in the shop shows it. */
function shopTime(at: number): string {
  const part = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: SHOP_TIME_ZONE,
      ...options,
    }).format(at);
  return `${part({ hour: "2-digit", minute: "2-digit" })} on ${part({ day: "numeric", month: "short" })}`;
}

/** The shop is open at each hour, so its alerts wait for no opening. */
function openAllDay({
  owner,
  organisationId,
}: Awaited<ReturnType<typeof deviceShop>>): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  return saveShopWeek({ ...owner, organisationId }, today, 0, 24);
}

function minuteOf(at: number): number {
  return Math.floor(at / MINUTE) * MINUTE;
}

describe("Sensors of a shop with no internet", () => {
  it(
    "keeps the limits in the outage, then tells Slack one time of the fridge that was too warm and is cold again, and of the freezer that is still too warm",
    { timeout: 180_000 },
    async () => {
      const shop = await deviceShop("outage");
      const { owner, staff, organisationId } = shop;
      const slack = await sensorSlack(organisationId, owner);
      await openAllDay(shop);

      // 1. Three boards send, and the owner confirms them. All is well.
      const first = await startSensorGateway(
        organisationId,
        owner,
        HOME,
        SENSORS,
        { network: true },
      );
      const confirmed = await confirmSensors(organisationId, owner, [
        ["Fridge", FRIDGE, "ESPHome (Wi-Fi)", "station_bakery"],
        ["Freezer", FREEZER, "ESPHome (Wi-Fi)", "station_bakery"],
        ["Bench", BENCH, "ESPHome (Wi-Fi)", "station_bakery"],
      ]);
      const { activity, device, latest } = sensorReads(
        organisationId,
        staff,
        confirmed,
      );
      const reads = (node: string, measure: string, value: number) =>
        shopGatewayAdapter("esphome/state", HOME, { node, measure, value });
      for (const node of [FRIDGE, FREEZER, BENCH])
        await shopGatewayAdapter("esphome/connect", HOME, { node });
      await reads(FRIDGE, "fridge", 4);
      await reads(FREEZER, "freezer", -18);
      await reads(BENCH, "temperature", 21);
      for (const name of ["Fridge", "Freezer", "Bench"])
        await expect
          .poll(async () => (await device(name)).health, { timeout: 10_000 })
          .toBe("ok");

      // 2. The line breaks. Nobody closes the gateway's socket. The boards
      //    still reach the broker of the shop: the fridge and the freezer warm
      //    past their limits, and the bench loses its Wi-Fi for a moment.
      await shopGatewayAdapter("network/cut", HOME);
      await first.pump.stop();
      const cutAt = Date.now();
      await reads(FRIDGE, "fridge", 11.5);
      await reads(FREEZER, "freezer", -6);
      await shopGatewayAdapter("esphome/drop", HOME, { node: BENCH });
      await sleep(LIMIT_MS + 500);
      await reads(FRIDGE, "fridge", 12.5);
      await reads(FREEZER, "freezer", -5);
      await shopGatewayAdapter("esphome/connect", HOME, { node: BENCH });
      await reads(BENCH, "temperature", 21.5);
      const warmAt = Date.now();
      await sleep(4_000);
      await reads(FRIDGE, "fridge", 5);
      const coldAt = Date.now();
      await sleep(1_000);

      // Pantry heard nothing of it, so the shop's channel is quiet.
      expect(slack.calls()).toEqual([]);
      expect((await device("Fridge")).health).toBe("ok");

      // 3. The internet returns. The gateway dials by itself.
      await shopGatewayAdapter("network/restore", HOME);
      await expect
        .poll(
          async () =>
            (await shopGatewayAdapter("network/state", HOME)).connections,
          { timeout: 70_000, interval: 500 },
        )
        .toBe(2);
      const back = await joinSensorGateway(first.credential, HOME);

      // 4. The freezer still is a problem, and its card says so. The fridge
      //    gets one card, for a problem that is over. The bench was away for
      //    seconds: no card.
      await expect
        .poll(async () => (await device("Freezer")).health)
        .toBe("fault");
      await expect.poll(() => slack.cards()).toHaveLength(2);
      const fridge = await activity("Fridge");
      const eventAt = (kind: string): number => {
        const at = fridge.events.find((event) => event.kind === kind);
        if (at === undefined) throw new Error(JSON.stringify(fridge.events));
        return at.createdAt;
      };
      const [startedAt, endedAt] = [
        eventAt("health_fault"),
        eventAt("health_ok"),
      ];
      expect([...slack.cards()].sort()).toEqual([
        "Freezer reports a fault: a reading above its limit. Check it in the shop.",
        `Fridge reported a fault: a reading above its limit. It lasted from ${shopTime(startedAt)} to ${shopTime(endedAt)}. Kiji Pantry could not tell you at that time. Check it in the shop.`,
      ]);

      // 5. The page tells when it was: the fault starts and ends inside the
      //    outage, and the warm reading has its own minute.
      expect(startedAt).toBeGreaterThan(cutAt + LIMIT_MS - 1_000);
      expect(startedAt).toBeLessThan(warmAt + 1_500);
      expect(endedAt).toBeGreaterThan(startedAt);
      expect(endedAt).toBeLessThan(coldAt + 1_500);
      expect((await device("Fridge")).health).toBe("ok");
      expect((await device("Bench")).health).toBe("ok");
      expect(await latest("Fridge")).toEqual({ fridge: "5 °C" });
      expect(
        (await activity("Freezer")).samples.map(({ value, at }) => ({
          value,
          at,
        })),
      ).toContainEqual({ value: -5, at: minuteOf(warmAt) });

      // 6. The connection works on: the freezer cools down, and its card
      //    changes. The story of the outage does not come again.
      await reads(FREEZER, "freezer", -19);
      await expect
        .poll(() => slack.cards())
        .toContain("Freezer no longer reports a fault.");
      expect(slack.calls().map(({ method }) => method)).toHaveLength(3);

      await back.pump.stop();
      await back.gateway.close();
      await first.gateway.close();
      const artifact = await shopGatewayAdapter("relay/artifact", HOME, {
        folder: "outage",
        name: "device-sensor-outage",
        artifact: {
          times: { cutAt, warmAt, coldAt, startedAt, endedAt },
          slack: slack.calls(),
          fridge,
          freezer: await activity("Freezer"),
          bench: await activity("Bench"),
          afterTheReconnect: back.pump.fromRelay,
        },
      });
      await shopGatewayAdapter("relay/stop", HOME);
      console.log("OUTAGE_EVIDENCE", JSON.stringify({ file: artifact.file }));
    },
  );

  it(
    "gives each problem of a long outage its own times on the cards and on the page, and tells none of them twice",
    { timeout: 60_000 },
    async () => {
      const shop = await deviceShop("long-outage");
      const { owner, staff, organisationId } = shop;
      const slack = await sensorSlack(organisationId, owner);
      await openAllDay(shop);
      const db = organisationDatabase(organisationId);
      const started = await startGateway(
        organisationId,
        owner.session,
        "Kitchen gateway",
      );
      const credential = await credentialOf(
        await enrollGateway(organisationId, started.gatewayId, started.code),
      );
      const names = ["Fridge", "Freezer", "Cellar", "Fridge door"] as const;
      const keyOf = (name: string): string =>
        `esphome:${name.toLowerCase().replace(" ", "-")}`;
      const devices = names.map((name) =>
        found(keyOf(name), name, { kind: "other", capabilities: [] }),
      );
      const report = (
        name: string,
        health: DeviceHealthReport["health"],
        faultCode: string | null,
        minutesAgo: number,
      ): DeviceHealthReport => ({
        sourceKey: keyOf(name),
        health,
        faultCode,
        faultText: null,
        ...(minutesAgo === 0 ? {} : { agoMs: minutesAgo * MINUTE }),
      });

      // 1. Four sensors work. Then the gateway is away, and the shop gets the
      //    card of its gateway.
      const before = await connectGateway(credential);
      await helloAndWait(before, devices);
      const confirmed = await confirmSensors(
        organisationId,
        owner,
        names.map((name) => [
          name,
          `SN-${keyOf(name)}`,
          "Simulated model",
          "station_bakery",
        ]),
      );
      const { activity, device } = sensorReads(
        organisationId,
        staff,
        confirmed,
      );
      before.send({
        type: "health",
        reports: names.map((name) => report(name, "ok", null, 0)),
      });
      await expect
        .poll(async () => (await device("Fridge door")).health)
        .toBe("ok");
      await before.close();
      const scope = await requireOrganisationExecutionScope(
        env,
        organisationId,
      );
      const fleet = deviceFleetStub(env, scope, "Main shop");
      if (fleet === null) throw new Error("No fleet Actor");
      const now = Date.now();
      const lostAt = now - 180 * MINUTE;
      await runInDurableObject(fleet, (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE gateway_presence SET last_heard_at = ?",
          lostAt,
        );
      });
      await runAlarmHandler(fleet);
      await expect
        .poll(() => slack.cards())
        .toEqual([
          "Kitchen gateway is offline. Its devices take no new work. Check its power and network.",
        ]);
      // The shop had these devices for a day, and lost them three hours ago.
      await db.batch([
        db
          .prepare(
            `UPDATE device_enrollment
                SET created_at = created_at - ?1, health_at = health_at - ?1
              WHERE organisation_id = ?2`,
          )
          .bind(24 * 60 * MINUTE, organisationId),
        db
          .prepare(
            `UPDATE device_event SET created_at = CASE kind
                 WHEN 'connection_offline' THEN ?1 ELSE created_at - ?2 END
              WHERE organisation_id = ?3`,
          )
          .bind(lostAt, 24 * 60 * MINUTE, organisationId),
      ]);

      // 2. The gateway returns and tells its story.
      const story: readonly DeviceHealthReport[] = [
        // Too warm for 80 minutes, and cold again.
        report("Fridge", "fault", "ABOVE_LIMIT", 120),
        report("Fridge", "ok", null, 40),
        // Away for two minutes: no card. Too warm since half an hour.
        report("Freezer", "warning", "OFFLINE", 170),
        report("Freezer", "ok", null, 168),
        report("Freezer", "fault", "ABOVE_LIMIT", 30),
        // Silent for an hour.
        report("Cellar", "warning", "SILENT", 100),
        report("Cellar", "ok", null, 40),
      ];
      const samples: readonly DeviceSampleReport[] = [
        [130, 4.5],
        [120, 11],
        [60, 12.5],
        [40, 6],
        [0, 4],
      ].map(([minutesAgo = 0, value = 0]) => ({
        sourceKey: keyOf("Fridge"),
        name: "fridge",
        value,
        unit: "°C",
        ...(minutesAgo === 0 ? {} : { agoMs: minutesAgo * MINUTE }),
      }));
      const tell = async () => {
        const gateway = await connectGateway(credential);
        await helloAndWait(gateway, devices);
        // Pantry says that it takes ages: without it a gateway sends none.
        expect(
          gateway.received.find((message) => message.type === "welcome"),
        ).toMatchObject({ lateReports: true });
        const toldAt = Date.now();
        gateway.send({ type: "samples", samples: [...samples] });
        gateway.send({ type: "health", reports: [...story] });
        return { gateway, toldAt };
      };
      const told = await tell();
      const ago = (minutes: number): string =>
        shopTime(told.toldAt - minutes * MINUTE);
      const cards = [
        "Kitchen gateway is connected again.",
        `Fridge reported a fault: a reading above its limit. It lasted from ${ago(120)} to ${ago(40)}. Kiji Pantry could not tell you at that time. Check it in the shop.`,
        `Cellar sent no reading. It lasted from ${ago(100)} to ${ago(40)}. Kiji Pantry could not tell you at that time.`,
        `Freezer reports a fault: a reading above its limit. Check it in the shop. It started at ${ago(30)}.`,
      ];
      await expect
        .poll(() => [...slack.cards()].sort(), { timeout: 10_000 })
        .toEqual([...cards].sort());

      // 3. The page has each reading in its own minute, and the fridge's day
      //    shows the fault inside the outage.
      const fridge = await activity("Fridge");
      expect(
        fridge.samples.map(({ value }) => value).sort((a, b) => a - b),
      ).toEqual([4, 4.5, 6, 11, 12.5]);
      const warmest = fridge.samples.find(({ value }) => value === 12.5);
      expect(
        Math.abs((warmest?.at ?? 0) - minuteOf(told.toldAt - 60 * MINUTE)),
      ).toBeLessThanOrEqual(MINUTE);
      const readDays = async () =>
        parseDeviceHistory(
          (
            await send(
              `${controlBase(organisationId)}/devices/history`,
              staff.session,
              "GET",
            )
          ).body,
        )?.devices ?? [];
      const days = await readDays();
      const spansOf = (name: string) =>
        days.find((entry) => entry.deviceId === confirmed[name])?.spans ?? [];
      expect(spansOf("Fridge").map((span) => span.state)).toEqual([
        "ok",
        "offline",
        "fault",
        "offline",
        "ok",
      ]);
      const fault = spansOf("Fridge")[2]!;
      expect((fault.to - fault.from) / MINUTE).toBeCloseTo(80, 0);
      expect(spansOf("Freezer").at(-1)?.state).toBe("fault");

      // 4. The gateway did not learn that its story arrived, so it tells it
      //    again on a new connection. Nothing changes: no card, no event.
      const calls = slack.calls();
      const events = await Promise.all(names.map(activity));
      await told.gateway.close();
      const again = await tell();
      again.gateway.send({
        type: "health",
        reports: [report("Fridge door", "fault", "DOOR_OPEN", 0)],
      });
      const doorCard =
        "Fridge door reports a fault: a door open for too long. Check it in the shop.";
      await expect.poll(() => slack.cards()).toContain(doorCard);
      expect(slack.calls().map(({ text }) => text)).toEqual([
        ...calls.map(({ text }) => text),
        doorCard,
      ]);
      for (const [index, name] of names.slice(0, 3).entries())
        expect((await activity(name)).events).toEqual(events[index]?.events);

      await again.gateway.close();
      const artifact = await shopGatewayAdapter("relay/artifact", HOME, {
        folder: "outage",
        name: "device-sensor-long-outage",
        artifact: { story, slack: slack.calls(), fridge, days },
      });
      console.log(
        "LONG_OUTAGE_EVIDENCE",
        JSON.stringify({ file: artifact.file }),
      );
    },
  );
});
