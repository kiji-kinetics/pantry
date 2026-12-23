import type { Read } from "./read";

/** The one list of the reads. The Worker makes it from the areas. */
export type ReadRegistry<Bindings> = Readonly<{
  list: readonly Read<Bindings>[];
  find: (id: string) => Read<Bindings> | null;
}>;

/** Two reads with one id are a programmer error: the Worker does not start. */
export function createReadRegistry<Bindings>(
  list: readonly Read<Bindings>[],
): ReadRegistry<Bindings> {
  const byId = new Map<string, Read<Bindings>>();
  for (const read of list) {
    if (byId.has(read.id)) throw new Error(`Two reads have the id ${read.id}`);
    byId.set(read.id, read);
  }
  return { list, find: (id) => byId.get(id) ?? null };
}
