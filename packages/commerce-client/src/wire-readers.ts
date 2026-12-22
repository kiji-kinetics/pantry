export function requireObject(
  value: unknown,
  field: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return Object.fromEntries(Object.entries(value));
}

export function requireArray(
  value: unknown,
  field: string,
): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  return value;
}

export function requireString(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`${field} must be a string`);
  return value;
}

export function requireText(value: unknown, field: string): string {
  const text = requireString(value, field);
  if (text.length === 0 || text !== text.trim())
    throw new Error(`${field} must be normalized text`);
  return text;
}

export function requirePositiveInteger(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${field} must be a positive safe integer`);
  }
  return value;
}

export function requireBaseUrl(value: string): string {
  const parsed = new URL(requireText(value, "baseUrl"));
  return parsed.toString().replace(/\/$/u, "");
}

export async function readJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function responseText(
  value: unknown,
  key: "code" | "field",
): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const text = (value as Readonly<Record<string, unknown>>)[key];
  return typeof text === "string" ? text : undefined;
}

/** The `code` of an engine answer that names one, as a refused read does. */
export function responseCode(value: unknown): string | undefined {
  return responseText(value, "code");
}

/** The `field` of an engine answer that names what a request got wrong. */
export function responseField(value: unknown): string | undefined {
  return responseText(value, "field");
}

export function responseMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof value.message === "string"
  ) {
    return value.message;
  }
  return "Commerce request failed";
}
