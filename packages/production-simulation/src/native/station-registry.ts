import {
  hasExactKeys,
  isNonNegativeInteger,
  isRecord,
} from "@kiji-kinetics/std";
import { parseId } from "../identity.ts";
import type { CarrierDisposition, Measurement } from "../physics.ts";
import { normalizeQuantity } from "../quantity.ts";
import { err, ok, type Result } from "../result.ts";

/** Every persistent station fixture registered on the native host. */
export type StationFixture =
  | "persistent-espresso/1"
  | "persistent-pour-over/1"
  | "persistent-gantry-bake/1";

/** Wire command/reply namespace on the native host. */
export type StationNamespace = "espresso" | "pour-over" | "gantry";

type StationOutcome =
  | Readonly<{ kind: "completed"; measurements: readonly Measurement[] }>
  | Readonly<{
      kind: "failed";
      disposition: CarrierDisposition;
      reason: string;
    }>;

type StationReplayConfig = Readonly<Record<string, unknown>> &
  Readonly<{ fixture: StationNamespace; cell: string }>;

/**
 * Declarative contract of one persistent station cell. Adding a new station
 * registers its wire namespace, recording shape, task skill, outcome parser,
 * and replay config here instead of editing switches across the adapter,
 * recording validator, and replay modules.
 */
export type StationSpec = Readonly<{
  fixture: StationFixture;
  namespace: StationNamespace;
  recordingKind: string;
  skill: string;
  task: string;
  denseContacts: boolean;
  idleFormat: "endpoints" | "dense";
  parseOutcome(record: Record<string, unknown>): StationOutcome;
  replayConfig(
    cell: string,
    raw: Record<string, unknown>,
  ): Result<StationReplayConfig, string>;
}>;

const DISPOSITIONS: Readonly<Record<string, CarrierDisposition>> = {
  source: "source",
  gripped: "tool",
  destination: "destination",
  unknown: "unknown",
};

const POUR_OVER_MEASUREMENTS = [
  ["beverageMg", "beverage"],
  ["spentBedMg", "spent-bed"],
  ["kettleMg", "kettle-water"],
  ["spillMg", "spill"],
  ["evaporatedMg", "evaporation"],
] as const;

function failedStationOutcome(
  outcome: Record<string, unknown>,
  label: string,
): StationOutcome {
  const rawDisposition = outcome.disposition;
  const disposition =
    typeof rawDisposition === "string"
      ? DISPOSITIONS[rawDisposition]
      : undefined;
  if (disposition === undefined)
    throw new TypeError(`Unknown ${label} disposition`);
  if (typeof outcome.reason !== "string")
    throw new TypeError(`Missing ${label} failure reason`);
  return { kind: "failed", disposition, reason: outcome.reason };
}

function outcomeRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const value = record.outcome;
  if (!isRecord(value)) throw new TypeError("Reply has no object at outcome");
  return value;
}

function parseSimpleStationOutcome(
  record: Record<string, unknown>,
  label: string,
): StationOutcome {
  const outcome = outcomeRecord(record);
  if (outcome.kind === "completed")
    return { kind: "completed", measurements: [] };
  if (outcome.kind === "failed") return failedStationOutcome(outcome, label);
  throw new TypeError(`Unknown ${label} outcome`);
}

function parsePourOverOutcome(record: Record<string, unknown>): StationOutcome {
  const outcome = outcomeRecord(record);
  if (outcome.kind === "failed") return failedStationOutcome(outcome, "kettle");
  if (outcome.kind !== "completed")
    throw new TypeError("Unknown pour-over outcome");
  const native = outcome.measurements;
  if (
    !isRecord(native) ||
    !hasExactKeys(
      native,
      POUR_OVER_MEASUREMENTS.map(([name]) => name),
    )
  )
    throw new TypeError("A pour-over completion measures every material");
  const measurements: Measurement[] = [];
  for (const [name, id] of POUR_OVER_MEASUREMENTS) {
    const amount = native[name];
    const measurement = parseId("measurement", id);
    if (!isNonNegativeInteger(amount) || !measurement.ok)
      throw new TypeError("Invalid pour-over measurement");
    const quantity = normalizeQuantity({ amount, scale: 3, unit: "gram" });
    if (!quantity.ok) throw new TypeError("Invalid pour-over quantity");
    measurements.push({
      measurement: measurement.value,
      quantity: quantity.value,
    });
  }
  return { kind: "completed", measurements };
}

/** Authoritative registry of every persistent station fixture. */
const STATION_REGISTRY: Readonly<Record<StationFixture, StationSpec>> = {
  "persistent-espresso/1": {
    fixture: "persistent-espresso/1",
    namespace: "espresso",
    recordingKind: "espresso-physics-recording",
    skill: "espresso-cycle",
    task: "espresso-cycle",
    denseContacts: false,
    idleFormat: "endpoints",
    parseOutcome: (record) => parseSimpleStationOutcome(record, "espresso"),
    replayConfig(cell, raw) {
      return ok({
        fixture: "espresso",
        cell,
        // A definition from before the second machine names no appliance.
        appliance: raw.appliance === undefined ? "linea" : raw.appliance,
        ...(raw.grinder === undefined ? {} : { grinder: raw.grinder }),
      });
    },
  },
  "persistent-pour-over/1": {
    fixture: "persistent-pour-over/1",
    namespace: "pour-over",
    recordingKind: "pour-over-physics-recording",
    skill: "pour-over-brew",
    task: "pour-over-brew",
    denseContacts: true,
    idleFormat: "dense",
    parseOutcome: parsePourOverOutcome,
    replayConfig(cell, raw) {
      const station = raw.station;
      if (!isRecord(station)) return err("A pour-over cell has no station.");
      return ok({
        fixture: "pour-over",
        cell,
        kettleWaterG: station.kettleWaterG,
        drainage: station.drainage,
        fault: station.fault,
        ...(station.grinder === undefined ? {} : { grinder: station.grinder }),
      });
    },
  },
  "persistent-gantry-bake/1": {
    fixture: "persistent-gantry-bake/1",
    namespace: "gantry",
    recordingKind: "gantry-physics-recording",
    skill: "gantry-bake",
    task: "gantry-bake",
    denseContacts: true,
    idleFormat: "dense",
    parseOutcome: (record) => parseSimpleStationOutcome(record, "gantry"),
    replayConfig(cell, raw) {
      const station = raw.station;
      if (!isRecord(station))
        return err("A ceiling gantry cell has no station.");
      return ok({
        fixture: "gantry",
        cell,
        mount: station.mount,
        mode: station.mode,
        fault: station.fault,
        ...(station.trayCount === undefined
          ? {}
          : { trayCount: station.trayCount }),
      });
    },
  },
};

export function stationSpec(fixture: unknown): StationSpec | null {
  if (typeof fixture !== "string") return null;
  return fixture in STATION_REGISTRY
    ? STATION_REGISTRY[fixture as StationFixture]
    : null;
}

export function isStationFixture(fixture: unknown): fixture is StationFixture {
  return stationSpec(fixture) !== null;
}
