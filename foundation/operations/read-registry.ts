import type { Read } from "./read";

export type ReadRegistry<Bindings> = Readonly<{
  list: readonly Read<Bindings>[];
  find: (id: string) => Read<Bindings> | null;
}>;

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
