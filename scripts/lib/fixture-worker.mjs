import { unstable_startWorker } from "../../workers/platform/node_modules/wrangler/wrangler-dist/cli.js";
import { execFileSync } from "node:child_process";
import { existsSync, openSync, closeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function prepareFixtureState({ config, persistence, log }) {
  const schema = join(persistence, "schema.sql");
  execFileSync("node", [
    join(root, "workers/platform/scripts/single-database-schema.mjs"),
    schema,
  ]);
  const fd = openSync(log, "w");
  const wrangler = (args) =>
    execFileSync(
      "pnpm",
      ["--filter", "@kiji-kinetics/platform", "exec", "wrangler", ...args],
      { cwd: root, stdio: ["ignore", fd, fd] },
    );
  try {
    wrangler([
      "d1",
      "execute",
      "DB",
      "--config",
      config,
      "--local",
      "--persist-to",
      persistence,
      "--file",
      schema,
    ]);
    for (const name of ["checkpoint-root", "vault-root"])
      wrangler([
        "secrets-store",
        "secret",
        "create",
        "browser-fixture",
        "--config",
        config,
        "--persist-to",
        persistence,
        "--name",
        name,
        "--scopes",
        "workers",
        "--value",
        "ERERERERERERERERERERERERERERERERERERERERERE=",
      ]);
  } finally {
    closeSync(fd);
  }
}

const BUILT_PACKAGES = [
  ["packages/async-control/dist/deadline.js", "pnpm async-control:build"],
  [
    "packages/contracts/media-wasm-pkg/media_inspect.js",
    "pnpm --filter @kiji-kinetics/contracts media:build",
  ],
];

export function text(value) {
  return { type: "plain_text", value };
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function stream(chunks) {
  return new Response(
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
      "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
}

function unavailableCommerce(request) {
  return Response.json(
    { error: "commerce_unavailable", url: request.url },
    { status: 503 },
  );
}

export async function startFixtureWorker({
  config,
  persistence,
  port,
  bindings = {},
  respond,
}) {
  const unbuilt = BUILT_PACKAGES.filter(
    ([path]) => !existsSync(join(root, path)),
  );
  if (unbuilt.length > 0)
    throw new Error(
      `The fixture Worker needs the built workspace packages. Run ${unbuilt.map(([, command]) => command).join(", then ")}.`,
    );
  const worker = await unstable_startWorker({
    config,
    build: { nodejsCompatMode: "v2" },
    bindings: {
      COMMERCE: { type: "fetcher", fetcher: unavailableCommerce },
      ...bindings,
    },
    dev: {
      remote: false,
      persist: persistence,
      server: { hostname: "127.0.0.1", port },
      inspector: false,
      watch: false,
      outboundService: respond,
    },
  });
  await worker.ready;
  return worker;
}

export async function startServiceWorker({
  config,
  env,
  persistence,
  port,
  bindings = {},
}) {
  const worker = await unstable_startWorker({
    config,
    env,
    bindings,
    dev: {
      remote: false,
      persist: persistence,
      server: { hostname: "127.0.0.1", port },
      inspector: false,
      watch: false,
    },
  });
  await worker.ready;
  return worker;
}

export function stopOnSignal(worker) {
  async function stop() {
    await worker.dispose();
    process.exit(0);
  }

  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
