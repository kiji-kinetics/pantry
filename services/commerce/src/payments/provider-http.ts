import { isRecord } from "@kiji-kinetics/std";

export type ProviderResponse =
  | Readonly<{ kind: "ok"; body: Record<string, unknown> }>
  | Readonly<{ kind: "refused"; status: number; code: string | null }>
  | Readonly<{ kind: "unavailable" }>;

export async function providerRequest(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<ProviderResponse> {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch {
    return { kind: "unavailable" };
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { kind: "unavailable" };
  }
  if (response.ok && isRecord(payload)) return { kind: "ok", body: payload };
  if (
    response.ok ||
    response.status >= 500 ||
    response.status === 408 ||
    response.status === 409 ||
    response.status === 429
  )
    return { kind: "unavailable" };
  const code =
    isRecord(payload) &&
    isRecord(payload.error) &&
    typeof payload.error.code === "string"
      ? payload.error.code
      : null;
  return { kind: "refused", status: response.status, code };
}

export function isReference(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}
