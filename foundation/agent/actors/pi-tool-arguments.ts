import { compile, type CoercingValidator } from "@earendil-works/pi-schema";
import { isRecord } from "@kiji-kinetics/std";

const validators = new WeakMap<object, CoercingValidator>();

function validatorFor(schema: object): CoercingValidator {
  let validator = validators.get(schema);
  if (validator === undefined) {
    validator = compile(schema, { coerce: true, unresolvedRefs: "reject" });
    validators.set(schema, validator);
  }
  return validator;
}

export function refuseChangedToolArguments(schema: object, args: unknown) {
  const changed = changedPath(args, validatorFor(schema).coerce(args), "");
  if (changed !== null)
    throw new Error(
      `Tool argument ${changed === "" ? "root" : changed.slice(1)} does not fit its type`,
    );
  return args as never;
}

function changedPath(
  sent: unknown,
  coerced: unknown,
  path: string,
): string | null {
  if (sent === coerced) return null;
  if (Array.isArray(coerced)) {
    if (!Array.isArray(sent)) return changedPath(sent, coerced[0], path);
    for (const [index, item] of sent.entries()) {
      const changed = changedPath(item, coerced[index], `${path}.${index}`);
      if (changed !== null) return changed;
    }
    return null;
  }
  if (isRecord(sent) && isRecord(coerced)) {
    for (const [key, value] of Object.entries(sent)) {
      if (!(key in coerced)) continue;
      const changed = changedPath(value, coerced[key], `${path}.${key}`);
      if (changed !== null) return changed;
    }
    return null;
  }
  if (sent === null) return coerced === undefined ? null : path;
  if (typeof coerced === "number") {
    if (typeof sent === "number") return path;
    if (typeof sent === "string")
      return sent.trim() !== "" && Number(sent) === coerced ? null : path;
  }
  return null;
}
