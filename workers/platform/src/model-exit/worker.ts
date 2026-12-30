import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { readIsolateLocation } from "@kiji-kinetics/kernel/isolate-location";
import { traceLog, traceWarn } from "@kiji-kinetics/kernel/observability";
import { MODEL_EXIT_COLO_HEADER } from "@kiji-kinetics/agent/model-exit/protocol";

export default {
  fetch: forwardModelProviderRequest,
} satisfies ExportedHandler<ModelExitEnv>;

type ModelExitEnv = { readonly PANTRY_DEPLOYMENT_PROFILE: string };

const MODEL_PROVIDER_HOSTS: ReadonlySet<string> = new Set([
  "auth.openai.com",
  "api.openai.com",
  "api.anthropic.com",
  "platform.claude.com",
  "generativelanguage.googleapis.com",
  "aiplatform.googleapis.com",
]);

async function forwardModelProviderRequest(
  request: Request,
  env: ModelExitEnv,
  context: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const colo = readIsolateLocation(env);
  context.waitUntil(colo);
  if (!isModelProviderUrl(url)) {
    traceWarn("model_exit.host_refused", {
      requestId: newRequestId(),
      host: url.host,
    });
    return withExitColo(
      Response.json({ error: "model_exit_host_refused" }, { status: 403 }),
      await colo,
    );
  }
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()])
    if (name.startsWith("cf-")) headers.delete(name);
  const upstream = await fetch(
    new Request(request, { headers, redirect: "manual" }),
  );
  traceLog("model_exit.forwarded", {
    requestId: newRequestId(),
    host: url.host,
    status: upstream.status,
    provider_colo: rayColo(upstream.headers.get("cf-ray")),
  });
  return withExitColo(new Response(upstream.body, upstream), await colo);
}

function isModelProviderUrl(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    MODEL_PROVIDER_HOSTS.has(url.hostname)
  );
}

function withExitColo(response: Response, colo: string | null): Response {
  response.headers.set(MODEL_EXIT_COLO_HEADER, colo ?? "unknown");
  return response;
}

function rayColo(ray: string | null): string | null {
  return ray === null ? null : (/-([A-Z]{3})$/u.exec(ray)?.[1] ?? null);
}
