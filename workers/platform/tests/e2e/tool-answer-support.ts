import { isRecord } from "@kiji-kinetics/std";

export function toolAnswer(raw: string): unknown {
  let value: unknown = raw;
  for (let depth = 0; depth < 4 && typeof value === "string"; depth += 1) {
    try {
      value = JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (!isRecord(value) || typeof value.success !== "boolean") return value;
  const given = value.success ? value.code_mode_value : value.output;
  return typeof given === "string" ? toolAnswer(given) : given;
}

export function toolValue<Value = Record<string, unknown>>(raw: string): Value {
  const value = toolAnswer(raw);
  if (typeof value !== "object" || value === null)
    throw new Error(`The tool gave no value: ${raw.slice(0, 300)}`);
  return value as Value;
}
