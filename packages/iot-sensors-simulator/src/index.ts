// A stand-in for the network server of the shop's LoRaWAN gateway, for the
// LoRaWAN demo and the LoRaWAN journey of the `iot-sensors` library
// (crates/iot-sensors).
//
// The real network server (ChirpStack on a SenseCAP M2, for example) connects
// to the gateway's MQTT broker and publishes one ChirpStack v4 uplink event
// for each radio message of a sensor. This module does the same over MQTT
// 3.1.1, with the payload bytes that each sensor model sends (`payloads`). It
// sends nothing by radio and is not for use in a shop.
import { randomUUID } from "node:crypto";
import { connect, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

type Packet = Readonly<{ kind: number; body: Buffer }>;

type UplinkEvent = Readonly<{
  deduplicationId: string;
  time: string;
  deviceInfo: Readonly<{
    tenantName: string;
    applicationId: string;
    applicationName: string;
    deviceProfileName: string;
    deviceName: string;
    devEui: string;
  }>;
  fCnt: number;
  fPort: number;
  data: string;
  rxInfo: readonly unknown[];
}>;

export type NetworkServer = Readonly<{
  /** Sends one uplink event at QoS 1; resolves when the broker has it. */
  publishUplink: (uplink: {
    devEui: string;
    deviceName: string;
    bytes: Uint8Array;
    time?: Date;
  }) => Promise<UplinkEvent>;
  close: () => void;
}>;

type BrokerAddress = Readonly<{
  host?: string;
  port?: number;
  username?: string | null;
  password?: string | null;
  /** How long to try again while the gateway starts. */
  waitMs?: number;
}>;

function withLength(first: number, body: Buffer): Buffer {
  const length: number[] = [];
  let rest = body.length;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    length.push(byte);
  } while (rest > 0);
  return Buffer.concat([Buffer.from([first, ...length]), body]);
}

function text(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

function connectPacket(username: string | null, password: string | null) {
  let flags = 0b0000_0010;
  if (username) flags |= 0b1000_0000;
  if (password) flags |= 0b0100_0000;
  return withLength(
    0x10,
    Buffer.concat([
      text("MQTT"),
      Buffer.from([4, flags, 0, 60]),
      text(`network-server-${randomUUID().slice(0, 8)}`),
      ...(username ? [text(username)] : []),
      ...(password ? [text(password)] : []),
    ]),
  );
}

/** Reads whole packets from a socket, one at a time. */
function packetReader(socket: Socket): () => Promise<Packet> {
  let buffer = Buffer.alloc(0);
  const waiting: ((packet: Packet) => void)[] = [];
  const ready: Packet[] = [];
  socket.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      let length = 0;
      let multiplier = 1;
      let index = 1;
      let complete = false;
      while (index < buffer.length) {
        const byte = buffer[index]!;
        index += 1;
        length += (byte & 0x7f) * multiplier;
        multiplier *= 128;
        if ((byte & 0x80) === 0) {
          complete = true;
          break;
        }
      }
      if (!complete || buffer.length < index + length) break;
      const packet = {
        kind: buffer[0]! >> 4,
        body: buffer.subarray(index, index + length),
      };
      buffer = buffer.subarray(index + length);
      const next = waiting.shift();
      if (next) next(packet);
      else ready.push(packet);
    }
  });
  return () => {
    const packet = ready.shift();
    return packet !== undefined
      ? Promise.resolve(packet)
      : new Promise((done) => waiting.push(done));
  };
}

class Refused extends Error {}

async function connectOnce(
  host: string,
  port: number,
  username: string | null,
  password: string | null,
) {
  const socket = connect(port, host);
  await new Promise<void>((done, fail) => {
    socket.once("connect", done);
    socket.once("error", fail);
  });
  const next = packetReader(socket);
  socket.write(connectPacket(username, password));
  const connack = await next();
  if (connack.kind !== 2 || connack.body[1] !== 0) {
    socket.destroy();
    throw new Refused(
      `The broker refused the connection (${connack.body[1]}).`,
    );
  }
  return { socket, next };
}

/**
 * Connects to the gateway's broker as the network server does, and tries
 * again for `waitMs` while the gateway starts.
 */
