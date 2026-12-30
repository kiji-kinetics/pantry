import { readModelExitEnvironment } from "./worker-environment.mjs";
import { checkAndDeploy, requireSmallScript } from "./lib/side-worker.mjs";

const MAXIMUM_SCRIPT_BYTES = 64 * 1024;

const [operation, environment = "production", ...extra] = process.argv.slice(2);
if (operation !== "check" && operation !== "deploy")
  throw new Error("Select check or deploy");
if (extra.length > 0)
  throw new Error("Options are forbidden; edit the named Wrangler profile");

const config = readModelExitEnvironment(environment);
console.log(`${operation}: ${config.name} (${environment})`);

checkAndDeploy({
  operation,
  environment,
  profile: "wrangler.model-exit.jsonc",
  prefix: "pantry-model-exit-",
  check: requireSmallScript.bind(null, "model-exit", MAXIMUM_SCRIPT_BYTES),
});
