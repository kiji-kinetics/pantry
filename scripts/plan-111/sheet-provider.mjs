import { join, resolve } from "node:path";
import {
  startFixtureWorker,
  startServiceWorker,
} from "../lib/fixture-worker.mjs";

const [config, persistence, port] = process.argv.slice(2);
const ledgerPort = Number(port) + 1;

const ledger = await startServiceWorker({
  config: resolve(import.meta.dirname, "../../services/ledger/wrangler.jsonc"),
  env: "local",
  persistence: join(persistence, "ledger"),
  port: ledgerPort,
  bindings: {
    LEDGER_SERVICE_TOKEN: {
      type: "plain_text",
      value: "synthetic-sheet-fixture-ledger-token",
    },
  },
});

function toLedger(request) {
  const url = new URL(request.url);
  return fetch(
    new Request(
      `http://127.0.0.1:${ledgerPort}${url.pathname}${url.search}`,
      request,
    ),
  );
}

const worker = await startFixtureWorker({
  config,
  persistence,
  port: Number(port),
  bindings: { LEDGER: { type: "fetcher", fetcher: toLedger } },
  respond(request) {
    throw new Error(`Unexpected external request: ${request.url}`);
  },
});
async function stop() {
  await worker.dispose();
  await ledger.dispose();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
