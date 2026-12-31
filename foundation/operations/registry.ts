import { capabilityDefinitionById } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { capabilityReachesOutside } from "@kiji-kinetics/authority/policy/information-flow/sinks";
import type { Operation } from "./operation";

/** The one list of the operations. The Worker makes it from the areas. */
export type OperationRegistry<Bindings> = Readonly<{
  list: readonly Operation<Bindings>[];
  find: (id: string) => Operation<Bindings> | null;
}>;

/**
 * Programmer errors, with which the Worker does not start: two operations with
 * one id or one spoken sentence, an undo that names no operation, a step that
 * nobody decides and nothing takes back, a step that nobody decides and only
 * its key makes safe to repeat (the agent has a new key in each call, and only
 * a decision keeps the first one), a capability for which an
 * Organisation cannot ask for an approval, and a capability with another
 * destination in the exit check (FND-07) than the operation says.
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
  for (const operation of list) {
    const { id, level, undo, repeat, authority, content, spoken } = operation;
    if (undo.kind === "operation" && !byId.has(undo.id))
      throw new Error(`${id} names an undo that is no operation: ${undo.id}`);
    if (level === 1 && undo.kind === "final")
      throw new Error(`${id} is level 1 and has no undo`);
    if ((level === 1 || typeof level === "function") && repeat === "key")
      throw new Error(`${id} can run immediately and repeats by its key`);
    const { capability } = authority;
    if (
      capability !== null &&
      capabilityDefinitionById(capability).policyModes === "enabled_disabled"
    )
      throw new Error(`${capability} of ${id} has no approval mode`);
    if (
      capability !== null &&
      capabilityReachesOutside(capability) !== (content.reaches === "outside")
    )
      throw new Error(`${id} and the exit check differ on where it goes`);
    for (const { pattern } of spoken?.forms ?? []) {
      const other = sentences.get(pattern.source);
      if (other !== undefined)
        throw new Error(`${other} and ${id} have one spoken sentence`);
      sentences.set(pattern.source, id);
    }
  }
  return { list, find: (id) => byId.get(id) ?? null };
}
