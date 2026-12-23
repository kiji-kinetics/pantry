import { capabilityDefinitionById } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Operation } from "./operation";

/** The one list of the operations. The Worker makes it from the areas. */
export type OperationRegistry<Bindings> = Readonly<{
  list: readonly Operation<Bindings>[];
  find: (id: string) => Operation<Bindings> | null;
}>;

/**
 * Programmer errors, with which the Worker does not start: two operations with
 * one id or one spoken sentence, an undo that names no operation, a step that
 * nobody decides and nothing takes back, and a capability for which an
 * Organisation cannot ask for an approval.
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
  const sentences = new Map<string, string>();
  for (const { id, level, undo, authority, spoken } of list) {
    if (undo.kind === "operation" && !byId.has(undo.id))
      throw new Error(`${id} names an undo that is no operation: ${undo.id}`);
    if (level === 1 && undo.kind === "final")
      throw new Error(`${id} is level 1 and has no undo`);
    const { policyModes } = capabilityDefinitionById(authority.capability);
    if (policyModes === "enabled_disabled")
      throw new Error(`${authority.capability} of ${id} has no approval mode`);
    for (const { pattern } of spoken?.forms ?? []) {
      const other = sentences.get(pattern.source);
      if (other !== undefined)
        throw new Error(`${other} and ${id} have one spoken sentence`);
      sentences.set(pattern.source, id);
    }
  }
  return { list, find: (id) => byId.get(id) ?? null };
}
