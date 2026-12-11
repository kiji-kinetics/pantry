// Starts the fixture Worker of the sheet multiplayer journeys (Plan 111). The
// journeys call no model and no outside service, so each outside request is
// an error.
import { startFixtureWorker, stopOnSignal } from "../lib/fixture-worker.mjs";

const [config, persistence, port] = process.argv.slice(2);

const worker = await startFixtureWorker({
  config,
  persistence,
  port: Number(port),
  respond(request) {
    throw new Error(`Unexpected external request: ${request.url}`);
  },
});
stopOnSignal(worker);
