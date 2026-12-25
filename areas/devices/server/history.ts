import type {
  DeviceHistory,
  DeviceHistoryEntry,
  DeviceHistoryState,
} from "@kiji-kinetics/control-api";
import {
  deviceFleetStub,
  type DeviceSourceSample,
} from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

import {
  listDeviceEventsSince,
  readEventKindBefore,
  type DeviceEventRecord,
} from "./store";
import { readKitchenDeviceViews, type KitchenDeviceViews } from "./views";

/**
 * What each gateway and kitchen device did in the last 24 hours, and one
 * measure of its last hour: the charts of the Devices page. The read changes
 * nothing, and it runs only while a person or an agent asks.
 *
 * The spans come from the recorded state changes. A device's state now is the
 * end of its line; each change before it gives the state of the span before.
 * The spans of a device start at its record: before it, there is no fact.
 */

const HISTORY_MS = 24 * 60 * 60_000;
const READING_MS = 60 * 60_000;
/** One sample a minute for each measure: 80 measures for one hour. */
const READING_SAMPLES = 4_800;

const HEALTH_KINDS = [
  "health_ok",
  "health_warning",
  "health_fault",
  "health_not_reported",
] as const;
const PAUSE_KINDS = ["pause_requested", "resumed"] as const;
const CONNECTION_KINDS = [
  "connection_connected",
  "connection_quiet",
  "connection_offline",
] as const;
const STATE_KINDS: readonly string[] = [
  ...HEALTH_KINDS,
  ...PAUSE_KINDS,
  ...CONNECTION_KINDS,
];

/** One fact of a device through the period: true while it holds. */
type Line = Readonly<{
  /** The fact before the first change of the period. */
  start: boolean;
  changes: readonly Readonly<{ at: number; value: boolean }>[];
}>;

const NEVER: Line = { start: false, changes: [] };

function valueAt(line: Line, at: number): boolean {
  let value = line.start;
  for (const change of line.changes) {
    if (change.at > at) break;
    value = change.value;
  }
  return value;
}

/**
 * The line of one fact. `now` is the fact at the end of the period. With no
 * change in the period, the fact held for all of it. `before` gives the fact
 * before the first change, for a change that does not say it.
 */
function lineOf(
  events: readonly DeviceEventRecord[],
  holds: (kind: string) => boolean | null,
  now: boolean,
  before: boolean | null,
): Line {
  const changes = events.flatMap((event) => {
    const value = holds(event.kind);
    return value === null ? [] : [{ at: event.createdAt, value }];
  });
  const first = changes[0];
  if (first === undefined) return { start: now, changes };
  return { start: before ?? !first.value, changes };
}

/**
 * True in an outage of the gateway from which the gateway told what the
 * device did. An older gateway tells only the state at the reconnect.
 */
function outageIsKnown(offline: Line, health: Line, at: number): boolean {
  const start = offline.changes.findLast((change) => change.at <= at)?.at ?? 0;
  const end =
    offline.changes.find((change) => change.at > at)?.at ??
    Number.POSITIVE_INFINITY;
  return health.changes.some((change) => change.at > start && change.at < end);
}

/**
 * The spans of a device from its three facts. The worst fact names a span: an
 * offline gateway hides a fault, unless the gateway told of it later.
 */
function historySpans(
  input: Readonly<{
    from: number;
    to: number;
    offline: Line;
    fault: Line;
    paused: Line;
  }>,
): DeviceHistoryEntry["spans"] {
  const { from, to, offline, fault, paused } = input;
  const stateAt = (at: number): DeviceHistoryState => {
    const isOffline = valueAt(offline, at);
    if (valueAt(fault, at) && (!isOffline || outageIsKnown(offline, fault, at)))
      return "fault";
    if (isOffline) return "offline";
    return valueAt(paused, at) ? "paused" : "ok";
  };
  const edges = [
    ...new Set(
      [offline, fault, paused]
        .flatMap((line) => line.changes.map((change) => change.at))
        .filter((at) => at > from && at < to),
    ),
  ].sort((a, b) => a - b);
  const spans: { state: DeviceHistoryState; from: number; to: number }[] = [];
  let start = from;
  for (const edge of [...edges, to]) {
    const state = stateAt(start);
    const last = spans[spans.length - 1];
    if (last !== undefined && last.state === state) last.to = edge;
    else spans.push({ state, from: start, to: edge });
    start = edge;
  }
  return spans;
}

type DeviceReading = NonNullable<DeviceHistoryEntry["reading"]>;

/**
 * Each measure of one device's samples. The first one is the measure that
 * the gateway names first in its newest message: a gateway names a device's
 * most important measure first. Among equals (an older gateway gives each
 * measure its own message), the measure with the most samples comes first,
 * then the first name.
 */
function readingsOf(
  samples: readonly DeviceSourceSample[],
): readonly DeviceReading[] {
  // A gateway sends the name and the unit. The contract takes 1 to 255 letters.
  const fits = (text: string): boolean => text.length > 0 && text.length <= 255;
  const byName = new Map<string, DeviceSourceSample[]>();
  for (const sample of samples)
    if (fits(sample.name) && fits(sample.unit))
      byName.set(sample.name, [...(byName.get(sample.name) ?? []), sample]);
  const positionOf = (list: readonly DeviceSourceSample[]): number =>
    list[list.length - 1]?.position ?? 0;
  return [...byName]
    .sort(
      ([nameA, a], [nameB, b]) =>
        positionOf(a) - positionOf(b) ||
        b.length - a.length ||
        nameA.localeCompare(nameB),
    )
    .flatMap(([name, chosen]) => {
      const latest = chosen[chosen.length - 1];
      return latest === undefined
        ? []
        : [
            {
              name,
              unit: latest.unit,
              points: chosen.map(({ at, value }) => ({ at, value })),
            },
          ];
    });
}

