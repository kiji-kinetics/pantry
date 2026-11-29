// The first setup file. It answers Vitest's module requests from the module
// pack of the Vitest process (`tests/module-pack.ts`). It must import nothing
// of the Worker, so that the pack serves each import of the next setup file.
import { env } from "cloudflare:workers";
import { afterAll } from "vitest";

type ModuleAnswer = Readonly<Record<string, unknown>>;
type ModuleFetch = (
  url: string,
  ...rest: readonly unknown[]
) => Promise<ModuleAnswer>;
type VitestRpc = { readonly fetch: ModuleFetch };

const PACK_URL = "http://module-pack/";

const worker = (globalThis as { __vitest_worker__?: { rpc: VitestRpc } })
  .__vitest_worker__;
if (!worker)
  throw new Error("Vitest has no worker state: read module-pack-client.ts");
const pack = (await (await env.MODULE_PACK.fetch(PACK_URL)).json()) as Record<
  string,
  ModuleAnswer
>;
const added: Record<string, ModuleAnswer> = {};
const requestModule = worker.rpc.fetch;
worker.rpc = new Proxy(worker.rpc, { get: readRpc });

afterAll(sendAddedModules);

function readRpc(rpc: VitestRpc, name: string | symbol): unknown {
  return name === "fetch" ? fetchModule : Reflect.get(rpc, name);
}

async function fetchModule(
  ...request: Parameters<ModuleFetch>
): Promise<ModuleAnswer> {
  const [url] = request;
  const known = pack[url];
  if (known) return known;
  const answer = await requestModule(...request);
  if (isShared(url)) added[url] = answer;
  return answer;
}

/**
 * Only a resolved address names the same module for each importer. A test file
 * is of no use to the other files.
 */
function isShared(url: string): boolean {
  return url.startsWith("/") && !url.includes(".test.ts");
}

async function sendAddedModules(): Promise<void> {
  if (Object.keys(added).length === 0) {
    if (Object.keys(pack).length > 0) return;
    throw new Error("Vitest asks for no module through its rpc.fetch");
  }
  const response = await env.MODULE_PACK.fetch(PACK_URL, {
    method: "POST",
    body: JSON.stringify(added),
  });
  if (!response.ok) throw new Error("The module pack refused the modules");
}
