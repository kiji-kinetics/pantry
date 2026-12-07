import { Type } from "typebox";
import {
  checkSchema,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import type { StorageState } from "./state.ts";

export type StorageContents = Pick<StorageState, "occupants" | "reservations">;

const StorageReservationSchema = strictObject({
  task: storedIdSchema("task"),
  carrier: storedIdSchema("carrier"),
});

export const STORAGE_CONTENTS_FIELDS = {
  occupants: Type.Array(storedIdSchema("carrier")),
  reservations: Type.Array(StorageReservationSchema),
};

export function hasUniqueStorageContents(value: {
  readonly occupants: readonly string[];
  readonly reservations: readonly { readonly carrier: string }[];
}): boolean {
  if (new Set(value.occupants).size !== value.occupants.length) return false;
  const reserved = new Set<string>();
  for (const item of value.reservations) {
    if (reserved.has(item.carrier)) return false;
    reserved.add(item.carrier);
  }
  return true;
}

// Open object: callers pass parent records (StorageState, StorageInterval, events).
const OpenStorageContentsSchema = Type.Refine(
  Type.Object(STORAGE_CONTENTS_FIELDS),
  hasUniqueStorageContents,
);

/** Shared by saved state, accepted events, and worker observations. */
export function readStorageContents(raw: unknown): StorageContents {
  const checked = checkSchema<StorageContents>(OpenStorageContentsSchema, raw);
  return {
    occupants: checked.occupants,
    reservations: checked.reservations,
  };
}
