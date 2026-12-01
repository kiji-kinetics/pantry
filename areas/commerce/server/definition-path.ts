// The path of an action whose whole signed definition is one JSON parameter.
import { isRecord } from "@kiji-kinetics/std";
import type { Result } from "@kiji-kinetics/kernel/result";

type PathError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

const INVALID: Result<never, PathError> = {
  ok: false,
  error: { code: "commerce_action_invalid", field: "path" },
};

export function definitionActionPath(
  pathname: string,
  action: Readonly<{ kind: string }>,
): string {
  const params = new URLSearchParams({ definition: JSON.stringify(action) });
  return `${pathname}?${params.toString()}`;
}

/** The action that a path holds; its pathname must be the one of the action. */
export function parseDefinitionActionPath<
  Action extends Readonly<{ kind: string }>,
>(
  url: URL,
  kind: Action["kind"],
  parse: (raw: Record<string, unknown>) => Result<Action, PathError>,
  pathname: (action: Action) => string,
): Result<Action, PathError> {
  let raw: unknown;
  try {
    raw = JSON.parse(url.searchParams.get("definition") ?? "");
  } catch {
    return INVALID;
  }
  if (!isRecord(raw) || raw.kind !== kind) return INVALID;
  const parsed = parse(raw);
  return !parsed.ok || url.pathname === pathname(parsed.value)
    ? parsed
    : INVALID;
}