export async function connectNetworkServer({
  host = "127.0.0.1",
  port = 1883,
  username = null,
  password = null,
  waitMs = 30_000,
}: BrokerAddress = {}): Promise<NetworkServer> {
  const started = Date.now();
  let connection: Awaited<ReturnType<typeof connectOnce>>;
  for (;;) {
    try {
      connection = await connectOnce(host, port, username, password);
      break;
    } catch (error) {
      if (error instanceof Refused || Date.now() - started > waitMs)
        throw error;
      await delay(200);
    }
  }
  const { socket, next } = connection;
  const applicationId = randomUUID();
  let packetId = 0;
  return {
    async publishUplink({ devEui, deviceName, bytes, time = new Date() }) {
      const event: UplinkEvent = {
        deduplicationId: randomUUID(),
        time: time.toISOString(),
        deviceInfo: {
          tenantName: "ChirpStack",
          applicationId,
          applicationName: "Kiji sensors",
          deviceProfileName: deviceName,
          deviceName,
          devEui: devEui.toLowerCase(),
        },
        fCnt: 0,
        fPort: 3,
        data: Buffer.from(bytes).toString("base64"),
        rxInfo: [],
      };
      packetId = (packetId % 0xffff) + 1;
      const id = Buffer.alloc(2);
      id.writeUInt16BE(packetId);
      const topic = `application/${applicationId}/device/${devEui.toLowerCase()}/event/up`;
      socket.write(
        withLength(
          0x32,
          Buffer.concat([text(topic), id, Buffer.from(JSON.stringify(event))]),
        ),
      );
      const puback = await next();
      if (puback.kind !== 4) throw new Error("The broker did not take it.");
      return event;
    },
    close() {
      socket.end(Buffer.from([0xe0, 0]));
    },
  };
}

function crc16Kermit(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = crc & 1 ? (crc >> 1) ^ 0x8408 : crc >> 1;
  }
  return crc;
}

/** The payload bytes of each sensor model that the library decodes. */
export const payloads = {
  /** SenseCAP S2107: up to three probes (null: a closed channel). */
  s2107(
    temperatures: readonly (number | null)[],
    battery: number | null = null,
  ): Buffer {
    const reading = Buffer.alloc(7);
    reading[0] = 0x47;
    [0, 1, 2].forEach((index) => {
      const value = temperatures[index] ?? null;
      if (value === null) reading.writeUInt16BE(0x8000, 1 + index * 2);
      else reading.writeInt16BE(Math.round(value * 100), 1 + index * 2);
    });
    if (battery === null) return reading;
    const status = Buffer.from([0x49, battery, 1, 0, 1, 0, 0, 10]);
    return Buffer.concat([status, reading]);
  },
  /** SenseCAP S2101: temperature and humidity, as S210x frames and a CRC. */
  s2101(
    temperature: number,
    humidity: number,
    battery: number | null = null,
  ): Buffer {
    const frame = (channel: number, id: number, value: number) => {
      const bytes = Buffer.alloc(7);
      bytes[0] = channel;
      bytes.writeUInt16LE(id, 1);
      bytes.writeInt32LE(value, 3);
      return bytes;
    };
    const body = Buffer.concat([
      frame(1, 4097, Math.round(temperature * 1000)),
      frame(1, 4098, Math.round(humidity * 1000)),
      ...(battery === null ? [] : [frame(0, 7, (10 << 16) | battery)]),
    ]);
    const crc = Buffer.alloc(2);
    crc.writeUInt16LE(crc16Kermit(body));
    return Buffer.concat([body, crc]);
  },
  /** Milesight EM300-TH, or EM300-MCS with `doorOpen`. */
  em300(reading: {
    temperature: number;
    humidity: number;
    battery?: number | null;
    doorOpen?: boolean | null;
  }): Buffer {
    const { temperature, humidity, battery = null, doorOpen = null } = reading;
    const parts: Buffer[] = [];
    if (battery !== null) parts.push(Buffer.from([0x01, 0x75, battery]));
    const celsius = Buffer.from([0x03, 0x67, 0, 0]);
    celsius.writeInt16LE(Math.round(temperature * 10), 2);
    parts.push(celsius, Buffer.from([0x04, 0x68, Math.round(humidity * 2)]));
    if (doorOpen !== null)
      parts.push(Buffer.from([0x06, 0x00, doorOpen ? 1 : 0]));
    return Buffer.concat(parts);
  },
};
