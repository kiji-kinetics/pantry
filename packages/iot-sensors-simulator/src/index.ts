// Stand-ins for the two kinds of client of the shop gateway's sensor broker
// (crates/iot-sensors), for the LoRaWAN demo and the sensor journeys.
//
// The network server of the shop's LoRaWAN gateway (ChirpStack on a SenseCAP
// M2, for example) connects to the broker and publishes one ChirpStack v4
// uplink event for each radio message of a sensor. `connectNetworkServer`
// does the same over MQTT 3.1.1, with the payload bytes that each sensor
// model sends (`payloads`). A Wi-Fi sensor with ESPHome firmware connects
// with a will (`<node>/status` `offline`), says `online`, and publishes each
// sensor's state as text; `connectEsphomeNode` does the same. Neither sends
// anything by radio, and neither is for use in a shop.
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

export type EsphomeNode = Readonly<{
  /**
   * Publishes `<node>/sensor/<measure>/state`, as ESPHome does, at QoS 1: the
   * value with one decimal, or `nan` (NaN) for a sensor that cannot read.
   */
  publishState: (measure: string, value: number) => Promise<void>;
  /**
   * Goes away without DISCONNECT, as a node that loses its power or its
   * Wi-Fi: the broker delivers the node's will.
   */
  drop: () => void;
  close: () => void;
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

type Will = Readonly<{ topic: string; payload: string }>;

type Client = Readonly<{
  clientId: string;
  username: string | null;
  password: string | null;
  will: Will | null;
}>;

function connectPacket({ clientId, username, password, will }: Client) {
  let flags = 0b0000_0010;
  // A retained will at QoS 0, as ESPHome sets it.
  if (will) flags |= 0b0010_0100;
  if (username) flags |= 0b1000_0000;
  if (password) flags |= 0b0100_0000;
  return withLength(
    0x10,
    Buffer.concat([
      text("MQTT"),
      Buffer.from([4, flags, 0, 60]),
      text(clientId),
      ...(will ? [text(will.topic), text(will.payload)] : []),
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

/** The broker refused a client: its user name or password is wrong. */
export class BrokerRefused extends Error {}

async function connectOnce(host: string, port: number, client: Client) {
  const socket = connect(port, host);
  await new Promise<void>((done, fail) => {
    socket.once("connect", done);
    socket.once("error", fail);
  });
  const next = packetReader(socket);
  socket.write(connectPacket(client));
  const connack = await next();
  if (connack.kind !== 2 || connack.body[1] !== 0) {
    socket.destroy();
    throw new BrokerRefused(
      `The broker refused the connection (${connack.body[1]}).`,
    );
  }
  return { socket, next };
}

/**
 * One MQTT client of the gateway's broker, which tries again for `waitMs`
 * while the gateway starts. `publish` sends at QoS 1 and resolves when the
 * broker has the message.
 */
async function connectClient(
  {
    host = "127.0.0.1",
    port = 1883,
    username = null,
    password = null,
    waitMs = 30_000,
  }: BrokerAddress,
  clientId: string,
  will: Will | null,
) {
  const started = Date.now();
  let connection: Awaited<ReturnType<typeof connectOnce>>;
  for (;;) {
    try {
      connection = await connectOnce(host, port, {
        clientId,
        username,
        password,
        will,
      });
      break;
    } catch (error) {
      if (error instanceof BrokerRefused || Date.now() - started > waitMs)
        throw error;
      await delay(200);
    }
  }
  const { socket, next } = connection;
  let packetId = 0;
  return {
    socket,
    async publish(topic: string, payload: Buffer | string): Promise<void> {
      packetId = (packetId % 0xffff) + 1;
      const id = Buffer.alloc(2);
      id.writeUInt16BE(packetId);
      socket.write(
        withLength(
          0x32,
          Buffer.concat([text(topic), id, Buffer.from(payload)]),
        ),
      );
      const puback = await next();
      if (puback.kind !== 4) throw new Error("The broker did not take it.");
    },
    close() {
      socket.end(Buffer.from([0xe0, 0]));
    },
  };
}

/**
 * Connects to the gateway's broker as an ESPHome node does: with the will
 * `<node>/status` `offline`, then `online` on the same topic.
 */
export async function connectEsphomeNode({
  node,
  ...address
}: BrokerAddress & { node: string }): Promise<EsphomeNode> {
  const status = `${node}/status`;
  const client = await connectClient(address, `${node}-${randomUUID()}`, {
    topic: status,
    payload: "offline",
  });
  await client.publish(status, "online");
  return {
    publishState: (measure, value) =>
      client.publish(
        `${node}/sensor/${measure}/state`,
        Number.isNaN(value) ? "nan" : value.toFixed(1),
      ),
    drop: () => client.socket.destroy(),
    close: client.close,
  };
}

/**
 * Connects to the gateway's broker as the network server does, and tries
 * again for `waitMs` while the gateway starts.
 */
export async function connectNetworkServer(
  address: BrokerAddress = {},
): Promise<NetworkServer> {
  const client = await connectClient(
    address,
    `network-server-${randomUUID().slice(0, 8)}`,
    null,
  );
  const applicationId = randomUUID();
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
      await client.publish(
        `application/${applicationId}/device/${devEui.toLowerCase()}/event/up`,
        JSON.stringify(event),
      );
      return event;
    },
    close: client.close,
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
