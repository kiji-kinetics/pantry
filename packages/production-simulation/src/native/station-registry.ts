import {
  hasExactKeys,
  isNonNegativeInteger,
  isRecord,
} from "@kiji-kinetics/std";
import { authoredId, parseId } from "../identity.ts";
import type { CarrierDisposition, Measurement } from "../physics.ts";
import { normalizeQuantity } from "../quantity.ts";

export const GANTRY_STAGED_HOLD = authoredId("hold-model", "gantry-staged.1");

/** Every persistent station fixture registered on the native host. */
export type StationFixture =
  | "persistent-espresso/1"
  | "persistent-pour-over/1"
  | "persistent-gantry-bake/1"
  | "persistent-two-arm-bake/1"
  | "persistent-loose-tin/1";

/** Wire command/reply namespace on the native host. */
export type StationNamespace =
  "espresso" | "pour-over" | "gantry" | "two-arm" | "loose-tin";

type StationOutcome =
  | Readonly<{ kind: "completed"; measurements: readonly Measurement[] }>
  | Readonly<{
      kind: "failed";
      disposition: CarrierDisposition;
      reason: string;
    }>;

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
  },
  "persistent-two-arm-bake/1": {
    fixture: "persistent-two-arm-bake/1",
    namespace: "two-arm",
    recordingKind: "two-arm-physics-recording",
    skill: "two-arm-swap",
    task: "two-arm-swap",
    denseContacts: true,
    idleFormat: "dense",
    parseOutcome: (record) => parseSimpleStationOutcome(record, "two-arm"),
  },
  "persistent-loose-tin/1": {
    fixture: "persistent-loose-tin/1",
    namespace: "loose-tin",
    recordingKind: "loose-tin-physics-recording",
    skill: "loose-tin-carry",
    task: "loose-tin-carry",
    denseContacts: true,
    idleFormat: "dense",
    parseOutcome: (record) => parseSimpleStationOutcome(record, "loose-tin"),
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
