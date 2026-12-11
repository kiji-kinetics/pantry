// The digests of the engine (Plan 110): the SHA-256 of a file, of a request
// and of the export. A request digest is over the canonical JSON of the
// parsed body, so the order of its keys does not matter.
const encoder = new TextEncoder();

export async function sha256Hex(value: ArrayBuffer | string): Promise<string> {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** JSON with the keys of each object in order, and no undefined field. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map((each) => canonicalJson(each)).join(",")}]`;
  if (typeof value === "object" && value !== null)
    return `{${Object.entries(value)
      .filter(([, each]) => each !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, each]) => `${JSON.stringify(key)}:${canonicalJson(each)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/** The digest of a request body: equal for a repeat of the same request. */
export function requestDigest(body: unknown): Promise<string> {
  return sha256Hex(canonicalJson(body));
}
