import { isRecord } from "@kiji-kinetics/std";
import { Type, type TSchema } from "typebox";
import { BlockerSchema } from "./blocker-document.ts";
import {
  NaturalSchema,
  NonNegativeFiniteSchema,
  PositiveSchema,
  decodeSchema,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import { requireValue } from "./document-values.ts";
import {
  CAPACITY_CATEGORIES,
  type CapacityCategories,
  type CapacityInterval,
  type ResourceCategories,
  type SchedulingHistoryView,
  type WaitInterval,
} from "./scheduling-history.ts";

export const TaskWaitSchema = strictObject({
  task: storedIdSchema("task"),
  blockers: Type.Array(BlockerSchema),
});

function categoryMap(field: TSchema) {
  return strictObject({
    running: field,
    reserved: field,
    unavailable: field,
    loading: field,
    unloading: field,
    blocked: field,
    starved: field,
    idle: field,
  });
}

const CategorySecondsSchema = categoryMap(NonNegativeFiniteSchema);
const CategoryUnitsSchema = categoryMap(NaturalSchema);

// Open objects on outer history structures for compatibility with retained views.
const CapacityIntervalSchema = Type.Refine(
  Type.Object({
    start: NaturalSchema,
    end: NaturalSchema,
    units: CategoryUnitsSchema,
  }),
  (value) => value.end > value.start,
);

const WaitIntervalSchema = Type.Refine(
  Type.Object({
    start: NaturalSchema,
    end: NaturalSchema,
    task: storedIdSchema("task"),
    blockers: Type.Array(BlockerSchema),
  }),
  (value) => value.end > value.start,
);

const ResourceCategoriesSchema = Type.Object({
  resource: storedIdSchema("resource"),
  capacity: PositiveSchema,
  unitSeconds: CategorySecondsSchema,
  intervals: Type.Array(CapacityIntervalSchema),
});

const AvailableSchedulingHistorySchema = Type.Refine(
  Type.Object({
    kind: Type.Literal("available"),
    version: Type.Literal(1),
    after: NaturalSchema,
    through: NaturalSchema,
    resources: Type.Array(ResourceCategoriesSchema),
    waits: Type.Array(WaitIntervalSchema),
  }),
  (value) => value.through >= value.after,
);

type DecodedAvailable = Readonly<{
  kind: "available";
  version: 1;
  after: number;
  through: number;
  resources: readonly ResourceCategories[];
  waits: readonly WaitInterval[];
}>;

/** Older retained hosts omit this observation. Decode that absence only here. */
export function readSchedulingHistory(raw: unknown): SchedulingHistoryView {
  if (raw === undefined) return { kind: "unavailable" };
  requireValue(isRecord(raw));
  if (raw.kind === "unavailable") return { kind: "unavailable" };
  const parsed = decodeSchema<DecodedAvailable>(
    AvailableSchedulingHistorySchema,
    raw,
  );
  const { after, through } = parsed;
  const identities = new Set<string>();
  const resources: ResourceCategories[] = [];
  for (const resource of parsed.resources) {
    requireValue(!identities.has(resource.resource));
    identities.add(resource.resource);
    let cursor = after;
    const intervals: CapacityInterval[] = [];
    for (const span of resource.intervals) {
      requireValue(span.start === cursor && span.end <= through);
      let count = 0;
      for (const kind of CAPACITY_CATEGORIES) count += span.units[kind];
      requireValue(count === resource.capacity);
      cursor = span.end;
      intervals.push({ start: span.start, end: span.end, units: span.units });
    }
    requireValue(cursor === through);
    for (const kind of CAPACITY_CATEGORIES) {
      let duration = 0;
      for (const span of intervals) {
        duration += (span.end - span.start) * span.units[kind];
      }
      requireValue(duration / 1_000_000 === resource.unitSeconds[kind]);
    }
    resources.push({
      resource: resource.resource,
      capacity: resource.capacity,
      unitSeconds: resource.unitSeconds as CapacityCategories,
      intervals,
    });
  }
  const waits: WaitInterval[] = [];
  for (const wait of parsed.waits) {
    requireValue(wait.start >= after && wait.end <= through);
    waits.push({
      start: wait.start,
      end: wait.end,
      task: wait.task,
      blockers: wait.blockers,
    });
  }
  return { kind: "available", version: 1, after, through, resources, waits };
}
