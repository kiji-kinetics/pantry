import { Type, type TSchema } from "typebox";
import {
  LogicalTimeSchema,
  MaterialQuantitySchema,
  WorkerIdsSchema,
  decodeTagged,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import type { Blocker } from "./state.ts";

const BLOCKER_SCHEMAS: Readonly<Record<Blocker["kind"], TSchema>> = {
  "batch-cycle": strictObject({
    kind: Type.Literal("batch-cycle"),
    resource: storedIdSchema("resource"),
    reason: Type.Union([
      Type.Literal("loading"),
      Type.Literal("running"),
      Type.Literal("unloading"),
      Type.Literal("closed"),
      Type.Literal("program"),
    ]),
  }),
  workers: strictObject({
    kind: Type.Literal("workers"),
    workers: WorkerIdsSchema,
  }),
  release: strictObject({
    kind: Type.Literal("release"),
    at: LogicalTimeSchema,
  }),
  inspection: strictObject({
    kind: Type.Literal("inspection"),
    task: storedIdSchema("task"),
  }),
  prerequisite: strictObject({
    kind: Type.Literal("prerequisite"),
    task: storedIdSchema("task"),
  }),
  resource: strictObject({
    kind: Type.Literal("resource"),
    resource: storedIdSchema("resource"),
    reason: Type.Union([
      Type.Literal("capacity"),
      Type.Literal("unavailable"),
      Type.Literal("held"),
    ]),
  }),
  configuration: strictObject({
    kind: Type.Literal("configuration"),
    resource: storedIdSchema("resource"),
    required: storedIdSchema("configuration"),
    current: storedIdSchema("configuration"),
  }),
  material: strictObject({
    kind: Type.Literal("material"),
    product: storedIdSchema("product"),
    missing: MaterialQuantitySchema,
  }),
  carrier: strictObject({
    kind: Type.Literal("carrier"),
    store: storedIdSchema("storage"),
  }),
  destination: strictObject({
    kind: Type.Literal("destination"),
    storage: storedIdSchema("storage"),
  }),
  "cell-slot": strictObject({
    kind: Type.Literal("cell-slot"),
    cell: storedIdSchema("cell"),
  }),
  "cell-state": strictObject({
    kind: Type.Literal("cell-state"),
    cell: storedIdSchema("cell"),
  }),
};

export const BlockerSchema = Type.Union(Object.values(BLOCKER_SCHEMAS));

export function readBlocker(raw: unknown): Blocker {
  return decodeTagged<Blocker>(BLOCKER_SCHEMAS, raw);
}
