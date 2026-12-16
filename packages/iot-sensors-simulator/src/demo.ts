#!/usr/bin/env node
// The sensor demo: four sensors on this computer, with no radio and no board.
//
// It plays the network server of a LoRaWAN gateway and one Wi-Fi sensor
// (index.ts): it connects to the gateway's broker (crates/iot-sensors), sends
// the uplinks of a fridge probe (SenseCAP S2107), a door contact (Milesight
// EM300-MCS) and a room sensor (SenseCAP S2101) with the bytes that each
// model sends, and publishes the bench temperature and humidity as an
// ESPHome node does. In each four-minute round the fridge door opens, the
// fridge warms past its limit and cools again, so the Devices page shows the
// charts, the faults and their end. The limits of the demo are 30 seconds, so
// that each round at the default 10-second interval shows them.
//
//   pnpm --filter @kiji-kinetics/iot-sensors-simulator demo [--config FILE] [--every SECONDS]
//
// --config is the gateway's sensors.json (default ~/.pantry-gateway or
// PANTRY_GATEWAY_HOME). A missing file gets the demo sensors; start the
// gateway after that, because it reads the file when it starts. An existing
// file gives the port, the user name and the password of the broker, and
// the demo bench sends only if the file names the node `demo-bench`.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { connectEsphomeNode, connectNetworkServer, payloads } from "./index.ts";

const { values } = parseArgs({
  options: {
    config: { type: "string" },
    every: { type: "string", default: "10" },
  },
});
const home =
  process.env.PANTRY_GATEWAY_HOME ?? join(homedir(), ".pantry-gateway");
const configFile = values.config ?? join(home, "sensors.json");
const everyMs = Number(values.every) * 1000;

const SENSORS = {
  coldUnits: "2CF7F1C0610000D1",
  door: "24E124136B0000D2",
  prepRoom: "2CF7F1C0430000D3",
};
const BENCH = "demo-bench";

if (!existsSync(configFile)) {
  mkdirSync(dirname(configFile), { recursive: true });
  writeFileSync(
    configFile,
    `${JSON.stringify(
      {
        listen: {
          host: "127.0.0.1",
          port: 1883,
          username: "pantry-demo",
          password: randomUUID(),
        },
        sensors: [
          {
            devEui: SENSORS.coldUnits,
            model: "sensecap-s2107",
            name: "Demo cold units",
            probes: ["fridge", "freezer"],
            limits: [
              { measure: "fridge", above: 8, minutes: 0.5 },
              { measure: "freezer", above: -15, minutes: 0.5 },
            ],
            silentMinutes: 2,
          },
          {
            devEui: SENSORS.door,
            model: "milesight-em300-mcs",
            name: "Demo fridge door",
            doorOpenMinutes: 0.5,
            silentMinutes: 2,
          },
          {
            devEui: SENSORS.prepRoom,
            model: "sensecap-s2101",
            name: "Demo prep room",
            silentMinutes: 2,
          },
          {
            esphome: BENCH,
            name: "Demo bench",
            readings: ["temperature", "humidity"],
            silentMinutes: 2,
          },
        ],
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
  console.log(`Wrote the demo sensors to ${configFile}.`);
  console.log("Start or restart the shop gateway now: it reads this file.");
}

type Listen = Partial<
  Record<"host" | "username" | "password", string> & { port: number }
>;
const config = JSON.parse(readFileSync(configFile, "utf8")) as {
  listen?: Listen;
  sensors?: readonly { esphome?: string }[];
};
const listen = config.listen ?? {};
const broker = {
  host: listen.host === "0.0.0.0" || !listen.host ? "127.0.0.1" : listen.host,
  port: listen.port ?? 1883,
  username: listen.username ?? null,
  password: listen.password ?? null,
  waitMs: 5 * 60_000,
};
const server = await connectNetworkServer(broker);
const bench = config.sensors?.some((sensor) => sensor.esphome === BENCH)
  ? await connectEsphomeNode({ ...broker, node: BENCH })
  : null;
console.log(
  `Connected to the gateway's broker. One uplink round every ${values.every} s.`,
);

/** The readings of one tick of a 24-tick round. */
function round(tick: number) {
  const step = tick % 24;
  const doorOpen = step >= 6 && step < 13;
  // The fridge warms by 1.2 °C a tick while the door is open, then cools.
  const warm = doorOpen
    ? (step - 5) * 1.2
    : Math.max(0, 8.4 - (step - 12) * 1.5);
  const noise = () => (Math.random() - 0.5) * 0.3;
  return {
    fridge: 3.6 + (step >= 6 ? warm : 0) + noise(),
    freezer: -18.2 + noise(),
    door: { temperature: 4 + warm / 2 + noise(), humidity: 60, doorOpen },
    room: { temperature: 21.5 + noise(), humidity: 55 + noise() * 4 },
    bench: { temperature: 19 + step * 0.1 + noise(), humidity: 62 + noise() },
    battery: step === 0 ? 76 : null,
  };
}

const clock = () => new Date().toTimeString().slice(0, 8);
for (let tick = 0; ; tick += 1) {
  const reading = round(tick);
  await server.publishUplink({
    devEui: SENSORS.coldUnits,
    deviceName: "Demo cold units",
    bytes: payloads.s2107([reading.fridge, reading.freezer], reading.battery),
  });
  await server.publishUplink({
    devEui: SENSORS.door,
    deviceName: "Demo fridge door",
    bytes: payloads.em300({ ...reading.door, battery: reading.battery }),
  });
  await server.publishUplink({
    devEui: SENSORS.prepRoom,
    deviceName: "Demo prep room",
    bytes: payloads.s2101(
      reading.room.temperature,
      reading.room.humidity,
      reading.battery,
    ),
  });
  await bench?.publishState("temperature", reading.bench.temperature);
  await bench?.publishState("humidity", reading.bench.humidity);
  console.log(
    `${clock()} fridge ${reading.fridge.toFixed(1)} °C, freezer ${reading.freezer.toFixed(1)} °C, door ${reading.door.doorOpen ? "open" : "closed"}, room ${reading.room.temperature.toFixed(1)} °C`,
  );
  await new Promise((done) => setTimeout(done, everyMs));
}
