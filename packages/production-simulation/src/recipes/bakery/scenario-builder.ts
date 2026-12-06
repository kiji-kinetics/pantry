import { parsePersistentCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import * as d from "../../document-values.ts";
import { authoredId, type LotKey, type TaskKey } from "../../identity.ts";
import { normalizeQuantity, type MaterialQuantity } from "../../quantity.ts";
import type {
  CarrierStep,
  InitialLot,
  LotHolder,
  MaterialInput,
  MaterialOutput,
  PhysicalCellDefinition,
  ProductDefinition,
  ResourceClaim,
  ResourceDefinition,
  StorageDefinition,
  TaskDefinition,
  TaskExecutor,
} from "../../scenario.ts";
import {
  durationFromSeconds,
  modelTimestep,
  ZERO_DURATION,
  type TickDuration,
} from "../../time.ts";

function quantityOf(quantity: MaterialQuantity | number): MaterialQuantity {
  return typeof quantity === "number" ? mass(quantity) : quantity;
}

export function mass(amount: number): MaterialQuantity {
  return d.value(normalizeQuantity({ amount, scale: 3, unit: "gram" }));
}

export function count(amount: number): MaterialQuantity {
  return d.value(normalizeQuantity({ amount, scale: 0, unit: "each" }));
}

export function seconds(value: number): TickDuration {
  return d.value(durationFromSeconds(value));
}

export function readMass(raw: unknown): MaterialQuantity {
  return mass(d.natural(raw));
}

export function readCount(raw: unknown): MaterialQuantity {
  return count(d.natural(raw));
}

export function readPositiveDuration(raw: unknown): TickDuration {
  d.requireValue(typeof raw === "number" && raw > 0);
  return seconds(raw);
}

export function taskKey(key: string): TaskKey {
  return authoredId("task-key", key);
}

export function lotKey(key: string): LotKey {
  return authoredId("lot-key", key);
}

export function claim(id: string): ResourceClaim {
  return {
    resource: authoredId("resource", id),
    units: 1,
    configuration: null,
  };
}

export function carrierHolder(role: string): LotHolder {
  return { kind: "carrier", carrier: authoredId("carrier-role", role) };
}

export function storageHolder(id: string): LotHolder {
  return { kind: "storage", storage: authoredId("storage", id) };
}

export function pool(
  product: string,
  quantity: MaterialQuantity | number,
): MaterialInput {
  return {
    kind: "pool",
    product: authoredId("product", product),
    quantity: quantityOf(quantity),
  };
}

export function input(
  lot: string,
  quantity: MaterialQuantity | number,
): MaterialInput {
  return {
    kind: "lot",
    lot: lotKey(lot),
    quantity: quantityOf(quantity),
  };
}

export function lotOutput(
  key: string,
  product: string,
  quantity: MaterialQuantity | number,
  holder: LotHolder,
  disposition: "held" | "released" = "released",
  report: string | null = null,
): MaterialOutput {
  return {
    kind: "lot",
    lot: lotKey(key),
    product: authoredId("product", product),
    quantity: quantityOf(quantity),
    holder,
    disposition,
    report: report === null ? null : authoredId("destination", report),
  };
}

export function exitOutput(
  product: string,
  quantity: MaterialQuantity | number,
  destination: string = product,
): MaterialOutput {
  return {
    kind: "exit",
    product: authoredId("product", product),
    quantity: quantityOf(quantity),
    destination: authoredId("destination", destination),
  };
}

export function pushExit(
  outputs: MaterialOutput[],
  product: string,
  quantity: MaterialQuantity,
  destination: string = product,
): void {
  if (quantity.amount === 0) return;
  outputs.push(exitOutput(product, quantity, destination));
}

export function acquire(role: string, from: string): CarrierStep {
  return {
    kind: "acquire",
    role: authoredId("carrier-role", role),
    from: authoredId("storage", from),
  };
}

export function release(role: string): CarrierStep {
  return { kind: "release", role: authoredId("carrier-role", role) };
}

export function moveDuration(
  role: string,
  from: string,
  to: string,
  placementAfter: TickDuration,
): CarrierStep {
  return {
    kind: "move",
    role: authoredId("carrier-role", role),
    from: authoredId("storage", from),
    to: authoredId("storage", to),
    timing: {
      kind: "declared",
      pickupAfter: ZERO_DURATION,
      placementAfter,
    },
  };
}

export function move(
  role: string,
  from: string,
  to: string,
  durationSeconds: number,
): CarrierStep {
  return moveDuration(role, from, to, seconds(durationSeconds));
}

export function declaredExecutor(duration: TickDuration): TaskExecutor {
  return { kind: "declared", duration, evidence: "assumed" };
}

export function attendedExecutor(
  duration: TickDuration,
  worker: string,
  start: string,
  finish: string = start,
): TaskExecutor {
  return {
    kind: "attended",
    duration,
    evidence: "assumed",
    workers: [authoredId("resource", worker)],
    start: authoredId("location", start),
    finish: authoredId("location", finish),
  };
}

export function buildTask(
  spec: Readonly<{
    key: string;
    previous?: readonly string[];
    executor: TaskExecutor;
    resources?: readonly string[];
    inputs?: readonly MaterialInput[];
    outputs?: readonly MaterialOutput[];
    carriers?: readonly CarrierStep[];
    releases?: readonly string[];
  }>,
): TaskDefinition {
  return {
    key: taskKey(spec.key),
    priority: 0,
    releaseAfter: ZERO_DURATION,
    prerequisites: (spec.previous ?? []).map(taskKey),
    claims: (spec.resources ?? []).map(claim),
    executor: spec.executor,
    inputs: spec.inputs ?? [],
    outputs: spec.outputs ?? [],
    carriers: spec.carriers ?? [],
    releases: (spec.releases ?? []).map(lotKey),
  };
}

export function massProduct(id: string): ProductDefinition {
  return { id: authoredId("product", id), unit: "milligram" };
}

export function capacityResource(id: string): ResourceDefinition {
  return {
    kind: "capacity",
    id: authoredId("resource", id),
    capacity: 1,
    configuration: null,
  };
}

export function materialStorage(
  id: string,
  quantity: MaterialQuantity | number,
  product: string = id,
): StorageDefinition {
  return {
    id: authoredId("storage", id),
    capacity: {
      kind: "material",
      product: authoredId("product", product),
      quantity: quantityOf(quantity),
    },
    cell: null,
  };
}

export function openingStock(
  name: string,
  quantity: MaterialQuantity | number,
  storage: string = name,
): InitialLot {
  return {
    id: authoredId("lot", name),
    product: authoredId("product", name),
    quantity: quantityOf(quantity),
    storage: authoredId("storage", storage),
  };
}

export function readColdCell(rawCell: unknown): PhysicalCellDefinition {
  const definition = parsePersistentCell(rawCell);
  d.requireValue(
    definition !== null &&
      definition.fixture === "persistent-rack/1" &&
      definition.ingredients.massKg === 1 &&
      definition.ingredients.forwardMm === 0 &&
      definition.ingredients.lateralMm === 0 &&
      definition.clampForceN === 100,
  );
  return {
    id: authoredId("cell", definition.cellId),
    modelHash: d.digest(definition.modelHash),
    controllerSourceHash: d.digest(definition.execution.controllerSourceHash),
    timestepMicroseconds: d.value(modelTimestep(definition.timestep)),
    carrierSlots: 1,
    holdModel: authoredId("hold-model", "cold-cell-rest.1"),
  };
}
