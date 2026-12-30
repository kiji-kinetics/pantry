const CHATGPT_EXIT_UPSTREAM_HEADER = "x-pantry-upstream-url";

const CHATGPT_EXIT_COLO_HEADER = "x-pantry-exit-colo";

const CONNECTION_HEADERS: ReadonlySet<string> = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-connection",
  "te",
  "transfer-encoding",
  "upgrade",
]);

export function containerRequest(request: Request): Request | null {
  const url = new URL(request.url);
  if (url.hostname !== "chatgpt.com") return null;
  const headers = new Headers(request.headers);
  headers.set(CHATGPT_EXIT_UPSTREAM_HEADER, url.toString());
  return new Request(`http://chatgpt-exit${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body: request.body,
  });
}

type ChatGptExitContext = {
  readonly fetch: typeof fetch;
  readonly colo: string | null;
};

export async function forwardChatGptRequest(
  request: Request,
  context: ChatGptExitContext,
): Promise<Response> {
  const target = chatGptUpstreamUrl(
    request.headers.get(CHATGPT_EXIT_UPSTREAM_HEADER),
  );
  if (target === null)
    return exitRefusal(403, "chatgpt_exit_host_refused", context.colo);
  const headers = new Headers();
  for (const [name, value] of request.headers)
    if (isForwardedHeader(name)) headers.set(name, value);
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.arrayBuffer();
  const upstream = await context.fetch(target, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  responseHeaders.set(CHATGPT_EXIT_COLO_HEADER, context.colo ?? "unknown");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export function exitRefusal(
  status: number,
  error: string,
  colo: string | null,
): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "content-type": "application/json",
      [CHATGPT_EXIT_COLO_HEADER]: colo ?? "unknown",
    },
  });
}

function chatGptUpstreamUrl(raw: string | null): string | null {
  if (raw === null) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  return url.protocol === "https:" &&
    url.hostname === "chatgpt.com" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.pathname.startsWith("/backend-api/")
    ? url.toString()
    : null;
}

function isForwardedHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    !CONNECTION_HEADERS.has(lower) &&
    !lower.startsWith("x-pantry-") &&
    !lower.startsWith("cf-")
  );
}
