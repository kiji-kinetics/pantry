import type { Env } from "@kiji-kinetics/kernel/env";
import { readBoundedText } from "@kiji-kinetics/kernel/http";
import { isRecord, parseJsonOrNull } from "@kiji-kinetics/std";
import { outsideAppOf } from "../apps";
import { RETRY_AFTER_LIMIT, withinCallLimit } from "../call-limit";

const MAX_TOKEN_REQUEST_BYTES = 64 * 1024;

/**
 * A request of the token endpoint from an app that Pantry knows, ready for the
 * library, which can read the client document of that app. Any other request
 * gets its answer here.
 */
export async function knownAppTokenRequest(
  request: Request,
  env: Pick<Env, "OUTSIDE_APP_CALLS">,
): Promise<Request | Response> {
  if (request.method !== "POST") return request;
  const sender = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await withinCallLimit(env, `token ${sender}`)))
    return tokenRefusal("temporarily_unavailable", 429, RETRY_AFTER_LIMIT);
  const body = await readBoundedText(request, MAX_TOKEN_REQUEST_BYTES);
  if (body === null) return tokenRefusal("invalid_request", 413);
  const clientId = presentedClientId(new URLSearchParams(body));
  if (clientId === null || outsideAppOf(clientId) === null)
    return tokenRefusal("invalid_client", 401);
  return new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body,
  });
}

/** The client that the form names, itself or as the issuer of its assertion. */
function presentedClientId(form: URLSearchParams): string | null {
  const named = form.get("client_id");
  if (named !== null) return named;
  const claims = form.get("client_assertion")?.split(".")[1];
  if (claims === undefined) return null;
  try {
    const parsed = parseJsonOrNull(
      atob(claims.replaceAll("-", "+").replaceAll("_", "/")),
    );
    return isRecord(parsed) && typeof parsed.iss === "string"
      ? parsed.iss
      : null;
  } catch {
    return null;
  }
}

function tokenRefusal(
  error: string,
  status: number,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return Response.json(
    { error },
    { status, headers: { "cache-control": "no-store", ...headers } },
  );
}
