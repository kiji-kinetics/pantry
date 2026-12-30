export function sessionModule(
  actor: object,
  name: "checkpoints" | "harnessTurns",
): object {
  const module: unknown = Reflect.get(actor, name);
  if (typeof module !== "object" || module === null)
    throw new Error(`Missing Session module ${name}`);
  return module;
}
