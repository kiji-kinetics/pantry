import type { Operation } from "./operation";

/** The one list of the operations. The Worker makes it from the areas. */
export type OperationRegistry<Bindings> = Readonly<{
  list: readonly Operation<Bindings>[];
  find: (id: string) => Operation<Bindings> | null;
}>;

/**
 * Two operations with one id, and an undo that names no operation, are
 * programmer errors: the Worker does not start.
 */
export function createOperationRegistry<Bindings>(
  list: readonly Operation<Bindings>[],
): OperationRegistry<Bindings> {
  const byId = new Map<string, Operation<Bindings>>();
  for (const operation of list) {
    if (byId.has(operation.id))
      throw new Error(`Two operations have the id ${operation.id}`);
    byId.set(operation.id, operation);
  }
  for (const { id, undo } of list)
    if (undo.kind === "operation" && !byId.has(undo.id))
      throw new Error(`${id} names an undo that is no operation: ${undo.id}`);
  return { list, find: (id) => byId.get(id) ?? null };
}
