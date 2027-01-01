import { capabilityDefinitionById } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { capabilityReachesOutside } from "@kiji-kinetics/authority/policy/information-flow/sinks";
import type { Operation } from "./operation";

export type OperationRegistry<Bindings> = Readonly<{
  list: readonly Operation<Bindings>[];
  find: (id: string) => Operation<Bindings> | null;
}>;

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
    for (const back of undo.kind === "final" ? [] : undo.ids)
      if (!byId.has(back))
        throw new Error(`${id} names an undo that is no operation: ${back}`);
    if (level === 1 && undo.kind === "final")
      throw new Error(`${id} is level 1 and has no undo`);
    if ((level === 1 || typeof level === "function") && repeat === "key")
      throw new Error(`${id} can run immediately and repeats by its key`);
    if (authority.spokenYes !== undefined && level !== 3)
      throw new Error(`${id} names a spoken yes and is not level 3`);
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
