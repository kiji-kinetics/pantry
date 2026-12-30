const MAX_IDENTIFIER_LENGTH = 160;

export const MAX_LABEL_LENGTH = 160;

export function identifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_IDENTIFIER_LENGTH
  );
}

export function label(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_LABEL_LENGTH
  );
}
