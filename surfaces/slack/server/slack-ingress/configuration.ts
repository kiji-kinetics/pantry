// The configuration reads of the Slack ingress: a Worker secret that must be
// set, and a public service origin that must be HTTPS (or local HTTP).

export type RuntimeSecret =
  { ok: true; value: string } | { ok: false; code: "missing_secret" };

export function readRuntimeSecret(value: string | undefined): RuntimeSecret {
  if (value === undefined || value.trim().length === 0) {
    return { ok: false, code: "missing_secret" };
  }

  return { ok: true, value };
}

export function parsePublicServiceUrl(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }

  try {
    const url = new URL(raw);
    const localHttp =
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1");

    if (url.protocol !== "https:" && !localHttp) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}