/** The last 24 hours, and each measure of each device in the last hour. */
type DeviceDays = Readonly<{
  history: DeviceHistory;
  /** By device id, the most important measure first. */
  readings: ReadonlyMap<string, readonly DeviceReading[]>;
}>;

export async function readDeviceHistory(
  env: Env,
  scope: OrganisationExecutionScope,
  input: Readonly<{
    now: number;
    /** The views of `now`, from a caller that read them already. */
    views?: KitchenDeviceViews;
  }>,
): Promise<DeviceHistory> {
  return (await readDeviceDays(env, scope, input)).history;
}

/**
 * The history of the Devices page, with every measure of each device: the
 * page shows one measure on a device's row, and the agent reads each one.
 */
export async function readDeviceDays(
  env: Env,
  scope: OrganisationExecutionScope,
  input: Readonly<{
    now: number;
    /** The views of `now`, from a caller that read them already. */
    views?: KitchenDeviceViews;
  }>,
): Promise<DeviceDays> {
  const { now } = input;
  const from = now - HISTORY_MS;
  const db = scope.database;
  const views =
    input.views ??
    (await readKitchenDeviceViews(env, scope, {
      mayReadFaultText: false,
      now,
    }));
  const records = new Map(
    views.records.devices.map((device) => [device.deviceId, device]),
  );
  const gatewayRecords = new Map(
    views.records.gateways.map((gateway) => [gateway.gatewayId, gateway]),
  );
  /** The start of a subject's spans: its record, or the period's start. */
  const startOf = (createdAt: number | undefined): number =>
    Math.min(now, Math.max(from, createdAt ?? from));
  const subjectIds = [
    ...views.gateways.map((gateway) => gateway.deviceId),
    ...views.devices.map((device) => device.deviceId),
  ];
  if (subjectIds.length === 0)
    return {
      history: { ok: true, from, to: now, devices: [] },
      readings: new Map(),
    };
  const [events, samples] = await Promise.all([
    listDeviceEventsSince(db, scope.organisationId, {
      subjectIds,
      kinds: STATE_KINDS,
      since: from,
    }),
    Promise.all(
      views.gateways
        .filter((gateway) => gateway.enrollment === "active")
        .map(async (gateway) => {
          const read = await deviceFleetStub(env, scope, gateway.locationId)
            ?.samplesSince(gateway.deviceId, now - READING_MS, READING_SAMPLES)
            .catch(() => []);
          return [gateway.deviceId, read ?? []] as const;
        }),
    ),
  ]);
  const eventsOf = (subjectId: string): readonly DeviceEventRecord[] =>
    events.filter((event) => event.subjectId === subjectId);
  const samplesOf = new Map(samples);

  const offlineOf = new Map<string, Line>(
    views.gateways.map((gateway) => [
      gateway.deviceId,
      lineOf(
        eventsOf(gateway.deviceId),
        (kind) =>
          kind === "connection_offline"
            ? true
            : kind === "connection_connected" || kind === "connection_quiet"
              ? false
              : null,
        gateway.connection.state === "offline",
        null,
      ),
    ]),
  );

  const readings = new Map<string, readonly DeviceReading[]>();
  const devices: DeviceHistoryEntry[] = views.gateways.map((gateway) => ({
    deviceId: gateway.deviceId,
    spans: historySpans({
      from: startOf(gatewayRecords.get(gateway.deviceId)?.createdAt),
      to: now,
      offline: offlineOf.get(gateway.deviceId) ?? NEVER,
      fault: NEVER,
      paused: NEVER,
    }),
    reading: null,
  }));
  for (const device of views.devices) {
    const own = eventsOf(device.deviceId);
    const isFault = (kind: string): boolean | null =>
      kind === "health_fault"
        ? true
        : kind.startsWith("health_")
          ? false
          : null;
    const firstHealth = own.find((event) => isFault(event.kind) !== null);
    // A report with no fault does not say if a fault ended with it.
    const faultBefore =
      firstHealth === undefined || firstHealth.kind === "health_fault"
        ? null
        : (await readEventKindBefore(db, scope.organisationId, {
            subjectId: device.deviceId,
            kinds: HEALTH_KINDS,
            before: firstHealth.createdAt,
          })) === "health_fault";
    const record = records.get(device.deviceId);
    const measured =
      record === undefined
        ? []
        : readingsOf(
            (samplesOf.get(device.gatewayId) ?? []).filter(
              (sample) => sample.sourceKey === record.sourceKey,
            ),
          );
    readings.set(device.deviceId, measured);
    devices.push({
      deviceId: device.deviceId,
      spans: historySpans({
        from: startOf(record?.createdAt),
        to: now,
        offline: offlineOf.get(device.gatewayId) ?? NEVER,
        fault: lineOf(own, isFault, device.health === "fault", faultBefore),
        paused: lineOf(
          own,
          (kind) =>
            kind === "pause_requested"
              ? true
              : kind === "resumed"
                ? false
                : null,
          device.paused,
          null,
        ),
      }),
      reading: measured[0] ?? null,
    });
  }
  return { history: { ok: true, from, to: now, devices }, readings };
}
